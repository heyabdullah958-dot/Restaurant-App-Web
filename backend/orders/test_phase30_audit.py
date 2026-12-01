from datetime import time, timedelta
from decimal import Decimal
import os
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import connection
from django.test import TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from config.models import AdminAuditLog
from orders.models import CashSettlementLog, Order, OrderItem
from promotions.deal_engine import resolve_active_deal_for_item
from promotions.models import Coupon, FlashDeal
from restaurants.media_service import build_cloudinary_video_thumbnail, handle_media_upload_or_url
from restaurants.models import (
    Branch,
    BranchRider,
    MenuCategory,
    MenuItem,
    Restaurant,
    RestaurantMediaPost,
    RestaurantReview,
)
from restaurants.serializers import RestaurantMediaPostSerializer
from users.models import LoyaltyTransaction, ManagerProfile

User = get_user_model()


class Phase30AuditRegressionTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.super_user = User.objects.create_superuser(
            username='super_phase30',
            email='super30@test.com',
            password='superpassword123',
        )

        self.blue = Restaurant.objects.create(
            name='Blue',
            slug='dineatblue',
            cuisine_type='Seafood',
            address='Old',
            city='Karachi',
            phone='+923007654321',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=True,
        )
        self.jushh = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            cuisine_type='Turkish',
            address='DHA',
            city='Lahore',
            phone='+923112345678',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=True,
        )
        self.tandoori = Restaurant.objects.create(
            name='Tandoori Stop',
            slug='tandooristoppk',
            cuisine_type='Desi BBQ',
            address='Lahore',
            city='Lahore',
            phone='+923221234567',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=True,
        )
        self.fomo = Restaurant.objects.create(
            name='Get A Fomo',
            slug='getafomo',
            cuisine_type='Cafe',
            address='Gulberg',
            city='Islamabad',
            phone='+923551234567',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=True,
        )

        self.ts_mozang = Branch.objects.create(
            restaurant=self.tandoori,
            name='Mozang Chungi',
            address='16-B Temple Road, Mozang Chungi',
            phone='0327-4945947',
            is_active=True,
        )
        self.jushh_dha = Branch.objects.create(
            restaurant=self.jushh,
            name='DHA Phase 1',
            address='Sector H, DHA Phase 1',
            phone='03257217221',
            is_active=True,
        )

        self.cat_ts = MenuCategory.objects.create(restaurant=self.tandoori, name='Sajji', order=1)
        self.item_ts_1 = MenuItem.objects.create(category=self.cat_ts, name='Peri Peri Chicken Sajji', price=Decimal('1500.00'))
        self.item_ts_2 = MenuItem.objects.create(category=self.cat_ts, name='Nawabi Handi Boneless', price=Decimal('1800.00'))

        self.cat_jushh = MenuCategory.objects.create(restaurant=self.jushh, name='Turkish', order=1)
        self.item_jushh_doner = MenuItem.objects.create(category=self.cat_jushh, name='Turkish Doner', price=Decimal('800.00'))
        self.item_jushh_dessert = MenuItem.objects.create(category=self.cat_jushh, name='Lotus Can Dessert', price=Decimal('450.00'))

    def test_01_platform_analytics_brand_ranking_sorted_by_revenue_desc(self):
        # Blue gets 3 un-delivered orders (0 delivered revenue); Jushh gets 2 delivered orders (Rs. 2,800)
        for _ in range(3):
            Order.objects.create(
                restaurant=self.blue,
                subtotal=Decimal('1000.00'),
                delivery_fee=Decimal('0.00'),
                total=Decimal('1000.00'),
                delivery_address='Counter',
                status='preparing',
            )
        for _ in range(2):
            Order.objects.create(
                restaurant=self.jushh,
                branch=self.jushh_dha,
                subtotal=Decimal('1400.00'),
                delivery_fee=Decimal('0.00'),
                total=Decimal('1400.00'),
                delivery_address='Counter Pickup - DHA Phase 1',
                status='delivered',
            )

        self.client.force_authenticate(user=self.super_user)
        resp = self.client.get('/api/analytics/platform/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        breakdown = resp.data['restaurant_breakdown']
        self.assertEqual(breakdown[0]['slug'], 'jushhpk')
        self.assertEqual(breakdown[0]['revenue_30d'], 2800.0)
        # Next rank should have 3 orders > 0 orders
        self.assertEqual(breakdown[1]['slug'], 'dineatblue')

    @patch.dict(os.environ, {'FCM_SERVICE_ACCOUNT_JSON': ''}, clear=False)
    def test_02_send_notification_fallback_and_public_broadcasts(self):
        # Also insert a per-order notification (object_id > 0) to confirm it is filtered out of public broadcasts
        AdminAuditLog.objects.create(
            user=self.super_user,
            action='create',
            model_name='Notification',
            object_id=999,
            object_repr='Order Push',
            changes={'title': 'Order Delivered!', 'body': 'Secret', 'target': 'order_999'},
        )

        self.client.force_authenticate(user=self.super_user)
        resp = self.client.post(
            '/api/admin/notifications/send/',
            {'title': 'Weekend Promo', 'body': '20% OFF Jushh PK tonight!', 'target': self.jushh.id},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.data['success'])
        self.assertEqual(resp.data['delivery_mode'], 'in_app_feed')

        # Public feed (AllowAny) returns marketing broadcast without order-specific alerts
        self.client.force_authenticate(user=None)
        pub_resp = self.client.get('/api/notifications/broadcasts/')
        self.assertEqual(pub_resp.status_code, status.HTTP_200_OK)
        titles = [r['title'] for r in pub_resp.data['results']]
        self.assertIn('Weekend Promo', titles)
        self.assertNotIn('Order Delivered!', titles)

    def test_03_partial_coupon_patch_is_active_never_fails_when_dates_are_older(self):
        past_start = timezone.now() - timedelta(days=30)
        past_end = timezone.now() - timedelta(days=5)
        coupon = Coupon.objects.create(
            code='OLDCOUPON',
            discount_type='flat',
            discount_value=Decimal('100.00'),
            min_subtotal=Decimal('500.00'),
            valid_from=past_start,
            valid_to=past_end,
            is_active=True,
        )

        self.client.force_authenticate(user=self.super_user)
        resp = self.client.patch(f'/api/coupons/{coupon.id}/', {'is_active': False}, format='json')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        coupon.refresh_from_db()
        self.assertFalse(coupon.is_active)

    def test_04_flash_deal_pickup_mode_matches_pickup_and_takeaway(self):
        deal = FlashDeal.objects.create(
            title='Pickup Only Deal',
            restaurant=self.jushh,
            order_mode='PICKUP',
            item_scope_type='ENTIRE_MENU',
            deal_type='percentage',
            discount_value=Decimal('15.00'),
            timing_type='ONE_TIME',
            start_time=timezone.now() - timedelta(hours=1),
            end_time=timezone.now() + timedelta(hours=3),
            is_active=True,
        )

        matched_pickup = resolve_active_deal_for_item(self.item_jushh_doner, order_mode='PICKUP')
        matched_takeaway = resolve_active_deal_for_item(self.item_jushh_doner, order_mode='TAKEAWAY')
        skipped_delivery = resolve_active_deal_for_item(self.item_jushh_doner, order_mode='DELIVERY')

        self.assertIsNotNone(matched_pickup)
        self.assertEqual(matched_pickup['deal_id'], deal.id)
        self.assertIsNotNone(matched_takeaway)
        self.assertIsNone(skipped_delivery)

        resp_pickup = self.client.get(f'/api/flash-deals/active/?restaurant_id={self.jushh.id}&order_mode=PICKUP')
        self.assertEqual(resp_pickup.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp_pickup.data['results'] if 'results' in resp_pickup.data else resp_pickup.data), 1)

    def test_05_sync_phase30_master_data_command(self):
        post = RestaurantMediaPost.objects.create(
            restaurant=self.tandoori,
            title='BBQ Platter',
            media_type='VIDEO',
            media_url='https://res.cloudinary.com/qodsfm34/video/upload/v1793799319/foodsphere/reels/reel_4.mp4',
            thumbnail_url='https://images.unsplash.com/photo-1555939594-58d7cb561ad1?w=800&q=80',
            is_active=True,
        )

        call_command('sync_phase30_master_data')

        self.blue.refresh_from_db()
        self.fomo.refresh_from_db()
        self.ts_mozang.refresh_from_db()
        post.refresh_from_db()
        self.item_ts_1.refresh_from_db()
        self.item_ts_2.refresh_from_db()
        self.item_jushh_doner.refresh_from_db()
        self.item_jushh_dessert.refresh_from_db()

        self.assertEqual(self.blue.city, 'Lahore')
        self.assertEqual(self.fomo.city, 'Lahore')
        self.assertEqual(self.ts_mozang.name, 'Johar Town')
        self.assertEqual(self.ts_mozang.phone, '0327-4945947')
        self.assertIn('/video/upload/so_0,f_jpg,q_auto,w_600/', post.thumbnail_url)
        self.assertTrue(post.thumbnail_url.endswith('.jpg'))
        self.assertIn('ts_1300_IMG_7587.JPG_iyvbn9', str(self.item_ts_1.image))
        self.assertIn('foodsphere/tandooristop/logo.png', str(self.item_ts_2.image))
        self.assertIn('chicken_turkish_doner.jpg', str(self.item_jushh_doner.image))
        self.assertIn('jushh_logo.jpg', str(self.item_jushh_dessert.image))

    def test_06_admin_branches_crud_and_rbac(self):
        self.client.force_authenticate(user=self.super_user)
        # GET returns flat array with restaurant_id & restaurant_name and supports filtering
        resp_list = self.client.get(f'/api/admin/branches/?restaurant_id={self.tandoori.id}')
        self.assertEqual(resp_list.status_code, status.HTTP_200_OK)
        self.assertIsInstance(resp_list.data, list)
        self.assertEqual(len(resp_list.data), 1)
        self.assertEqual(resp_list.data[0]['restaurant_id'], self.tandoori.id)
        self.assertEqual(resp_list.data[0]['restaurant_name'], self.tandoori.name)

        # Superuser POST creates branch cleanly (no 405 shadowing)
        resp_create = self.client.post(
            '/api/admin/branches/',
            {
                'restaurant': self.blue.id,
                'name': 'Gulberg Blue',
                'address': '65 Gulberg III',
                'phone': '03001112233',
                'is_active': True,
            },
            format='json',
        )
        self.assertEqual(resp_create.status_code, status.HTTP_201_CREATED)
        created_branch_id = resp_create.data['id']
        self.assertEqual(resp_create.data['restaurant_id'], self.blue.id)
        self.assertEqual(resp_create.data['restaurant_name'], self.blue.name)

        # Branch manager cannot create or delete, can only read/patch own branch without reassigning restaurant
        mgr = User.objects.create_user(username='mgr_ts_mozang', password='pw', is_staff=True)
        grp, _ = Group.objects.get_or_create(name='manager_tandooristoppk')
        mgr.groups.add(grp)
        ManagerProfile.objects.create(user=mgr, restaurant=self.tandoori, branch=self.ts_mozang)

        self.client.force_authenticate(user=mgr)
        self.assertEqual(
            self.client.post('/api/admin/branches/', {'restaurant': self.tandoori.id, 'name': 'X', 'address': 'Y', 'phone': '1'}, format='json').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.delete(f'/api/admin/branches/{self.ts_mozang.id}/').status_code,
            status.HTTP_403_FORBIDDEN,
        )
        mgr_list = self.client.get('/api/admin/branches/')
        self.assertEqual(mgr_list.status_code, status.HTTP_200_OK)
        self.assertEqual([b['id'] for b in mgr_list.data], [self.ts_mozang.id])

        mgr_patch = self.client.patch(
            f'/api/admin/branches/{self.ts_mozang.id}/',
            {'phone': '0327-0000000', 'restaurant': self.blue.id},
            format='json',
        )
        self.assertEqual(mgr_patch.status_code, status.HTTP_200_OK)
        self.ts_mozang.refresh_from_db()
        self.assertEqual(self.ts_mozang.phone, '0327-0000000')
        self.assertEqual(self.ts_mozang.restaurant_id, self.tandoori.id)

        # Superuser DELETE works
        self.client.force_authenticate(user=self.super_user)
        self.assertEqual(self.client.delete(f'/api/admin/branches/{created_branch_id}/').status_code, status.HTTP_204_NO_CONTENT)

    def test_07_admin_riders_unpaginated_and_brand_manager_create(self):
        # Create >20 riders across brands
        for i in range(23):
            BranchRider.objects.create(
                branch=self.ts_mozang if i % 2 == 0 else self.jushh_dha,
                name=f'Rider {i}',
                phone=f'0300100{i:04d}',
                status='AVAILABLE',
                is_active=True,
            )

        self.client.force_authenticate(user=self.super_user)
        resp = self.client.get('/api/admin/riders/')
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIsInstance(resp.data, list)
        self.assertEqual(len(resp.data), 23)
        self.assertIn('restaurant_id', resp.data[0])
        self.assertIn('restaurant_name', resp.data[0])

        # Brand-level manager (no ManagerProfile, only group) can create rider on own restaurant branch
        brand_mgr = User.objects.create_user(username='brand_mgr_jushh', password='pw', is_staff=True)
        grp, _ = Group.objects.get_or_create(name='manager_jushhpk')
        brand_mgr.groups.add(grp)

        self.client.force_authenticate(user=brand_mgr)
        ok_resp = self.client.post(
            '/api/admin/riders/',
            {'branch': self.jushh_dha.id, 'name': 'Jushh Rider', 'phone': '03119998877', 'vehicle_type': 'Bike'},
            format='json',
        )
        self.assertEqual(ok_resp.status_code, status.HTTP_201_CREATED)

        bad_resp = self.client.post(
            '/api/admin/riders/',
            {'branch': self.ts_mozang.id, 'name': 'Cross Brand', 'phone': '03119998866', 'vehicle_type': 'Bike'},
            format='json',
        )
        self.assertEqual(bad_resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_08_manager_list_dineatblue_parity_and_detail_crud(self):
        blue_branch = Branch.objects.create(restaurant=self.blue, name='Blue Gulberg', address='Gulberg', phone='03001231234')
        hidden_brand = Restaurant.objects.create(
            name='SeenBanao',
            slug='seenbanao',
            cuisine_type='BBQ',
            address='X',
            phone='0300',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=False,
        )

        blue_mgr, _ = User.objects.get_or_create(
            username='manager_dineatblue',
            defaults={'email': 'blue@getfoodpk.com', 'is_staff': True, 'is_active': True},
        )
        blue_mgr.email = 'blue@getfoodpk.com'
        blue_mgr.is_staff = True
        blue_mgr.is_active = True
        blue_mgr.save()
        grp_blue, _ = Group.objects.get_or_create(name='manager_dineatblue')
        blue_mgr.groups.add(grp_blue)
        ManagerProfile.objects.update_or_create(
            user=blue_mgr,
            defaults={
                'restaurant': self.blue,
                'branch': blue_branch,
                'notification_email': 'blue@getfoodpk.com',
            },
        )

        hidden_mgr, _ = User.objects.get_or_create(
            username='manager_seenbanao',
            defaults={'is_staff': True, 'is_active': True},
        )
        grp_hidden, _ = Group.objects.get_or_create(name='manager_seenbanao')
        hidden_mgr.groups.add(grp_hidden)

        self.client.force_authenticate(user=self.super_user)
        list_resp = self.client.get('/api/admin/managers/')
        self.assertEqual(list_resp.status_code, status.HTTP_200_OK)
        usernames = [m['username'] for m in list_resp.data]
        self.assertIn('manager_dineatblue', usernames)
        self.assertNotIn('manager_seenbanao', usernames)
        blue_row = next(m for m in list_resp.data if m['username'] == 'manager_dineatblue')
        self.assertTrue(blue_row['is_active'])
        self.assertEqual(blue_row['role'], 'branch_manager')

        # PATCH updates fields + clearing branch_id converts to brand_manager + deactivating revokes JWT refresh token
        refresh = RefreshToken.for_user(blue_mgr)
        patch_resp = self.client.patch(
            f'/api/admin/managers/{blue_mgr.id}/',
            {'email': 'blue.new@getfoodpk.com', 'branch_id': None, 'is_active': False},
            format='json',
        )
        self.assertEqual(patch_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(patch_resp.data['is_active'])
        self.assertEqual(patch_resp.data['role'], 'brand_manager')
        self.assertIsNone(patch_resp.data['branch_id'])
        self.assertFalse(ManagerProfile.objects.filter(user=blue_mgr).exists())

        self.client.force_authenticate(user=None)
        refresh_resp = self.client.post('/api/auth/refresh/', {'refresh': str(refresh)}, format='json')
        self.assertEqual(refresh_resp.status_code, status.HTTP_401_UNAUTHORIZED)

        # DELETE guards: superuser -> 403, linked financial record -> 409, clean manager -> 200
        self.client.force_authenticate(user=self.super_user)
        self.assertEqual(self.client.delete(f'/api/admin/managers/{self.super_user.id}/').status_code, status.HTTP_403_FORBIDDEN)

        CashSettlementLog.objects.create(branch=blue_branch, settled_by=blue_mgr, amount_settled=Decimal('500.00'))
        conflict_resp = self.client.delete(f'/api/admin/managers/{blue_mgr.id}/')
        self.assertEqual(conflict_resp.status_code, status.HTTP_409_CONFLICT)
        self.assertTrue(conflict_resp.data['can_disable'])

        clean_mgr = User.objects.create_user(username='clean_mgr', password='pw', is_staff=True)
        del_resp = self.client.delete(f'/api/admin/managers/{clean_mgr.id}/')
        self.assertEqual(del_resp.status_code, status.HTTP_200_OK)
        self.assertFalse(User.objects.filter(pk=clean_mgr.id).exists())

    @patch.dict(os.environ, {'FCM_SERVICE_ACCOUNT_JSON': ''}, clear=False)
    def test_09_fcm_recipient_count_and_notification_history_filtering(self):
        cust1 = User.objects.create_user(username='cust_one', email='c1@test.com', password='pw', is_guest=False, is_staff=False)
        cust2 = User.objects.create_user(username='cust_two', email='c2@test.com', password='pw', is_guest=False, is_staff=False)
        User.objects.create_user(username='guest_only', password='pw', is_guest=True, is_staff=False)
        Order.objects.create(user=cust1, restaurant=self.blue, subtotal=Decimal('500'), total=Decimal('500'), delivery_address='A')
        Order.objects.create(user=cust1, restaurant=self.blue, subtotal=Decimal('600'), total=Decimal('600'), delivery_address='A')
        Order.objects.create(user=cust2, restaurant=self.jushh, subtotal=Decimal('700'), total=Decimal('700'), delivery_address='B')

        AdminAuditLog.objects.create(
            user=self.super_user,
            action='create',
            model_name='Notification',
            object_id=888,
            object_repr='Order Push',
            changes={'title': 'Rider Assigned', 'body': 'On the way', 'target': 'order_888'},
        )

        self.client.force_authenticate(user=self.super_user)
        # Nonexistent restaurant -> 404
        self.assertEqual(
            self.client.post('/api/admin/notifications/send/', {'title': 'Hi', 'body': 'Test', 'target': 999999}, format='json').status_code,
            status.HTTP_404_NOT_FOUND,
        )

        # Brand broadcast -> exact distinct customer count (1 for Blue)
        brand_resp = self.client.post(
            '/api/admin/notifications/send/',
            {'title': 'Blue Catch', 'body': 'Fresh catch today!', 'target': self.blue.id},
            format='json',
        )
        self.assertEqual(brand_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(brand_resp.data['recipient_count'], 1)
        self.assertEqual(brand_resp.data['target_label'], 'Blue')
        self.assertFalse(brand_resp.data['fcm_configured'])
        self.assertNotIn('status', brand_resp.data)

        # All users broadcast -> non-guest, non-staff active count (2)
        all_resp = self.client.post(
            '/api/admin/notifications/send/',
            {'title': 'Global Deal', 'body': 'Save 15%', 'target': 'all'},
            format='json',
        )
        self.assertEqual(all_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(all_resp.data['recipient_count'], 2)
        self.assertEqual(all_resp.data['target_label'], 'All Platform Users')

        # History defaults to broadcasts_only=true
        hist_resp = self.client.get('/api/admin/notifications/history/')
        self.assertEqual(hist_resp.status_code, status.HTTP_200_OK)
        hist_titles = [r['title'] for r in hist_resp.data['results']]
        self.assertIn('Blue Catch', hist_titles)
        self.assertIn('Global Deal', hist_titles)
        self.assertNotIn('Rider Assigned', hist_titles)
        self.assertEqual(hist_resp.data['results'][0]['target_label'], 'All Platform Users')

        # ?broadcasts_only=false returns per-order logs too
        all_hist_resp = self.client.get('/api/admin/notifications/history/?broadcasts_only=false')
        self.assertIn('Rider Assigned', [r['title'] for r in all_hist_resp.data['results']])

    def test_10_order_timestamps_and_real_workspace_analytics(self):
        rider = BranchRider.objects.create(branch=self.ts_mozang, name='Ali Rider', phone='03005556677', status='AVAILABLE', is_active=True)
        order = Order.objects.create(
            restaurant=self.tandoori,
            branch=self.ts_mozang,
            order_type='DELIVERY',
            subtotal=Decimal('1500.00'),
            total=Decimal('1500.00'),
            delivery_address='House 1',
            status='preparing',
        )
        pickup_order = Order.objects.create(
            restaurant=self.tandoori,
            branch=self.ts_mozang,
            order_type='PICKUP',
            subtotal=Decimal('1000.00'),
            total=Decimal('1000.00'),
            delivery_address='Counter',
            status='delivered',
        )

        # Empty verified metrics before delivery & review
        self.client.force_authenticate(user=self.super_user)
        empty_analytics = self.client.get(f'/api/analytics/restaurant/{self.tandoori.id}/').data['summary']
        self.assertIsNone(empty_analytics['verified_rating'])
        self.assertEqual(empty_analytics['verified_reviews_count'], 0)
        self.assertIsNone(empty_analytics['avg_delivery_minutes'])
        self.assertEqual(empty_analytics['delivered_delivery_count'], 0)

        # Assign rider -> update_fields path must persist dispatched_at
        assign_resp = self.client.post(f'/api/orders/{order.id}/assign-rider/', {'rider_id': rider.id}, format='json')
        self.assertEqual(assign_resp.status_code, status.HTTP_200_OK)
        order.refresh_from_db()
        self.assertIsNotNone(order.dispatched_at)
        first_dispatched = order.dispatched_at

        # PATCH to delivered stamps delivered_at
        deliv_resp = self.client.patch(f'/api/orders/{order.id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(deliv_resp.status_code, status.HTTP_200_OK)
        order.refresh_from_db()
        self.assertIsNotNone(order.delivered_at)
        first_delivered = order.delivered_at

        # Subsequent save (cod_settled) must not overwrite timestamps
        Order.objects.filter(pk=order.pk).update(created_at=order.delivered_at - timedelta(minutes=24))
        order.refresh_from_db()
        order.cod_settled = True
        order.save()
        order.refresh_from_db()
        self.assertEqual(order.dispatched_at, first_dispatched)
        self.assertEqual(order.delivered_at, first_delivered)

        # Add verified review & confirm analytics reflects real metrics without altering Restaurant.rating logic
        reviewer = User.objects.create_user(username='reviewer_10', password='pw')
        RestaurantReview.objects.create(restaurant=self.tandoori, order=order, user=reviewer, rating=4, comment='Great!')
        analytics = self.client.get(f'/api/analytics/restaurant/{self.tandoori.id}/').data['summary']
        self.assertEqual(analytics['verified_rating'], 4.0)
        self.assertEqual(analytics['verified_reviews_count'], 1)
        self.assertEqual(analytics['delivered_delivery_count'], 1)
        self.assertAlmostEqual(analytics['avg_delivery_minutes'], 24.0, delta=0.5)

    def test_11_customer_crm_drilldown_and_loyalty_validation(self):
        cust = User.objects.create_user(username='crm_cust', email='crm@test.com', password='pw', loyalty_points=100)
        order = Order.objects.create(user=cust, restaurant=self.jushh, branch=self.jushh_dha, subtotal=Decimal('800'), total=Decimal('800'), delivery_address='DHA')
        OrderItem.objects.create(order=order, menu_item=self.item_jushh_doner, quantity=1, unit_price=Decimal('800'), total_price=Decimal('800'))
        LoyaltyTransaction.objects.create(user=cust, points=50, transaction_type='earned', description='Welcome')

        self.client.force_authenticate(user=self.super_user)
        detail = self.client.get(f'/api/admin/customers/{cust.id}/')
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(len(detail.data['orders']), 1)
        self.assertEqual(detail.data['orders'][0]['display_order_id'], order.display_order_id)
        self.assertEqual(detail.data['orders'][0]['items_count'], 1)
        self.assertEqual(len(detail.data['loyalty_history']), 1)

        # Reject bool, float, non-numeric, negative
        for bad_val in (True, False, 12.5, 'abc', -5):
            r = self.client.patch(f'/api/admin/customers/{cust.id}/loyalty/', {'loyalty_points': bad_val, 'reason': ''}, format='json')
            self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)

        ok = self.client.patch(f'/api/admin/customers/{cust.id}/loyalty/', {'loyalty_points': 250, 'reason': '   '}, format='json')
        self.assertEqual(ok.status_code, status.HTTP_200_OK)
        txn = LoyaltyTransaction.objects.filter(user=cust).latest('created_at')
        self.assertIn('Admin manual adjustment', txn.description)

    def test_12_global_orders_filters_and_coupon_limits_validation(self):
        o1 = Order.objects.create(restaurant=self.jushh, branch=self.jushh_dha, guest_name='Zara Khan', guest_phone='03001119999', order_type='PICKUP', status='received', subtotal=Decimal('800'), total=Decimal('800'), delivery_address='Counter')
        o2 = Order.objects.create(restaurant=self.tandoori, branch=self.ts_mozang, guest_name='Bilal', guest_phone='03002228888', order_type='DELIVERY', status='delivered', subtotal=Decimal('1500'), total=Decimal('1500'), delivery_address='Home')

        self.client.force_authenticate(user=self.super_user)
        r_active = self.client.get('/api/orders/?status=active')
        self.assertEqual(r_active.status_code, status.HTTP_200_OK)
        active_ids = [o['id'] for o in r_active.data['results']]
        self.assertIn(o1.id, active_ids)
        self.assertNotIn(o2.id, active_ids)

        r_pickup = self.client.get('/api/orders/?order_type=PICKUP&branch_id=DHA%20Phase%201')
        self.assertEqual(r_pickup.status_code, status.HTTP_200_OK)
        self.assertEqual([o['id'] for o in r_pickup.data['results']], [o1.id])

        r_search = self.client.get('/api/orders/?search=Zara')
        self.assertEqual([o['id'] for o in r_search.data['results']], [o1.id])

        # Coupon limit validation
        bad_coupon = self.client.post('/api/coupons/', {'code': 'BAD1', 'discount_type': 'flat', 'discount_value': 100, 'usage_limit': -1}, format='json')
        self.assertEqual(bad_coupon.status_code, status.HTTP_400_BAD_REQUEST)
        bad_user_limit = self.client.post('/api/coupons/', {'code': 'BAD2', 'discount_type': 'flat', 'discount_value': 100, 'per_user_limit': 0}, format='json')
        self.assertEqual(bad_user_limit.status_code, status.HTTP_400_BAD_REQUEST)
        ok_unlimited = self.client.post('/api/coupons/', {'code': 'UNLIM0', 'discount_type': 'flat', 'discount_value': 100, 'usage_limit': 0, 'per_user_limit': 1}, format='json')
        self.assertEqual(ok_unlimited.status_code, status.HTTP_201_CREATED)

    @override_settings(_CLOUDINARY_ACTIVE=True, CLOUDINARY_CLOUD_NAME='qodsfm34', CLOUDINARY_API_KEY='k')
    def test_13_reel_cloudinary_thumbnail_and_serializer_fallback(self):
        direct = handle_media_upload_or_url(
            direct_url='https://res.cloudinary.com/qodsfm34/video/upload/v1793799315/foodsphere/reels/reel_1.mp4',
            media_type='VIDEO',
        )
        self.assertIn('/video/upload/so_0,f_jpg,q_auto,w_600/', direct['thumbnail_url'])
        self.assertTrue(direct['thumbnail_url'].endswith('.jpg'))
        self.assertEqual(build_cloudinary_video_thumbnail('https://example.com/clip.mp4'), '')

        fake_video = SimpleUploadedFile('clip.mp4', b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 16, content_type='video/mp4')
        with patch('cloudinary.uploader.upload_large', return_value={
            'secure_url': 'https://res.cloudinary.com/qodsfm34/video/upload/v1793/foodsphere/dine_in_videos/clip.mp4',
            'public_id': 'foodsphere/dine_in_videos/clip',
        }):
            uploaded = handle_media_upload_or_url(media_file=fake_video, media_type='VIDEO')
        self.assertIn('/video/upload/so_0,f_jpg,q_auto,w_600/', uploaded['thumbnail_url'])
        self.assertTrue(uploaded['thumbnail_url'].endswith('.jpg'))

        # Serializer fallback: frame-0 -> linked_item -> restaurant logo
        self.tandoori.logo = 'https://res.cloudinary.com/qodsfm34/image/upload/v1/foodsphere/tandooristop/logo.png'
        self.tandoori.save(update_fields=['logo'])
        ext_post = RestaurantMediaPost.objects.create(
            restaurant=self.tandoori,
            title='External Video',
            media_type='VIDEO',
            media_url='https://cdn.example.com/video.mp4',
            thumbnail_url='',
            is_active=True,
        )
        ser = RestaurantMediaPostSerializer(ext_post).data
        self.assertIn('tandooristop/logo.png', ser['thumbnail_url'])

        # POST /api/dine-in-posts/ persists derived thumbnail_url in DB
        self.client.force_authenticate(user=self.super_user)
        post_resp = self.client.post(
            '/api/dine-in-posts/',
            {
                'restaurant': self.tandoori.id,
                'title': 'Cloud Reel',
                'media_type': 'VIDEO',
                'media_url': 'https://res.cloudinary.com/qodsfm34/video/upload/v1793799315/foodsphere/reels/reel_1.mp4',
            },
            format='json',
        )
        self.assertEqual(post_resp.status_code, status.HTTP_201_CREATED)
        created_post = RestaurantMediaPost.objects.get(pk=post_resp.data['id'])
        self.assertIn('/video/upload/so_0,f_jpg,q_auto,w_600/', created_post.thumbnail_url)
        self.assertTrue(created_post.thumbnail_url.endswith('.jpg'))

    def test_14_manager_create_and_patch_strict_validation(self):
        self.client.force_authenticate(user=self.super_user)
        brand_mgr = User.objects.create_user(
            username='brand_mgr_validate',
            email='bmv@getfoodpk.com',
            password='pw',
            is_staff=True,
            is_active=True,
        )
        grp, _ = Group.objects.get_or_create(name='manager_jushhpk')
        brand_mgr.groups.add(grp)

        # Non-dict JSON payloads must return 400
        self.assertEqual(
            self.client.patch(f'/api/admin/managers/{brand_mgr.id}/', ['bad'], format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.post('/api/admin/managers/create/', ['bad'], format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Non-numeric / bool / float / dict / list / Unicode / <=0 IDs must return 400 (never 500 or 200)
        bad_ids = ('abc', True, False, 1.5, 0, -1, {'id': 1}, [1], '²', '1_000', '+1')
        for bad_id in bad_ids:
            r_patch_rest = self.client.patch(
                f'/api/admin/managers/{brand_mgr.id}/',
                {'restaurant_id': bad_id},
                format='json',
            )
            self.assertEqual(r_patch_rest.status_code, status.HTTP_400_BAD_REQUEST, f"PATCH restaurant_id={bad_id!r}")

            r_patch_branch = self.client.patch(
                f'/api/admin/managers/{brand_mgr.id}/',
                {'branch_id': bad_id},
                format='json',
            )
            self.assertEqual(r_patch_branch.status_code, status.HTTP_400_BAD_REQUEST, f"PATCH branch_id={bad_id!r}")

            r_create = self.client.post(
                '/api/admin/managers/create/',
                {
                    'restaurant_id': bad_id,
                    'branch_id': self.jushh_dha.id,
                    'notification_email': 'newmgr@getfoodpk.com',
                },
                format='json',
            )
            self.assertEqual(r_create.status_code, status.HTTP_400_BAD_REQUEST, f"CREATE restaurant_id={bad_id!r}")

            r_create_b = self.client.post(
                '/api/admin/managers/create/',
                {
                    'restaurant_id': self.jushh.id,
                    'branch_id': bad_id,
                    'notification_email': 'newmgr@getfoodpk.com',
                },
                format='json',
            )
            self.assertEqual(r_create_b.status_code, status.HTTP_400_BAD_REQUEST, f"CREATE branch_id={bad_id!r}")

        # Invalid email format must return 400
        self.assertEqual(
            self.client.patch(f'/api/admin/managers/{brand_mgr.id}/', {'email': 'not-an-email'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.patch(f'/api/admin/managers/{brand_mgr.id}/', {'notification_email': 'not-an-email'}, format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.post(
                '/api/admin/managers/create/',
                {'restaurant_id': self.jushh.id, 'branch_id': self.jushh_dha.id, 'notification_email': 'bad-email'},
                format='json',
            ).status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        # Brand manager notification_email syncs user.email instead of silent no-op
        notif_sync = self.client.patch(
            f'/api/admin/managers/{brand_mgr.id}/',
            {'notification_email': 'alerts@getfoodpk.com'},
            format='json',
        )
        self.assertEqual(notif_sync.status_code, status.HTTP_200_OK)
        self.assertEqual(notif_sync.data['notification_email'], 'alerts@getfoodpk.com')
        self.assertEqual(notif_sync.data['email'], 'alerts@getfoodpk.com')
        brand_mgr.refresh_from_db()
        self.assertEqual(brand_mgr.email, 'alerts@getfoodpk.com')

        # Conflicting email + notification_email on brand manager without branch returns 400
        conflict_email = self.client.patch(
            f'/api/admin/managers/{brand_mgr.id}/',
            {'email': 'a@getfoodpk.com', 'notification_email': 'b@getfoodpk.com'},
            format='json',
        )
        self.assertEqual(conflict_email.status_code, status.HTTP_400_BAD_REQUEST)

    def test_15_loyalty_strict_ascii_integer_validation(self):
        cust = User.objects.create_user(username='loyalty_strict', email='ls@test.com', password='pw', loyalty_points=10)
        self.client.force_authenticate(user=self.super_user)

        for bad_val in ('1_000', '+500', '١٠٠', '²', '-1', True, False, 12.5, 'abc', ''):
            resp = self.client.patch(
                f'/api/admin/customers/{cust.id}/loyalty/',
                {'loyalty_points': bad_val, 'reason': 'test'},
                format='json',
            )
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, f"Expected 400 for {bad_val!r}")

        self.assertEqual(
            self.client.patch(f'/api/admin/customers/{cust.id}/loyalty/', ['bad'], format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )

        ok_resp = self.client.patch(
            f'/api/admin/customers/{cust.id}/loyalty/',
            {'loyalty_points': '250', 'reason': 'ok'},
            format='json',
        )
        self.assertEqual(ok_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(ok_resp.data['new_points'], 250)

    def test_16_riders_branch_name_filter_and_unicode_digit_safety(self):
        BranchRider.objects.create(branch=self.ts_mozang, name='Mozang Rider', phone='03001234501', status='AVAILABLE', is_active=True)
        BranchRider.objects.create(branch=self.jushh_dha, name='DHA Rider', phone='03001234502', status='AVAILABLE', is_active=True)

        self.client.force_authenticate(user=self.super_user)
        by_name = self.client.get('/api/admin/riders/?branch_id=Mozang%20Chungi')
        self.assertEqual(by_name.status_code, status.HTTP_200_OK)
        self.assertEqual([r['name'] for r in by_name.data], ['Mozang Rider'])

        # Unicode superscript digit '²' (%C2%B2) must not trigger ValueError HTTP 500
        self.assertEqual(self.client.get('/api/orders/?search=%23%C2%B2').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/admin/branches/?restaurant_id=%C2%B2').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/admin/riders/?branch_id=%C2%B2').status_code, status.HTTP_200_OK)
        self.assertEqual(self.client.get('/api/admin/riders/?restaurant_id=%C2%B2').status_code, status.HTTP_200_OK)

    @patch.dict(os.environ, {'FCM_SERVICE_ACCOUNT_JSON': ''}, clear=False)
    def test_17_notification_validation_and_history_null_target(self):
        self.client.force_authenticate(user=self.super_user)

        self.assertEqual(
            self.client.post('/api/admin/notifications/send/', ['bad'], format='json').status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        bad_payloads = [
            {'title': None, 'body': 'Valid body', 'target': 'all'},
            {'title': 'Valid title', 'body': None, 'target': 'all'},
            {'title': 123, 'body': 'Valid body', 'target': 'all'},
            {'title': 'Valid title', 'body': ['list'], 'target': 'all'},
            {'title': 'Valid title', 'body': 'Valid body', 'target': True},
            {'title': 'Valid title', 'body': 'Valid body', 'target': False},
            {'title': 'Valid title', 'body': 'Valid body', 'target': '1.5'},
            {'title': 'Valid title', 'body': 'Valid body', 'target': 0},
            {'title': 'Valid title', 'body': 'Valid body', 'target': -1},
            {'title': 'Valid title', 'body': 'Valid body', 'target': '²'},
        ]
        for payload in bad_payloads:
            resp = self.client.post('/api/admin/notifications/send/', payload, format='json')
            self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST, f"Expected 400 for {payload!r}")

        AdminAuditLog.objects.create(
            user=self.super_user,
            action='create',
            model_name='Notification',
            object_id='0',
            object_repr='Legacy Broadcast',
            changes={'title': 'Legacy NoTarget Broadcast', 'body': 'Still visible'},
        )
        AdminAuditLog.objects.create(
            user=self.super_user,
            action='create',
            model_name='Notification',
            object_id='0',
            object_repr='Order Alert',
            changes={'title': 'Order Alert Hidden', 'body': 'Skip me', 'target': 'order_777'},
        )

        hist = self.client.get('/api/admin/notifications/history/')
        self.assertEqual(hist.status_code, status.HTTP_200_OK)
        titles = [row['title'] for row in hist.data['results']]
        self.assertIn('Legacy NoTarget Broadcast', titles)
        self.assertNotIn('Order Alert Hidden', titles)

    def test_18_seed_restaurants_force_clean_db(self):
        call_command('seed_restaurants', '--force')
        blue = Restaurant.objects.get(slug='dineatblue')
        self.assertEqual(blue.name, 'Blue')
        self.assertTrue(blue.is_active)
        jushh = Restaurant.objects.get(slug='jushhpk')
        self.assertEqual(jushh.name, 'Jushh PK')
        self.assertEqual(Restaurant.objects.count(), 7)

    def test_19_query_count_bounds_analytics_and_dine_in_posts(self):
        self.client.force_authenticate(user=self.super_user)

        # RestaurantAnalyticsView query count must stay O(1) across 1 branch vs 5 branches
        with CaptureQueriesContext(connection) as ctx_one:
            r1 = self.client.get(f'/api/analytics/restaurant/{self.tandoori.id}/')
        self.assertEqual(r1.status_code, status.HTTP_200_OK)

        for idx in range(4):
            b = Branch.objects.create(
                restaurant=self.tandoori,
                name=f'Branch Extra {idx}',
                address='Lahore',
                phone=f'0300000111{idx}',
                is_active=True,
            )
            BranchRider.objects.create(branch=b, name=f'R {idx}', phone=f'0300999000{idx}', is_active=True)
            o = Order.objects.create(
                restaurant=self.tandoori,
                branch=b,
                order_type='DELIVERY',
                status='delivered',
                subtotal=Decimal('500.00'),
                total=Decimal('500.00'),
                delivery_address='Addr',
            )
            Order.objects.filter(pk=o.pk).update(delivered_at=timezone.now())

        with CaptureQueriesContext(connection) as ctx_five:
            r5 = self.client.get(f'/api/analytics/restaurant/{self.tandoori.id}/')
        self.assertEqual(r5.status_code, status.HTTP_200_OK)
        self.assertEqual(len(r5.data['branches']), 5)
        self.assertEqual(len(ctx_one), len(ctx_five))
        self.assertLessEqual(len(ctx_five), 10)

        # RestaurantMediaPostViewSet list query count must stay O(1) for 1 post vs 10 posts
        RestaurantMediaPost.objects.create(
            restaurant=self.tandoori,
            title='Reel 0',
            media_type='VIDEO',
            media_url='https://cdn.example.com/0.mp4',
            is_active=True,
        )
        with CaptureQueriesContext(connection) as ctx_p1:
            p1 = self.client.get('/api/dine-in-posts/')
        self.assertEqual(p1.status_code, status.HTTP_200_OK)

        for i in range(1, 10):
            rest = self.tandoori if i % 2 == 0 else self.jushh
            RestaurantMediaPost.objects.create(
                restaurant=rest,
                title=f'Reel {i}',
                media_type='VIDEO',
                media_url=f'https://cdn.example.com/{i}.mp4',
                is_active=True,
            )

        with CaptureQueriesContext(connection) as ctx_p10:
            p10 = self.client.get('/api/dine-in-posts/')
        self.assertEqual(p10.status_code, status.HTTP_200_OK)
        self.assertEqual(len(p10.data), 10)
        self.assertEqual(len(ctx_p1), len(ctx_p10))
        self.assertLessEqual(len(ctx_p10), 3)
