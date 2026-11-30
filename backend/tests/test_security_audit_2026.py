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
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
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
from promotions.models import Coupon, FlashDeal
from restaurants.models import (
    Branch,
    BranchRider,
    MenuCategory,
    MenuItem,
    PlatformSettings,
    Restaurant,
    RestaurantMediaPost,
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
