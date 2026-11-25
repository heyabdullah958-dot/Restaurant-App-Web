from decimal import Decimal
from django.contrib.auth import get_user_model
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from orders.models import Order
from restaurants.models import Restaurant, Branch

User = get_user_model()


class PaymentLaunchGuardTests(APITestCase):
    """
    Phase 32-B Test Suite:
    Verifies disabled Stripe/PayFast endpoints fail cleanly with HTTP 503 JSON
    (zero NameError or sandbox redirects) while COD confirmation continues to work.
    """

    def setUp(self):
        self.restaurant = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            cuisine_type='Turkish Doner & Shawarma',
            address='Sector H, DHA Phase 1, Lahore',
            city='Lahore',
            phone='0325-7217221',
            opens_at='00:00:00',
            closes_at='23:59:59',
            min_order_amount=Decimal('400.00'),
            delivery_fee=Decimal('50.00'),
            is_active=True,
        )
        self.branch = Branch.objects.create(
            restaurant=self.restaurant,
            name='Lake City',
            address='Business Bay M1, Lake City, Lahore',
            phone='03244441735',
            latitude=Decimal('31.365000'),
            longitude=Decimal('74.248000'),
            delivery_radius_km=Decimal('10.00'),
            is_active=True,
        )
        self.user = User.objects.create_user(
            username='pay_test_customer',
            email='pay_test@getfoodpk.com',
            password='StrongPassword123!',
            phone='03001119988',
        )
        self.order = Order.objects.create(
            user=self.user,
            restaurant=self.restaurant,
            branch=self.branch,
            order_type='DELIVERY',
            payment_method='cod',
            delivery_address='House 12, Lake City, Lahore',
            subtotal=Decimal('1000.00'),
            delivery_fee=Decimal('50.00'),
            discount=Decimal('0.00'),
            total=Decimal('1050.00'),
            status='pending',
        )

    def test_stripe_create_returns_clean_503(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/payments/stripe/create/', {'order_id': self.order.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.data['detail'], 'Online card payments are not currently enabled.')

    def test_stripe_confirm_returns_clean_503(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/payments/stripe/confirm/', {'payment_intent_id': 'pi_test_123'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.data['detail'], 'Online card payments are not currently enabled.')

    @override_settings(PAYFAST_IS_SANDBOX=True, PAYFAST_MERCHANT_ID='10000100', PAYFAST_HOST='sandbox.payfast.co.za')
    def test_payfast_create_blocks_sandbox_with_503(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/payments/payfast/create/', {'order_id': self.order.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertEqual(response.data['detail'], 'Online PayFast payments are not currently enabled.')

    @override_settings(PAYFAST_IS_SANDBOX=False, PAYFAST_MERCHANT_ID='10000100', PAYFAST_HOST='www.payfast.co.za')
    def test_payfast_create_blocks_default_merchant_id_with_503(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/payments/payfast/create/', {'order_id': self.order.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    def test_cod_confirm_succeeds(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post('/api/payments/cod/confirm/', {'order_id': self.order.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data['success'])
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, 'received')
