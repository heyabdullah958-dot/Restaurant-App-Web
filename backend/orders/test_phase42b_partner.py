from datetime import time
from decimal import Decimal
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from config.jwt_auth import issue_jwt_pair_for_user, revoke_all_user_tokens
from orders.models import Order
from promotions.models import Coupon
from restaurants.models import Branch, BranchRider, Restaurant, RestaurantReview
from users.models import ManagerProfile

User = get_user_model()


class Phase42BPartnerBackendTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.super_user = User.objects.create_superuser(
            username='admin_42b',
            email='admin42b@getfoodpk.com',
            password='OldStrongPassword!99',
        )

        self.active_brand = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            cuisine_type='Turkish',
            address='Lahore',
            city='Lahore',
            phone='03244441735',
            opens_at=time(11, 0),
            closes_at=time(23, 59),
            is_active=True,
        )
        self.active_branch = Branch.objects.create(
            restaurant=self.active_brand,
            name='Lake City',
            address='Business Bay M1, Lake City',
            phone='03244441735',
            is_active=True,
        )

        self.sandbox_brand = Restaurant.objects.create(
            name='Play Review Kitchen',
            slug='playreview_sandbox',
            cuisine_type='Sandbox',
            address='Play Sandbox',
            city='Lahore',
            phone='03000000100',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=False,
        )
        self.sandbox_branch = Branch.objects.create(
            restaurant=self.sandbox_brand,
            name='Play Sandbox Branch',
            address='Sandbox Addr',
            phone='03000000100',
            is_active=True,
        )

        self.play_partner = User.objects.create_user(
            username='playreview_partner_test',
            email='pr@getfoodpk.com',
            password='PartnerPassword!99',
            is_staff=True,
            is_active=True,
        )
        grp, _ = Group.objects.get_or_create(name='manager_playreview_sandbox')
        self.play_partner.groups.add(grp)
        ManagerProfile.objects.create(
            user=self.play_partner,
            restaurant=self.sandbox_brand,
            branch=self.sandbox_branch,
            notification_email='pr@getfoodpk.com',
        )

    def test_coupon_date_pkt_boundary_and_percentage_cap(self):
        self.client.force_authenticate(user=self.super_user)
        resp = self.client.post(
            '/api/coupons/',
            {
                'code': 'PKTDATE10',
                'discount_type': 'percentage',
                'discount_value': 10,
                'min_subtotal': 500,
                'valid_from': '2026-12-15',
                'valid_to': '2027-01-10',
                'usage_limit': 0,
                'per_user_limit': 1,
            },
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        coupon = Coupon.objects.get(code='PKTDATE10')
        local_valid_to = timezone.localtime(coupon.valid_to)
        self.assertEqual(local_valid_to.strftime('%Y-%m-%d %H:%M:%S'), '2027-01-10 23:59:59')

        bad_pct = self.client.post(
            '/api/coupons/',
            {
                'code': 'FREE100',
                'discount_type': 'percentage',
                'discount_value': 100,
                'valid_to': '2027-01-10',
            },
            format='json',
        )
        self.assertEqual(bad_pct.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('90%', str(bad_pct.data))

        edge_90 = self.client.post(
            '/api/coupons/',
            {
                'code': 'MAX90',
                'discount_type': 'percentage',
                'discount_value': 90,
                'valid_to': '2027-01-10',
            },
            format='json',
        )
        self.assertEqual(edge_90.status_code, status.HTTP_201_CREATED)

    def test_hq_filters_hide_sandbox_while_sandbox_manager_preserved(self):
        Order.objects.create(
            restaurant=self.active_brand,
            branch=self.active_branch,
            guest_name='Real Customer Order',
            guest_phone='03001112233',
            delivery_address='Lake City',
            subtotal=Decimal('1000.00'),
            total=Decimal('1000.00'),
            status='received',
        )
        Order.objects.create(
            restaurant=self.sandbox_brand,
            branch=self.sandbox_branch,
            guest_name='Play Review Sample',
            guest_phone='03000000101',
            delivery_address='Sandbox',
            subtotal=Decimal('500.00'),
            total=Decimal('500.00'),
            status='received',
        )

        BranchRider.objects.create(
            branch=self.active_branch,
            name='Active Rider',
            phone='03001112244',
            status='AVAILABLE',
            is_active=True,
        )
        BranchRider.objects.create(
            branch=self.sandbox_branch,
            name='Sandbox Rider',
            phone='03000000103',
            status='AVAILABLE',
            is_active=True,
        )

        reviewer = User.objects.create_user(username='rev_42b', password='pw', is_guest=False)
        RestaurantReview.objects.create(restaurant=self.active_brand, user=reviewer, rating=5, comment='Active')
        RestaurantReview.objects.create(restaurant=self.sandbox_brand, user=reviewer, rating=4, comment='Sandbox')

        # HQ default views exclude inactive sandbox brand
        self.client.force_authenticate(user=self.super_user)
        hq_orders = self.client.get('/api/orders/')
        self.assertEqual(hq_orders.status_code, status.HTTP_200_OK)
        order_rows = hq_orders.data['results'] if isinstance(hq_orders.data, dict) else hq_orders.data
        self.assertEqual([o['guest_name'] for o in order_rows], ['Real Customer Order'])

        hq_orders_incl = self.client.get('/api/orders/?include_inactive=true')
        incl_rows = hq_orders_incl.data['results'] if isinstance(hq_orders_incl.data, dict) else hq_orders_incl.data
        self.assertEqual(len(incl_rows), 2)

        hq_riders = self.client.get('/api/admin/riders/')
        self.assertEqual(hq_riders.status_code, status.HTTP_200_OK)
        self.assertEqual([r['name'] for r in hq_riders.data], ['Active Rider'])

        hq_reviews = self.client.get('/api/reviews/')
        self.assertEqual(hq_reviews.status_code, status.HTTP_200_OK)
        rev_rows = hq_reviews.data['results'] if isinstance(hq_reviews.data, dict) else hq_reviews.data
        self.assertEqual([rv['comment'] for rv in rev_rows], ['Active'])

        # playreview_partner still sees its own sandbox orders & rider cleanly
        self.client.force_authenticate(user=self.play_partner)
        pr_orders = self.client.get('/api/orders/')
        self.assertEqual(pr_orders.status_code, status.HTTP_200_OK)
        pr_order_rows = pr_orders.data['results'] if isinstance(pr_orders.data, dict) else pr_orders.data
        self.assertEqual([o['guest_name'] for o in pr_order_rows], ['Play Review Sample'])

        pr_riders = self.client.get('/api/admin/riders/')
        self.assertEqual(pr_riders.status_code, status.HTTP_200_OK)
        self.assertEqual([r['name'] for r in pr_riders.data], ['Sandbox Rider'])

    def test_customer_crm_tabs_and_registered_first_ordering(self):
        reg = User.objects.create_user(
            username='real_user_1',
            email='real@example.com',
            password='pw',
            is_guest=False,
        )
        guest_ordered = User.objects.create_user(
            username='guest_ordered_1',
            password='pw',
            is_guest=True,
        )
        Order.objects.create(
            user=guest_ordered,
            restaurant=self.active_brand,
            branch=self.active_branch,
            guest_name='Ordered Guest',
            guest_phone='03001112255',
            delivery_address='Lahore',
            subtotal=Decimal('400.00'),
            total=Decimal('400.00'),
            status='delivered',
        )
        User.objects.create_user(
            username='guest_empty_1',
            password='pw',
            is_guest=True,
        )

        self.client.force_authenticate(user=self.super_user)
        all_resp = self.client.get('/api/admin/customers/')
        self.assertEqual(all_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(all_resp.data['results'][0]['username'], reg.username)
        self.assertEqual(all_resp.data['counts']['active'], 2)
        self.assertEqual(all_resp.data['counts']['guests_zero'], 1)

        active_resp = self.client.get('/api/admin/customers/?customer_type=active')
        self.assertEqual(
            [c['username'] for c in active_resp.data['results']],
            ['real_user_1', 'guest_ordered_1'],
        )

        zero_resp = self.client.get('/api/admin/customers/?customer_type=guests_zero')
        self.assertEqual([c['username'] for c in zero_resp.data['results']], ['guest_empty_1'])

    def test_password_rotation_revokes_prior_jwt_sessions(self):
        tokens = issue_jwt_pair_for_user(self.super_user)
        client_with_old = APIClient()
        client_with_old.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
        self.assertEqual(client_with_old.get('/api/users/profile/').status_code, status.HTTP_200_OK)

        self.super_user.set_password('NewRotatedStrong!42B')
        self.super_user.save()
        revoke_all_user_tokens(self.super_user)

        self.assertEqual(client_with_old.get('/api/users/profile/').status_code, status.HTTP_401_UNAUTHORIZED)
        refresh_resp = self.client.post('/api/auth/refresh/', {'refresh': tokens['refresh']}, format='json')
        self.assertEqual(refresh_resp.status_code, status.HTTP_401_UNAUTHORIZED)
