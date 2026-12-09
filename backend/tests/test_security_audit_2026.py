"""
Late-2026 Adversarial Security & Multi-Tenant Isolation Verification Suite.
Covers OWASP Top 10:2025, API Security Top 10, and GetFood ecosystem fixes
strictly against Django's isolated in-memory/test DB (zero live production hits).
"""
from datetime import time, timedelta
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APITestCase

from config.models import AdminAuditLog
from orders.models import BranchCashRegister, Order
from payments.models import Payment
from promotions.models import Coupon, FlashDeal, FlashDealRedemption
from restaurants.models import (
    Branch,
    BranchMenuItemAvailability,
    BranchRider,
    MenuCategory,
    MenuItem,
    PlatformSettings,
    Restaurant,
    RestaurantMediaPost,
    RestaurantReview,
)
from users.models import LoyaltyTransaction, ManagerProfile

User = get_user_model()

LOCAL_TEST_CACHE = {
    'default': {
        'BACKEND': 'django.core.cache.backends.locmem.LocMemCache',
        'LOCATION': 'sec-audit-2026-throttle',
    }
}


@override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'])
class SecurityAudit2026Tests(APITestCase):
    def setUp(self):
        cache.clear()
        PlatformSettings.objects.update_or_create(pk=1, defaults={'welcome_bonus_points': 0})

        self.super_admin = User.objects.create_superuser(
            username='hq_super',
            email='hq@getfoodpk.com',
            password='SuperStrongPassword!99',
        )

        # Brand A with 2 branches
        self.brand_a = Restaurant.objects.create(
            name='Tandoori Stop',
            slug='tandooristoppk',
            is_active=True,
            delivery_fee=Decimal('150.00'),
            min_order_amount=Decimal('0.00'),
            loyalty_points_ratio=100,
            opens_at=time(0, 0),
            closes_at=time(23, 59),
        )
        self.branch_a1 = Branch.objects.create(
            restaurant=self.brand_a,
            name='Johar Town',
            address='PIA Road, Johar Town',
            phone='03274945947',
            is_active=True,
        )
        self.branch_a2 = Branch.objects.create(
            restaurant=self.brand_a,
            name='Lake City',
            address='Lake City Mall Road',
            phone='03244441735',
            is_active=True,
        )
        self.cat_a = MenuCategory.objects.create(restaurant=self.brand_a, name='BBQ', is_active=True)
        self.item_a = MenuItem.objects.create(
            category=self.cat_a,
            name='Malai Boti',
            price=Decimal('1000.00'),
            is_available=True,
            options=[{'name': 'Extra Garlic Mayo', 'price_modifier': 80}],
        )
        self.rider_a1 = BranchRider.objects.create(
            branch=self.branch_a1, name='Rider A1', phone='03001000001', status='AVAILABLE', is_active=True
        )

        # Brand B with 1 branch
        self.brand_b = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            is_active=True,
            delivery_fee=Decimal('100.00'),
            min_order_amount=Decimal('0.00'),
            loyalty_points_ratio=100,
            opens_at=time(0, 0),
            closes_at=time(23, 59),
        )
        self.branch_b1 = Branch.objects.create(
            restaurant=self.brand_b,
            name='DHA Phase 1',
            address='Sector H DHA',
            phone='03257217221',
            is_active=True,
        )
        self.cat_b = MenuCategory.objects.create(restaurant=self.brand_b, name='Doner', is_active=True)
        self.item_b = MenuItem.objects.create(
            category=self.cat_b, name='Chicken Doner', price=Decimal('750.00'), is_available=True
        )
        self.rider_b1 = BranchRider.objects.create(
            branch=self.branch_b1, name='Rider B1', phone='03002000001', status='AVAILABLE', is_active=True
        )

        # Managers + Unassigned staff + Customers
        self.mgr_a1 = User.objects.create_user(
            username='mgr_a1', email='mgra1@getfoodpk.com', password='MgrPassword!2026', is_staff=True
        )
        ManagerProfile.objects.create(
            user=self.mgr_a1, restaurant=self.brand_a, branch=self.branch_a1, notification_email='mgra1@getfoodpk.com'
        )

        self.mgr_a2 = User.objects.create_user(
            username='mgr_a2', email='mgra2@getfoodpk.com', password='MgrPassword!2026', is_staff=True
        )
        ManagerProfile.objects.create(
            user=self.mgr_a2, restaurant=self.brand_a, branch=self.branch_a2, notification_email='mgra2@getfoodpk.com'
        )

        self.mgr_b1 = User.objects.create_user(
            username='mgr_b1', email='mgrb1@getfoodpk.com', password='MgrPassword!2026', is_staff=True
        )
        ManagerProfile.objects.create(
            user=self.mgr_b1, restaurant=self.brand_b, branch=self.branch_b1, notification_email='mgrb1@getfoodpk.com'
        )

        self.unassigned_staff = User.objects.create_user(
            username='rogue_staff', email='roguestaff@getfoodpk.com', password='MgrPassword!2026', is_staff=True
        )

        self.cust1 = User.objects.create_user(
            username='cust1', email='cust1@example.com', password='CustPassword!2026', phone='03009998877', loyalty_points=200
        )
        self.cust2 = User.objects.create_user(
            username='cust2', email='cust2@example.com', password='CustPassword!2026', phone='03005554433', loyalty_points=100
        )

        self.order_a1 = Order.objects.create(
            user=self.cust1,
            restaurant=self.brand_a,
            branch=self.branch_a1,
            rider=self.rider_a1,
            guest_name='Alice Customer',
            guest_phone='03009998877',
            delivery_address='House 44, Secret Street, Lahore',
            delivery_lat=Decimal('31.469700'),
            delivery_lng=Decimal('74.272800'),
            subtotal=Decimal('1000.00'),
            delivery_fee=Decimal('150.00'),
            total=Decimal('1150.00'),
            status='out_for_delivery',
            payment_method='cod',
        )
        self.order_a2 = Order.objects.create(
            user=self.cust2,
            restaurant=self.brand_a,
            branch=self.branch_a2,
            guest_name='Bilal Sister',
            guest_phone='03005554433',
            delivery_address='Villa 9, Lake City, Lahore',
            subtotal=Decimal('2000.00'),
            delivery_fee=Decimal('150.00'),
            total=Decimal('2150.00'),
            status='delivered',
            payment_method='cod',
        )

    # 1. GF-CRIT-01: OrderTrackView token leak & cross-tenant staff leak
    def test_01_order_track_redacts_tracking_token_and_pii_across_roles(self):
        # Anonymous lookup must NOT expose tracking_token, PII, GPS, or rider phone
        anon_res = self.client.get(f'/api/orders/{self.order_a1.id}/track/')
        self.assertEqual(anon_res.status_code, 200)
        d = anon_res.data['data']
        self.assertIsNone(d['tracking_token'])
        self.assertIsNone(d['guest_phone'])
        self.assertEqual(d['delivery_address'], '[Protected]')
        self.assertIsNone(d['delivery_lat'])
        self.assertIsNone(d['delivery_lng'])
        self.assertIsNone(d['rider'])
        self.assertNotIn('Alice', d['guest_name'])

        # Competing Brand B manager must NOT see Brand A PII via blanket is_staff
        self.client.force_authenticate(user=self.mgr_b1)
        cross_brand_res = self.client.get(f'/api/orders/{self.order_a1.id}/track/')
        self.assertEqual(cross_brand_res.status_code, 200)
        self.assertIsNone(cross_brand_res.data['data']['tracking_token'])
        self.assertIsNone(cross_brand_res.data['data']['guest_phone'])
        self.assertIsNone(cross_brand_res.data['data']['rider'])

        # Sister branch manager (Lake City) must NOT see Johar Town PII
        self.client.force_authenticate(user=self.mgr_a2)
        sister_res = self.client.get(f'/api/orders/{self.order_a1.id}/track/')
        self.assertEqual(sister_res.status_code, 200)
        self.assertIsNone(sister_res.data['data']['tracking_token'])
        self.assertIsNone(sister_res.data['data']['guest_phone'])

        # Same-branch manager sees full order tracking details
        self.client.force_authenticate(user=self.mgr_a1)
        own_mgr_res = self.client.get(f'/api/orders/{self.order_a1.id}/track/')
        self.assertEqual(own_mgr_res.status_code, 200)
        self.assertEqual(own_mgr_res.data['data']['guest_phone'], '03009998877')

        # Valid ?token=<tracking_token> preserves live Customer App v1.0.7 functionality
        self.client.force_authenticate(user=None)
        tok_res = self.client.get(
            f'/api/orders/{self.order_a1.id}/track/',
            {'token': str(self.order_a1.tracking_token)},
        )
        self.assertEqual(tok_res.status_code, 200)
        self.assertEqual(tok_res.data['data']['guest_phone'], '03009998877')
        self.assertEqual(tok_res.data['data']['delivery_address'], 'House 44, Secret Street, Lahore')

    # 2. GF-HIGH-04 & GF-HIGH-05: Cross-branch & cross-brand BOLA isolation
    def test_02_cross_brand_and_branch_bola_blocked(self):
        # Brand B manager cannot view/patch Brand A order or assign Brand B rider
        self.client.force_authenticate(user=self.mgr_b1)
        self.assertEqual(self.client.get(f'/api/orders/{self.order_a1.id}/').status_code, 404)
        self.assertEqual(
            self.client.post(
                f'/api/orders/{self.order_a1.id}/assign-rider/',
                {'rider_id': self.rider_b1.id},
                format='json',
            ).status_code,
            403,
        )
        # Brand B manager cannot confirm COD on Brand A order
        self.assertEqual(
            self.client.post('/api/payments/cod/confirm/', {'order_id': self.order_a1.id}, format='json').status_code,
            403,
        )

        # Brand A Manager cannot hijack Brand B rider or overwrite PII via PATCH /orders/{id}/
        self.client.force_authenticate(user=self.mgr_a1)
        patch_res = self.client.patch(
            f'/api/orders/{self.order_a1.id}/',
            {
                'rider_id': self.rider_b1.id,
                'guest_phone': '03000000000',
                'delivery_address': 'Attacker Warehouse',
                'total': '1.00',
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200)
        self.order_a1.refresh_from_db()
        self.assertEqual(self.order_a1.rider_id, self.rider_a1.id)
        self.assertEqual(self.order_a1.guest_phone, '03009998877')
        self.assertEqual(self.order_a1.delivery_address, 'House 44, Secret Street, Lahore')

        # Sister branch cash register blocked; unassigned staff fails closed; verified register immutable
        self.assertEqual(
            self.client.post(
                '/api/orders/cash-register/',
                {'branch_id': self.branch_a2.id, 'total_cod_handed_over': '500.00'},
                format='json',
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                '/api/orders/cash-register/',
                {'branch_id': self.branch_a1.id, 'total_cod_handed_over': '-10.00'},
                format='json',
            ).status_code,
            400,
        )
        BranchCashRegister.objects.create(
            branch=self.branch_a1,
            date=timezone.now().date(),
            total_orders_count=1,
            total_cod_collected=Decimal('100.00'),
            total_cod_handed_over=Decimal('100.00'),
            is_verified_by_admin=True,
        )
        self.assertEqual(
            self.client.post(
                '/api/orders/cash-register/',
                {'branch_id': self.branch_a1.id, 'total_cod_handed_over': '0.00'},
                format='json',
            ).status_code,
            403,
        )

        # Single-branch RestaurantAnalyticsView MUST NOT include sister branch (order_a2 Rs. 2150)
        ana_res = self.client.get(f'/api/analytics/restaurant/{self.brand_a.id}/')
        self.assertEqual(ana_res.status_code, 200)
        self.assertEqual(ana_res.data['summary']['revenue_30d'], 0.0)
        self.assertEqual(ana_res.data['summary']['orders_30d'], 1)
        self.assertEqual(len(ana_res.data['branches']), 1)
        self.assertEqual(ana_res.data['branches'][0]['id'], self.branch_a1.id)

        # Notification history scoped strictly per brand/branch
        AdminAuditLog.objects.create(
            user=self.super_admin,
            action='create',
            model_name='Notification',
            object_id='0',
            object_repr='Brand A Secret Broadcast',
            changes={'title': 'Secret Brand A', 'body': 'Promo', 'target': str(self.brand_a.id), 'topic': f'restaurant_{self.brand_a.id}'},
        )
        AdminAuditLog.objects.create(
            user=self.cust1,
            action='create',
            model_name='Notification',
            object_id=str(self.order_a1.id),
            object_repr=f'Order #{self.order_a1.id}',
            changes={'title': 'Rider Assigned', 'body': 'On way', 'target': f'order_{self.order_a1.id}'},
        )
        self.client.force_authenticate(user=self.mgr_b1)
        hist_res = self.client.get('/api/admin/notifications/history/?broadcasts_only=false')
        self.assertEqual(hist_res.status_code, 200)
        self.assertEqual(hist_res.data['total'], 0)

        # Unassigned staff fails closed on CashRegister, Notifications, MediaPosts
        self.client.force_authenticate(user=self.unassigned_staff)
        self.assertEqual(
            self.client.post('/api/orders/cash-register/', {'branch_id': self.branch_a1.id, 'total_cod_handed_over': '10'}).status_code,
            403,
        )
        self.assertEqual(self.client.get('/api/admin/notifications/history/').status_code, 403)
        self.assertEqual(
            self.client.post(
                '/api/dine-in-posts/',
                {'title': 'Test', 'restaurant': self.brand_a.id, 'media_url': 'https://res.cloudinary.com/qodsfm34/video/upload/a.mp4'},
                format='json',
            ).status_code,
            403,
        )

        # Cross-brand tagged menu item & cross-tenant post deletion blocked
        post_a = RestaurantMediaPost.objects.create(
            restaurant=self.brand_a,
            branch=self.branch_a1,
            title='Brand A Reel',
            media_type='VIDEO',
            media_url='https://res.cloudinary.com/qodsfm34/video/upload/test.mp4',
            is_active=True,
        )
        self.client.force_authenticate(user=self.mgr_b1)
        self.assertIn(self.client.delete(f'/api/dine-in-posts/{post_a.id}/').status_code, (403, 404))
        bad_tag = self.client.post(
            '/api/dine-in-posts/',
            {
                'title': 'Cross-tag',
                'media_type': 'VIDEO',
                'media_url': 'https://res.cloudinary.com/qodsfm34/video/upload/b.mp4',
                'linked_menu_item': self.item_a.id,
            },
            format='json',
        )
        self.assertEqual(bad_tag.status_code, 400)

    # 3. BFLA vertical escalation blocked
    def test_03_vertical_bfla_escalation_blocked(self):
        for actor in (self.cust1, self.mgr_a1):
            self.client.force_authenticate(user=actor)
            self.assertIn(self.client.get('/admin/analytics/').status_code, (302, 403))
            self.assertEqual(self.client.get('/api/analytics/platform/').status_code, 403)
            self.assertEqual(self.client.get('/api/admin/managers/').status_code, 403)
            self.assertEqual(self.client.get('/api/admin/customers/').status_code, 403)
            self.assertEqual(self.client.post('/api/orders/purge-all/', {'confirm_purge': 'YES_PURGE_ALL_ORDERS'}, format='json').status_code, 403)
            self.assertEqual(self.client.patch('/api/restaurants/platform-settings/', {'welcome_bonus_points': 999}, format='json').status_code, 403)

    # 4. GF-HIGH-02: Phone order hijacking on registration blocked
    def test_04_phone_hijack_on_registration_blocked(self):
        guest_order = Order.objects.create(
            user=None,
            restaurant=self.brand_a,
            branch=self.branch_a1,
            guest_name='Real Victim',
            guest_phone='03007776655',
            delivery_address='Private Home 99, DHA',
            subtotal=Decimal('500.00'),
            total=Decimal('500.00'),
        )
        reg = self.client.post(
            '/api/auth/register/',
            {
                'username': 'phone_hijacker',
                'email': 'hijacker@example.com',
                'password': 'StrongPassword!2026',
                'phone': '03007776655',
            },
            format='json',
        )
        self.assertEqual(reg.status_code, 201)
        guest_order.refresh_from_db()
        self.assertIsNone(guest_order.user)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['data']['tokens']['access']}")
        my_orders = self.client.get('/api/orders/my-orders/')
        self.assertEqual(my_orders.status_code, 200)
        rows = my_orders.data if isinstance(my_orders.data, list) else my_orders.data.get('results', [])
        self.assertEqual(len(rows), 0)

    # 5. GF-MED-01 & G2-C: Promo guards, FlashDeal max_orders atomic lock, Loyalty-on-Delivered
    def test_05_promo_guards_flash_deal_cap_and_loyalty_on_delivered(self):
        now = timezone.now()
        dine_coupon = Coupon.objects.create(
            code='DINEONLY',
            discount_type='flat',
            discount_value=Decimal('100.00'),
            restaurant=self.brand_a,
            branch=self.branch_a1,
            is_dine_in_only=True,
            valid_from=now - timedelta(days=1),
            valid_to=now + timedelta(days=1),
            usage_limit=10,
            per_user_limit=5,
            is_active=True,
        )
        deal = FlashDeal.objects.create(
            title='Limited Flash',
            deal_type='flat',
            discount_value=Decimal('200.00'),
            restaurant=self.brand_a,
            branch=self.branch_a1,
            item_scope_type='SPECIFIC_ITEMS',
            timing_type='ONE_TIME',
            start_time=now - timedelta(hours=1),
            end_time=now + timedelta(hours=2),
            max_orders=1,
            is_active=True,
        )
        deal.menu_items.add(self.item_a)

        self.client.force_authenticate(user=self.cust1)
        pts_before = self.cust1.loyalty_points

        # Dine-in-only coupon MUST fail on DELIVERY
        res_bad_mode = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'Block H Johar Town',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'coupon_code': dine_coupon.code,
                'items': [{'menu_item': self.item_a.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(res_bad_mode.status_code, 400)

        # Dine-In order with DINEONLY succeeds AND consumes FlashDeal #1 of 1
        # Loyalty points MUST remain 0 earned while status='received'
        res_ok = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DINE_IN',
                'table_number': 'T4',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'coupon_code': dine_coupon.code,
                'items': [{'menu_item': self.item_a.id, 'quantity': 1, 'selected_options': [{'name': 'Extra Garlic Mayo', 'price_modifier': -999}]}],
            },
            format='json',
        )
        self.assertEqual(res_ok.status_code, 201, res_ok.data)
        order_id = res_ok.data['data']['id']
        created_order = Order.objects.get(pk=order_id)
        # Item 1000 - Flash 200 + Valid DB Option 80 - Coupon 100 = 780.00 (client -999 ignored!)
        self.assertEqual(created_order.total, Decimal('780.00'))

        self.cust1.refresh_from_db()
        self.assertEqual(self.cust1.loyalty_points, pts_before)
        self.assertEqual(LoyaltyTransaction.objects.filter(order=created_order, transaction_type='earned').count(), 0)

        # FlashDeal.max_orders=1 reached -> next order still allowed at normal price OR wait:
        # resolve_active_deal_for_item checks is_currently_active() which checks current_redemption_count() >= max_orders!
        # Let's verify no free flash discount is given on order #2:
        res_second = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DINE_IN',
                'table_number': 'T5',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'items': [{'menu_item': self.item_a.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(res_second.status_code, 201)
        self.assertEqual(Decimal(res_second.data['data']['flash_discount']), Decimal('0.00'))

        # Transition created_order to 'delivered' -> earns floor(880 / 100) = 8 points exactly once!
        self.client.force_authenticate(user=self.mgr_a1)
        deliv_res = self.client.patch(f'/api/orders/{order_id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(deliv_res.status_code, 200)
        self.cust1.refresh_from_db()
        self.assertEqual(self.cust1.loyalty_points, pts_before + 8)
        self.assertEqual(LoyaltyTransaction.objects.filter(order=created_order, transaction_type='earned').count(), 1)

        # Idempotency check: re-saving delivered order never double-credits
        created_order.refresh_from_db()
        created_order.save()
        self.cust1.refresh_from_db()
        self.assertEqual(self.cust1.loyalty_points, pts_before + 8)

    # 6. Mass assignment defense
    def test_06_mass_assignment_privilege_and_points_ignored(self):
        res = self.client.post(
            '/api/auth/register/',
            {
                'username': 'mass_assign_user',
                'email': 'mass@example.com',
                'password': 'StrongPassword!2026',
                'is_staff': True,
                'is_superuser': True,
                'loyalty_points': 999999,
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        u = User.objects.get(username='mass_assign_user')
        self.assertFalse(u.is_staff)
        self.assertFalse(u.is_superuser)
        self.assertEqual(u.loyalty_points, 0)

        self.client.force_authenticate(user=u)
        self.client.patch('/api/users/profile/', {'is_staff': True, 'is_superuser': True, 'loyalty_points': 5000}, format='json')
        u.refresh_from_db()
        self.assertFalse(u.is_staff)
        self.assertFalse(u.is_superuser)
        self.assertEqual(u.loyalty_points, 0)

    # 7. GF-HIGH-06: Immediate JWT revocation, inactive lockout & staff email reset lock
    def test_07_immediate_jwt_revocation_and_reset_hardening(self):
        login_res = self.client.post(
            '/api/auth/login/',
            {'username': 'cust1', 'password': 'CustPassword!2026'},
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        old_access = login_res.data['access']
        old_refresh = login_res.data['refresh']

        # User changes password via /api/users/change-password/ -> old access & refresh revoked immediately
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {old_access}')
        cp_res = self.client.post(
            '/api/users/change-password/',
            {'old_password': 'CustPassword!2026', 'new_password': 'NewCustPassword!2026'},
            format='json',
        )
        self.assertEqual(cp_res.status_code, 200)

        self.assertEqual(self.client.get('/api/users/profile/').status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': old_refresh}, format='json').status_code, 401)

        # Admin resets manager password -> manager's old access & refresh tokens both rejected immediately
        mgr_login = self.client.post(
            '/api/auth/login/',
            {'username': 'mgr_a1', 'password': 'MgrPassword!2026'},
            format='json',
        )
        self.assertEqual(mgr_login.status_code, 200)
        mgr_old_access = mgr_login.data['access']
        mgr_old_refresh = mgr_login.data['refresh']
        self.client.force_authenticate(user=self.super_admin)
        mgr_cp = self.client.post(
            f'/api/admin/managers/{self.mgr_a1.id}/change-password/',
            {'password': 'NewMgrPassword!2026'},
            format='json',
        )
        self.assertEqual(mgr_cp.status_code, 200)
        self.client.force_authenticate(user=None)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {mgr_old_access}')
        self.assertEqual(self.client.get('/api/orders/').status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': mgr_old_refresh}, format='json').status_code, 401)

        # New login works cleanly
        new_login = self.client.post('/api/auth/login/', {'username': 'cust1', 'password': 'NewCustPassword!2026'}, format='json')
        self.assertEqual(new_login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {new_login.data['access']}")
        self.assertEqual(self.client.get('/api/users/profile/').status_code, 200)

        # Disabling account immediately blocks existing access token
        self.cust1.is_active = False
        self.cust1.save(update_fields=['is_active'])
        self.assertEqual(self.client.get('/api/users/profile/').status_code, 401)

        # Staff cannot reset password via ResetPasswordConfirmView; weak customer passwords rejected
        self.client.credentials()
        staff_uid = urlsafe_base64_encode(force_bytes(self.mgr_a1.pk))
        staff_tok = default_token_generator.make_token(self.mgr_a1)
        staff_reset = self.client.post(
            '/api/auth/reset-password-confirm/',
            {'uid': staff_uid, 'token': staff_tok, 'password': 'NewStaffPass!2026'},
            format='json',
        )
        self.assertEqual(staff_reset.status_code, 403)

        cust2_uid = urlsafe_base64_encode(force_bytes(self.cust2.pk))
        cust2_tok = default_token_generator.make_token(self.cust2)
        weak_reset = self.client.post(
            '/api/auth/reset-password-confirm/',
            {'uid': cust2_uid, 'token': cust2_tok, 'password': '123456'},
            format='json',
        )
        self.assertEqual(weak_reset.status_code, 400)

        # Duplicate customer email on ForgotPasswordView must not raise 500 MultipleObjectsReturned
        User.objects.create_user(username='cust2_dup', email='cust2@example.com', password='CustPassword!2026')
        dup_forgot = self.client.post('/api/auth/forgot-password/', {'email': 'cust2@example.com'}, format='json')
        self.assertEqual(dup_forgot.status_code, 200)

    # 8. GF-CRIT-05: Forged PayFast ITN & Google Auth verification
    def test_08_payment_webhooks_and_google_auth_fail_closed(self):
        with override_settings(GOOGLE_WEB_CLIENT_ID='client.apps.googleusercontent.com', GOOGLE_ALLOWED_CLIENT_IDS=['client.apps.googleusercontent.com']):
            with patch('google.oauth2.id_token.verify_oauth2_token', side_effect=ValueError('Bad signature')):
                g_res = self.client.post('/api/auth/google/', {'id_token': 'forged.jwt.token'}, format='json')
                self.assertEqual(g_res.status_code, 401)

        with override_settings(DEBUG=False, PAYFAST_IS_SANDBOX=True, PAYFAST_MERCHANT_ID='', PAYFAST_PASSPHRASE=''):
            itn_unconf = self.client.post('/api/payments/payfast/notify/', {'m_payment_id': '1'})
            self.assertEqual(itn_unconf.status_code, 503)

        payment = Payment.objects.create(order=self.order_a1, method='payfast', amount=self.order_a1.total, status='pending')
        from payments.views import generate_payfast_signature
        passphrase = 'live_secret_passphrase'
        payload = {
            'm_payment_id': str(payment.id),
            'pf_payment_id': 'pf-999',
            'payment_status': 'COMPLETE',
            'merchant_id': '99999999',
            'amount_gross': '1.00',  # Tampered amount!
        }
        payload['signature'] = generate_payfast_signature(payload, passphrase)
        with override_settings(DEBUG=False, PAYFAST_IS_SANDBOX=False, PAYFAST_MERCHANT_ID='99999999', PAYFAST_PASSPHRASE=passphrase):
            tampered_res = self.client.post(
                '/api/payments/payfast/notify/',
                payload,
                HTTP_X_FORWARDED_FOR='197.97.145.144',
            )
            self.assertEqual(tampered_res.status_code, 400)
            payment.refresh_from_db()
            self.assertEqual(payment.status, 'pending')

            # Production StripeWebhookView without secret fails closed 503
            self.assertEqual(self.client.post('/api/payments/stripe/webhook/').status_code, 503)

    # 9. GF-HIGH-03 & GF-CRIT-03: Payment Reflected XSS Escaping, Malicious Media URL & create_admin Safety
    def test_09_landing_xss_escaping_media_url_and_create_admin_non_overwrite(self):
        xss_probe = '123"><script>alert(1)</script>'
        for ep in ('/api/payments/stripe/success/', '/api/payments/stripe/cancel/', '/api/payments/payfast/success/', '/api/payments/payfast/cancel/'):
            r = self.client.get(ep, {'order_id': xss_probe})
            self.assertEqual(r.status_code, 200)
            body = r.content.decode('utf-8')
            self.assertNotIn('<script>alert(1)</script>', body)
            self.assertIn('&lt;script&gt;alert(1)&lt;/script&gt;', body)
            self.assertIn('X-Content-Type-Options', r.headers)
            self.assertEqual(r.headers['X-Content-Type-Options'], 'nosniff')

        # Malicious media_url rejected on dine-in-posts
        self.client.force_authenticate(user=self.mgr_a1)
        for bad_url in ('javascript:alert(1)', 'http://evil.com/x.mp4', 'https://evil.com/x.mp4'):
            bad_res = self.client.post(
                '/api/dine-in-posts/',
                {'title': 'Bad Reel', 'media_type': 'VIDEO', 'media_url': bad_url},
                format='json',
            )
            self.assertEqual(bad_res.status_code, 400)

        # create_admin must NEVER overwrite an existing superuser password
        existing_admin = User.objects.create_superuser(username='admin', email='admin@getfoodpk.com', password='CustomRotatedPassword!99')
        call_command('create_admin', stdout=StringIO())
        existing_admin.refresh_from_db()
        self.assertTrue(existing_admin.check_password('CustomRotatedPassword!99'))

    # 10. GF-HIGH-01: NUM_PROXIES=1 prevents X-Forwarded-For throttle spoofing
    @override_settings(CACHES=LOCAL_TEST_CACHE)
    def test_10_login_rate_limit_immune_to_xff_prefix_spoofing(self):
        cache.clear()
        statuses = []
        for i in range(12):
            # Attacker rotates leftmost IP while Heroku appends real client IP 198.51.100.77 rightmost
            r = self.client.post(
                '/api/auth/login/',
                {'username': 'cust1', 'password': 'WrongPassword'},
                format='json',
                HTTP_X_FORWARDED_FOR=f'10.0.0.{i}, 198.51.100.77',
            )
            statuses.append(r.status_code)
        self.assertIn(429, statuses)

    # 11. V-01: Restaurant create/delete locked to superuser & random manager password on signal
    def test_11_v01_restaurant_create_delete_superuser_only_and_random_manager_password(self):
        payload = {
            'name': 'Phase 38 Bistro',
            'slug': 'phase38bistro',
            'cuisine_type': 'BBQ',
            'address': '100 Main Blvd, Lahore',
            'city': 'Lahore',
            'phone': '03001112233',
            'opens_at': '09:00:00',
            'closes_at': '23:00:00',
        }
        for actor in (self.mgr_a1, self.unassigned_staff):
            self.client.force_authenticate(user=actor)
            self.assertEqual(self.client.post('/api/admin/restaurants/', payload, format='json').status_code, 403)
            self.assertEqual(self.client.delete(f'/api/admin/restaurants/{self.brand_a.id}/').status_code, 403)

        self.client.force_authenticate(user=self.super_admin)
        create_res = self.client.post('/api/admin/restaurants/', payload, format='json')
        self.assertEqual(create_res.status_code, 201, create_res.data)
        new_rest_id = create_res.data['id']

        auto_mgr = User.objects.get(username='manager_phase38bistro')
        self.assertFalse(auto_mgr.check_password('phase38bistro@2025'))
        self.assertTrue(auto_mgr.must_change_password)
        self.assertIsNotNone(auto_mgr.password_changed_at)
        self.assertTrue(auto_mgr.is_staff)
        self.assertTrue(auto_mgr.is_active)

        del_res = self.client.delete(f'/api/admin/restaurants/{new_rest_id}/')
        self.assertEqual(del_res.status_code, 204)

    # 12. V-02: Unassigned is_staff=True rejected 403 on POST/PATCH /api/admin/menu-items/
    def test_12_v02_unassigned_staff_menu_items_and_cross_brand_category_blocked(self):
        self.client.force_authenticate(user=self.unassigned_staff)
        post_res = self.client.post(
            '/api/admin/menu-items/',
            {'category': self.cat_a.id, 'name': 'Rogue Dish', 'price': '100.00'},
            format='json',
        )
        self.assertEqual(post_res.status_code, 403)
        patch_res = self.client.patch(
            f'/api/admin/menu-items/{self.item_a.id}/',
            {'price': '1.00'},
            format='json',
        )
        self.assertEqual(patch_res.status_code, 403)
        self.item_a.refresh_from_db()
        self.assertEqual(self.item_a.price, Decimal('1000.00'))

        self.client.force_authenticate(user=self.mgr_a1)
        cross_create = self.client.post(
            '/api/admin/menu-items/',
            {'category': self.cat_b.id, 'name': 'Cross Brand Dish', 'price': '200.00'},
            format='json',
        )
        self.assertEqual(cross_create.status_code, 400)
        cross_patch = self.client.patch(
            f'/api/admin/menu-items/{self.item_a.id}/',
            {'category': self.cat_b.id},
            format='json',
        )
        self.assertEqual(cross_patch.status_code, 400)
        self.assertEqual(
            self.client.patch(f'/api/admin/menu-items/{self.item_b.id}/', {'price': '1.00'}, format='json').status_code,
            404,
        )
        own_patch = self.client.patch(
            f'/api/admin/menu-items/{self.item_a.id}/',
            {'price': '1050.00'},
            format='json',
        )
        self.assertEqual(own_patch.status_code, 200)

    # 13. V-03: Single-branch manager cannot toggle sibling/brand-wide; exact group matching enforced
    def test_13_v03_branch_item_availability_strict_branch_and_exact_group_match(self):
        self.client.force_authenticate(user=self.mgr_a1)
        sibling_res = self.client.post(
            '/api/restaurants/branch-item-availability/',
            {'branch_id': self.branch_a2.id, 'menu_item_id': self.item_a.id, 'is_available': False},
            format='json',
        )
        self.assertEqual(sibling_res.status_code, 403)

        brand_wide_res = self.client.post(
            '/api/restaurants/branch-item-availability/',
            {'menu_item_id': self.item_a.id, 'is_available': False},
            format='json',
        )
        self.assertEqual(brand_wide_res.status_code, 403)
        self.item_a.refresh_from_db()
        self.assertTrue(self.item_a.is_available)

        own_res = self.client.post(
            '/api/restaurants/branch-item-availability/',
            {'branch_id': self.branch_a1.id, 'menu_item_id': self.item_a.id, 'is_available': False},
            format='json',
        )
        self.assertEqual(own_res.status_code, 200)
        override = BranchMenuItemAvailability.objects.get(branch=self.branch_a1, menu_item=self.item_a)
        self.assertFalse(override.is_available)

        # Substring group collision check: 'stop' is a substring of 'manager_tandooristoppk'
        short_brand = Restaurant.objects.create(
            name='Stop Cafe',
            slug='stop',
            cuisine_type='Cafe',
            address='Gulberg',
            city='Lahore',
            phone='03004445566',
            is_active=True,
            opens_at=time(0, 0),
            closes_at=time(23, 59),
        )
        short_cat = MenuCategory.objects.create(restaurant=short_brand, name='Drinks', is_active=True)
        short_item = MenuItem.objects.create(category=short_cat, name='Iced Latte', price=Decimal('450.00'), is_available=True)

        group_only_mgr = User.objects.create_user(
            username='group_only_ts', email='gots@getfoodpk.com', password='MgrPassword!2026', is_staff=True
        )
        ts_group, _ = Group.objects.get_or_create(name='manager_tandooristoppk')
        group_only_mgr.groups.add(ts_group)
        self.client.force_authenticate(user=group_only_mgr)
        self.assertEqual(
            self.client.post(
                '/api/restaurants/branch-item-availability/',
                {'menu_item_id': short_item.id, 'is_available': False},
                format='json',
            ).status_code,
            403,
        )

        self.client.force_authenticate(user=self.unassigned_staff)
        self.assertEqual(
            self.client.post(
                '/api/restaurants/branch-item-availability/',
                {'branch_id': self.branch_a1.id, 'menu_item_id': self.item_a.id, 'is_available': False},
                format='json',
            ).status_code,
            403,
        )

    # 14. V-04: display_order_id read-only on create; numeric lookup prioritizes pk without 500
    def test_14_v04_display_order_id_readonly_and_numeric_lookup_precedence(self):
        self.client.force_authenticate(user=self.cust1)
        create_res = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'Block H Johar Town',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'display_order_id': str(self.order_a1.id),
                'items': [{'menu_item': self.item_a.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201, create_res.data)
        created_id = create_res.data['data']['id']
        created_disp = create_res.data['data']['display_order_id']
        self.assertNotEqual(created_disp, str(self.order_a1.id))
        self.assertTrue(created_disp.startswith('TS-'))

        # Force a colliding display_order_id in DB and confirm numeric pk takes precedence without 500
        Order.objects.create(
            user=self.cust2,
            restaurant=self.brand_b,
            branch=self.branch_b1,
            display_order_id=str(self.order_a1.id),
            guest_name='Collision Order',
            guest_phone='03005554433',
            delivery_address='DHA Phase 1',
            subtotal=Decimal('750.00'),
            total=Decimal('850.00'),
        )

        self.client.force_authenticate(user=None)
        track_res = self.client.get(f'/api/orders/{self.order_a1.id}/track/')
        self.assertEqual(track_res.status_code, 200)
        self.assertEqual(track_res.data['data']['id'], self.order_a1.id)

        self.client.force_authenticate(user=self.cust1)
        detail_res = self.client.get(f'/api/orders/{self.order_a1.id}/')
        self.assertEqual(detail_res.status_code, 200)
        self.assertEqual(detail_res.data['id'], self.order_a1.id)

        self.client.force_authenticate(user=self.mgr_a1)
        assign_res = self.client.post(
            f'/api/orders/{self.order_a1.id}/assign-rider/',
            {'rider_id': self.rider_a1.id},
            format='json',
        )
        self.assertEqual(assign_res.status_code, 200)

        disp_track_res = self.client.get(f'/api/orders/{created_disp}/track/')
        self.assertEqual(disp_track_res.status_code, 200)
        self.assertEqual(disp_track_res.data['data']['id'], created_id)

    # 15. V-05 & C-04: Dine-in posts enforce Cloudinary HTTPS URLs, ignore spoofed thumbnails, and verify magic bytes
    @override_settings(_CLOUDINARY_ACTIVE=True, CLOUDINARY_CLOUD_NAME='qodsfm34', CLOUDINARY_API_KEY='k')
    def test_15_v05_c04_dine_in_posts_url_validation_spoofed_thumbnail_and_magic_bytes(self):
        self.client.force_authenticate(user=self.mgr_a1)

        # POST ignores raw spoofed thumbnail_url and derives safe Cloudinary poster
        post_res = self.client.post(
            '/api/dine-in-posts/',
            {
                'title': 'Sizzling Tikka',
                'media_type': 'VIDEO',
                'media_url': 'https://res.cloudinary.com/qodsfm34/video/upload/v1/foodsphere/reels/tikka.mp4',
                'thumbnail_url': 'https://evil.com/phish.jpg',
            },
            format='json',
        )
        self.assertEqual(post_res.status_code, 201, post_res.data)
        post = RestaurantMediaPost.objects.get(pk=post_res.data['id'])
        self.assertNotIn('evil.com', post.thumbnail_url)
        self.assertIn('/video/upload/so_0,f_jpg,q_auto,w_600/', post.thumbnail_url)

        # PATCH rejects non-Cloudinary / insecure media_url and thumbnail_url
        for bad_patch in (
            {'media_url': 'https://evil.com/evil.mp4'},
            {'media_url': 'http://res.cloudinary.com/qodsfm34/video/upload/v1/tikka.mp4'},
            {'thumbnail_url': 'https://evil.com/evil.jpg'},
            {'thumbnail_url': 'javascript:alert(1)'},
        ):
            r = self.client.patch(f'/api/dine-in-posts/{post.id}/', bad_patch, format='json')
            self.assertEqual(r.status_code, 400, bad_patch)

        # Spoofed/extensionless uploads fail cleanly with 400
        bad_uploads = [
            ('VIDEO', SimpleUploadedFile('evil.mp4', b'not-a-mp4' + b'\x00' * 32, content_type='video/mp4')),
            ('VIDEO', SimpleUploadedFile('evil.mp4', b'\x89PNG\r\n\x1a\n' + b'\x00' * 32, content_type='video/mp4')),
            ('VIDEO', SimpleUploadedFile('evil', b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 32, content_type='video/mp4')),
            ('IMAGE', SimpleUploadedFile('evil.jpg', b'\x89PNG\r\n\x1a\n' + b'\x00' * 32, content_type='image/png')),
        ]
        for mtype, fobj in bad_uploads:
            up_res = self.client.post(
                '/api/dine-in-posts/',
                {'title': 'Spoofed Upload', 'media_type': mtype, 'media_file': fobj},
                format='multipart',
            )
            self.assertEqual(up_res.status_code, 400, fobj.name)

        # Legitimate MP4 header passes cleanly
        valid_mp4 = SimpleUploadedFile('valid.mp4', b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 32, content_type='video/mp4')
        with patch('cloudinary.uploader.upload_large', return_value={
            'secure_url': 'https://res.cloudinary.com/qodsfm34/video/upload/v1/foodsphere/dine_in_videos/valid.mp4',
            'public_id': 'foodsphere/dine_in_videos/valid',
        }):
            ok_res = self.client.post(
                '/api/dine-in-posts/',
                {'title': 'Real MP4', 'media_type': 'VIDEO', 'media_file': valid_mp4},
                format='multipart',
            )
        self.assertEqual(ok_res.status_code, 201, ok_res.data)

    # 16. V-06: Duplicate email blocked, google_sub locks email, first Google bind revokes prior JWTs
    def test_16_v06_profile_email_uniqueness_google_lock_and_token_revocation_on_bind(self):
        login_res = self.client.post(
            '/api/auth/login/',
            {'username': 'cust1', 'password': 'CustPassword!2026'},
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        old_access = login_res.data['access']
        old_refresh = login_res.data['refresh']

        # Duplicate email via PATCH /api/users/profile/ returns 400
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {old_access}')
        dup_res = self.client.patch('/api/users/profile/', {'email': 'CUST2@EXAMPLE.COM'}, format='json')
        self.assertEqual(dup_res.status_code, 400)
        self.cust1.refresh_from_db()
        self.assertEqual(self.cust1.email, 'cust1@example.com')

        # First-time verified Google email bind revokes prior JWTs immediately
        self.client.credentials()
        mock_claims = {
            'aud': 'client.apps.googleusercontent.com',
            'iss': 'https://accounts.google.com',
            'email_verified': True,
            'sub': 'google-sub-cust1-unique',
            'email': 'cust1@example.com',
            'given_name': 'Alice',
        }
        with override_settings(
            GOOGLE_WEB_CLIENT_ID='client.apps.googleusercontent.com',
            GOOGLE_ALLOWED_CLIENT_IDS=['client.apps.googleusercontent.com'],
        ):
            with patch('google.oauth2.id_token.verify_oauth2_token', return_value=mock_claims):
                g_res = self.client.post('/api/auth/google/', {'id_token': 'valid.google.id.token'}, format='json')
        self.assertEqual(g_res.status_code, 200, g_res.data)
        new_access = g_res.data['data']['tokens']['access']

        # Old access and refresh tokens must be rejected (401) immediately
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {old_access}')
        self.assertEqual(self.client.get('/api/users/profile/').status_code, 401)
        self.client.credentials()
        self.assertEqual(self.client.post('/api/auth/refresh/', {'refresh': old_refresh}, format='json').status_code, 401)

        # New Google-linked account cannot change email via profile PATCH
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {new_access}')
        change_email_res = self.client.patch('/api/users/profile/', {'email': 'newowner@example.com'}, format='json')
        self.assertEqual(change_email_res.status_code, 400)
        self.cust1.refresh_from_db()
        self.assertEqual(self.cust1.email, 'cust1@example.com')
        self.assertEqual(self.cust1.google_sub, 'google-sub-cust1-unique')

        ok_phone_res = self.client.patch('/api/users/profile/', {'phone': '03001119988'}, format='json')
        self.assertEqual(ok_phone_res.status_code, 200)

    # 17. V-07: Rejected out_for_delivery -> cancelled PATCH never refunds/inflates loyalty points
    def test_17_v07_rejected_order_cancellation_does_not_refund_loyalty_points(self):
        LoyaltyTransaction.objects.create(
            user=self.cust1,
            order=self.order_a1,
            points=-50,
            transaction_type='redeemed',
            description='Redeemed 50 pts on order_a1',
        )
        pts_before = self.cust1.loyalty_points
        tx_count_before = LoyaltyTransaction.objects.filter(order=self.order_a1).count()

        for actor in (self.mgr_a1, self.super_admin):
            self.client.force_authenticate(user=actor)
            res = self.client.patch(
                f'/api/orders/{self.order_a1.id}/',
                {'status': 'cancelled', 'cancellation_reason': 'Attempt cancel out_for_delivery'},
                format='json',
            )
            self.assertEqual(res.status_code, 400)
            self.cust1.refresh_from_db()
            self.order_a1.refresh_from_db()
            self.assertEqual(self.cust1.loyalty_points, pts_before)
            self.assertEqual(LoyaltyTransaction.objects.filter(order=self.order_a1).count(), tx_count_before)
            self.assertEqual(self.order_a1.status, 'out_for_delivery')

    # 18. C-01: Brand A manager cannot attach Brand B menu_items/categories to FlashDeal
    def test_18_c01_flash_deal_cross_brand_items_and_categories_blocked(self):
        now = timezone.now()
        base_payload = {
            'title': 'Cross Brand Exploit Deal',
            'deal_type': 'flat',
            'discount_value': '100.00',
            'timing_type': 'ONE_TIME',
            'start_time': (now - timedelta(hours=1)).isoformat(),
            'end_time': (now + timedelta(hours=2)).isoformat(),
            'is_active': True,
        }
        self.client.force_authenticate(user=self.mgr_a1)

        bad_payloads = [
            {**base_payload, 'item_scope_type': 'SPECIFIC_ITEMS', 'menu_items': [self.item_b.id]},
            {**base_payload, 'restaurant': self.brand_b.id, 'item_scope_type': 'SPECIFIC_ITEMS', 'menu_items': [self.item_b.id]},
            {**base_payload, 'restaurant': self.brand_a.id, 'item_scope_type': 'CATEGORY', 'categories': [self.cat_b.id]},
            {**base_payload, 'item_scope_type': 'CATEGORY', 'categories': [self.cat_b.id]},
        ]
        for payload in bad_payloads:
            res = self.client.post('/api/flash-deals/', payload, format='json')
            self.assertEqual(res.status_code, 400, payload)

        ok_res = self.client.post(
            '/api/flash-deals/',
            {**base_payload, 'restaurant': self.brand_a.id, 'item_scope_type': 'SPECIFIC_ITEMS', 'menu_items': [self.item_a.id]},
            format='json',
        )
        self.assertEqual(ok_res.status_code, 201, ok_res.data)

    # 19. C-02: FlashDeal.min_subtotal enforced against cart gross_subtotal at checkout
    def test_19_c02_flash_deal_min_subtotal_enforced_at_checkout(self):
        now = timezone.now()
        deal = FlashDeal.objects.create(
            title='Min 2000 Deal',
            deal_type='flat',
            discount_value=Decimal('200.00'),
            min_subtotal=Decimal('2000.00'),
            restaurant=self.brand_a,
            branch=self.branch_a1,
            item_scope_type='SPECIFIC_ITEMS',
            timing_type='ONE_TIME',
            start_time=now - timedelta(hours=1),
            end_time=now + timedelta(hours=2),
            is_active=True,
        )
        deal.menu_items.add(self.item_a)

        self.client.force_authenticate(user=self.cust1)
        # Cart gross_subtotal = 1000 < 2000 -> deal skipped, 0 FlashDealRedemption
        res_below = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'Block H Johar Town',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'items': [{'menu_item': self.item_a.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(res_below.status_code, 201, res_below.data)
        order_below = Order.objects.get(pk=res_below.data['data']['id'])
        self.assertEqual(order_below.subtotal, Decimal('1000.00'))
        self.assertEqual(order_below.discount, Decimal('0.00'))
        self.assertEqual(order_below.total, Decimal('1150.00'))
        self.assertEqual(FlashDealRedemption.objects.filter(order=order_below).count(), 0)

        # Cart gross_subtotal = 2000 >= 2000 -> deal applied cleanly
        res_above = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'Block H Johar Town',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'items': [{'menu_item': self.item_a.id, 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(res_above.status_code, 201, res_above.data)
        order_above = Order.objects.get(pk=res_above.data['data']['id'])
        self.assertEqual(order_above.subtotal, Decimal('2000.00'))
        self.assertEqual(order_above.discount, Decimal('400.00'))
        self.assertEqual(order_above.total, Decimal('1750.00'))
        self.assertEqual(FlashDealRedemption.objects.filter(order=order_above, flash_deal=deal).count(), 1)

        # min_subtotal=0 applies cleanly at 1000
        deal.min_subtotal = Decimal('0.00')
        deal.save(update_fields=['min_subtotal'])
        res_zero_min = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.brand_a.id,
                'branch': self.branch_a1.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'Block H Johar Town',
                'guest_phone': '03009998877',
                'payment_method': 'cod',
                'items': [{'menu_item': self.item_a.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(res_zero_min.status_code, 201, res_zero_min.data)
        order_zero_min = Order.objects.get(pk=res_zero_min.data['data']['id'])
        self.assertEqual(order_zero_min.discount, Decimal('200.00'))
        self.assertEqual(FlashDealRedemption.objects.filter(order=order_zero_min, flash_deal=deal).count(), 1)

    # 20. C-03: Authenticated non-owner cannot review unlinked delivered guest order without matching tracking_token
    def test_20_c03_guest_order_review_requires_valid_tracking_token(self):
        guest_order = Order.objects.create(
            user=None,
            restaurant=self.brand_a,
            branch=self.branch_a1,
            guest_name='Walk-in Guest',
            guest_phone='03007778899',
            delivery_address='Guest Street 1',
            subtotal=Decimal('1000.00'),
            total=Decimal('1150.00'),
            status='delivered',
        )

        self.client.force_authenticate(user=self.cust2)
        for bad_payload in (
            {'order': guest_order.id, 'rating': 5, 'comment': 'Hijacked review'},
            {'order': guest_order.id, 'rating': 5, 'comment': 'Wrong token', 'tracking_token': 'wrong-token'},
            {'order': guest_order.id, 'rating': 5, 'comment': 'Null token', 'tracking_token': 'null'},
        ):
            r = self.client.post(f'/api/restaurants/{self.brand_a.slug}/reviews/', bad_payload, format='json')
            self.assertEqual(r.status_code, 403, bad_payload)
        self.assertEqual(RestaurantReview.objects.filter(order=guest_order).count(), 0)

        ok_res = self.client.post(
            f'/api/restaurants/{self.brand_a.slug}/reviews/',
            {
                'order': guest_order.id,
                'rating': 5,
                'comment': 'Verified guest review',
                'tracking_token': str(guest_order.tracking_token),
            },
            format='json',
        )
        self.assertEqual(ok_res.status_code, 201, ok_res.data)
        self.assertEqual(RestaurantReview.objects.filter(order=guest_order).count(), 1)

    # 21. R2: Deactivated manager rejected 401 on login, refresh, and protected endpoints
    def test_21_r2_deactivated_manager_rejected_everywhere(self):
        login_res = self.client.post(
            '/api/auth/login/',
            {'username': 'mgr_a1', 'password': 'MgrPassword!2026'},
            format='json',
        )
        self.assertEqual(login_res.status_code, 200)
        pre_access = login_res.data['access']
        pre_refresh = login_res.data['refresh']

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {pre_access}')
        self.assertEqual(self.client.get('/api/orders/').status_code, 200)

        # Deactivate manager
        self.mgr_a1.is_active = False
        self.mgr_a1.save(update_fields=['is_active'])

        # 1. Login rejected 401
        self.client.credentials()
        relogin = self.client.post(
            '/api/auth/login/',
            {'username': 'mgr_a1', 'password': 'MgrPassword!2026'},
            format='json',
        )
        self.assertEqual(relogin.status_code, 401)

        # 2. Refresh rejected 401
        refresh_res = self.client.post('/api/auth/refresh/', {'refresh': pre_refresh}, format='json')
        self.assertEqual(refresh_res.status_code, 401)

        # 3. Protected endpoints reject pre-deactivation access token with 401
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {pre_access}')
        for ep in ('/api/orders/', '/api/users/profile/', '/api/admin/restaurants/'):
            self.assertEqual(self.client.get(ep).status_code, 401, ep)

    # 22. Play Store Deletion Compliance: deleting customer account scrubs Order delivery PII & preserves totals
    def test_22_account_deletion_scrubs_order_delivery_pii_and_preserves_financial_totals(self):
        order = Order.objects.create(
            user=self.cust1,
            restaurant=self.brand_a,
            branch=self.branch_a1,
            guest_name='Alice PII',
            guest_phone='03001112233',
            delivery_address='House 42, Secret Street, DHA Lahore',
            delivery_lat=Decimal('31.469700'),
            delivery_lng=Decimal('74.376200'),
            special_instructions='Ring bell twice, call 03001112233',
            subtotal=Decimal('1000.00'),
            delivery_fee=Decimal('150.00'),
            discount=Decimal('0.00'),
            total=Decimal('1150.00'),
            status='delivered',
        )
        self.client.force_authenticate(user=self.cust1)
        res = self.client.delete('/api/users/profile/')
        self.assertEqual(res.status_code, 200)

        order.refresh_from_db()
        self.assertIsNone(order.user)
        self.assertEqual(order.guest_name, 'Deleted User')
        self.assertEqual(order.guest_phone, '')
        self.assertEqual(order.delivery_address, '[Deleted]')
        self.assertIsNone(order.delivery_lat)
        self.assertIsNone(order.delivery_lng)
        self.assertEqual(order.special_instructions, '')
        self.assertEqual(order.subtotal, Decimal('1000.00'))
        self.assertEqual(order.total, Decimal('1150.00'))
