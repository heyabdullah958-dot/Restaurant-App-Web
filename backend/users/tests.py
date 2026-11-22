from datetime import time
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from orders.models import Order
from restaurants.models import PlatformSettings, Restaurant
from users.models import LoyaltyTransaction

User = get_user_model()

TEST_GOOGLE_CLIENT_ID = '1234567890-testwebclient.apps.googleusercontent.com'
GOOGLE_AUTH_URL = '/api/auth/google/'
PROFILE_URL = '/api/users/profile/'


def _make_restaurant(slug='tandoori-test'):
    return Restaurant.objects.create(
        name='Test Restaurant',
        slug=slug,
        cuisine_type='BBQ',
        address='Main Boulevard, Lahore',
        city='Lahore',
        phone='03001234567',
        opens_at=time(10, 0),
        closes_at=time(23, 59),
    )


def _make_order(user, restaurant):
    return Order.objects.create(
        user=user,
        restaurant=restaurant,
        delivery_address='House 10, DHA Lahore',
        subtotal=Decimal('1000.00'),
        delivery_fee=Decimal('100.00'),
        discount=Decimal('0.00'),
        total=Decimal('1100.00'),
    )


@override_settings(
    GOOGLE_WEB_CLIENT_ID=TEST_GOOGLE_CLIENT_ID,
    GOOGLE_ALLOWED_CLIENT_IDS=[TEST_GOOGLE_CLIENT_ID],
)
class GoogleAuthTests(APITestCase):
    def setUp(self):
        PlatformSettings.objects.update_or_create(
            pk=1,
            defaults={'welcome_bonus_points': 50},
        )

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_new_google_user_signup_creates_customer_and_awards_bonus(self, mock_verify):
        mock_verify.return_value = {
            'iss': 'https://accounts.google.com',
            'aud': TEST_GOOGLE_CLIENT_ID,
            'sub': 'google-sub-1001',
            'email': 'Alice.Customer@gmail.com',
            'email_verified': True,
            'given_name': 'Alice',
            'family_name': 'Khan',
        }

        res = self.client.post(
            GOOGLE_AUTH_URL,
            {
                'id_token': 'valid-google-token',
                # Spoofed body fields must be completely ignored server-side
                'email': 'spoofed@evil.com',
                'is_staff': True,
                'loyalty_points': 99999,
            },
            format='json',
        )

        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res.data['success'])
        payload = res.data['data']
        self.assertTrue(payload['is_new_user'])
        self.assertEqual(payload['user']['email'], 'alice.customer@gmail.com')
        self.assertEqual(payload['user']['loyalty_points'], 50)
        self.assertIn('access', payload['tokens'])
        self.assertIn('refresh', payload['tokens'])

        user = User.objects.get(google_sub='google-sub-1001')
        self.assertEqual(user.email, 'alice.customer@gmail.com')
        self.assertEqual(user.first_name, 'Alice')
        self.assertEqual(user.last_name, 'Khan')
        self.assertFalse(user.has_usable_password())
        self.assertFalse(user.is_guest)
        self.assertFalse(user.is_staff)
        self.assertEqual(
            LoyaltyTransaction.objects.filter(user=user, transaction_type='earned').count(),
            1,
        )

        # Verify issued JWT access token works on authenticated profile endpoint
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {payload['tokens']['access']}")
        profile_res = self.client.get(PROFILE_URL)
        self.assertEqual(profile_res.status_code, status.HTTP_200_OK)
        self.assertEqual(profile_res.data['data']['email'], 'alice.customer@gmail.com')

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_returning_google_user_matches_sub_even_after_email_change(self, mock_verify):
        existing_user = User.objects.create_user(
            username='returning_cust',
            email='edited.personal@example.com',
            google_sub='google-sub-returning',
            first_name='Bilal',
            loyalty_points=120,
            is_guest=False,
        )

        mock_verify.return_value = {
            'iss': 'accounts.google.com',
            'aud': TEST_GOOGLE_CLIENT_ID,
            'sub': 'google-sub-returning',
            'email': 'original.google@gmail.com',
            'email_verified': True,
            'given_name': 'Bilal',
        }

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'returning-token'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        payload = res.data['data']
        self.assertFalse(payload['is_new_user'])
        self.assertEqual(payload['user']['id'], existing_user.id)
        self.assertEqual(payload['user']['loyalty_points'], 120)
        self.assertEqual(User.objects.filter(google_sub='google-sub-returning').count(), 1)
        self.assertEqual(LoyaltyTransaction.objects.filter(user=existing_user).count(), 0)

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_existing_email_customer_links_google_and_preserves_orders_and_points(self, mock_verify):
        existing_user = User.objects.create_user(
            username='legacy_foodie',
            email='foodie@gmail.com',
            password='StrongPassword123!',
            loyalty_points=240,
            is_guest=False,
        )
        rest = _make_restaurant()
        order = _make_order(existing_user, rest)

        mock_verify.return_value = {
            'iss': 'https://accounts.google.com',
            'aud': TEST_GOOGLE_CLIENT_ID,
            'sub': 'google-sub-linked-1',
            'email': 'Foodie@Gmail.com',
            'email_verified': True,
            'name': 'Zainab Tariq',
        }

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'link-token'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data['data']['is_new_user'])
        self.assertEqual(User.objects.filter(email__iexact='foodie@gmail.com').count(), 1)

        existing_user.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(existing_user.google_sub, 'google-sub-linked-1')
        self.assertEqual(existing_user.loyalty_points, 240)
        self.assertEqual(existing_user.first_name, 'Zainab')
        self.assertEqual(existing_user.last_name, 'Tariq')
        self.assertEqual(order.user_id, existing_user.id)

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_invalid_or_expired_token_returns_401(self, mock_verify):
        mock_verify.side_effect = ValueError('Token expired')

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'expired-jwt'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertFalse(res.data['success'])

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_audience_mismatch_returns_401(self, mock_verify):
        mock_verify.return_value = {
            'iss': 'https://accounts.google.com',
            'aud': 'another-app-client-id.apps.googleusercontent.com',
            'sub': 'google-sub-bad-aud',
            'email': 'wrongaud@gmail.com',
            'email_verified': True,
        }

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'wrong-aud-token'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertFalse(User.objects.filter(google_sub='google-sub-bad-aud').exists())

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_unverified_email_returns_401(self, mock_verify):
        mock_verify.return_value = {
            'iss': 'https://accounts.google.com',
            'aud': TEST_GOOGLE_CLIENT_ID,
            'sub': 'google-sub-unverified',
            'email': 'unverified@gmail.com',
            'email_verified': False,
        }

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'unverified-token'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertFalse(User.objects.filter(google_sub='google-sub-unverified').exists())

    def test_missing_id_token_returns_400(self):
        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': '   '}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    @override_settings(GOOGLE_WEB_CLIENT_ID='', GOOGLE_ALLOWED_CLIENT_IDS=[])
    def test_unconfigured_server_returns_503(self):
        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'some-token'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    @patch('google.oauth2.id_token.verify_oauth2_token')
    def test_staff_and_superuser_blocked_from_customer_google_auth(self, mock_verify):
        User.objects.create_user(
            username='branch_mgr',
            email='manager@getfood.pk',
            password='ManagerPassword123!',
            is_staff=True,
        )
        mock_verify.return_value = {
            'iss': 'https://accounts.google.com',
            'aud': TEST_GOOGLE_CLIENT_ID,
            'sub': 'google-sub-mgr',
            'email': 'manager@getfood.pk',
            'email_verified': True,
        }

        res = self.client.post(GOOGLE_AUTH_URL, {'id_token': 'mgr-token'}, format='json')

        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIsNone(User.objects.get(username='branch_mgr').google_sub)


class AccountDeletionTests(APITestCase):
    def test_customer_can_delete_own_account_and_preserve_orders(self):
        customer = User.objects.create_user(
            username='delete_me',
            email='deleteme@gmail.com',
            password='Password123!',
            is_guest=False,
        )
        rest = _make_restaurant(slug='delete-test-rest')
        order = _make_order(customer, rest)

        self.client.force_authenticate(user=customer)
        res = self.client.delete(PROFILE_URL)

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data['success'])
        self.assertFalse(User.objects.filter(pk=customer.pk).exists())

        order.refresh_from_db()
        self.assertIsNone(order.user)

    def test_staff_account_cannot_delete_from_customer_endpoint(self):
        manager = User.objects.create_user(
            username='staff_keep',
            email='staff@getfood.pk',
            password='Password123!',
            is_staff=True,
        )

        self.client.force_authenticate(user=manager)
        res = self.client.delete(PROFILE_URL)

        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(User.objects.filter(pk=manager.pk).exists())
