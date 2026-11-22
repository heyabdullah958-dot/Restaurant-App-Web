from datetime import time, timedelta
from decimal import Decimal
import os
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from config.models import AdminAuditLog
from orders.models import Order
from promotions.deal_engine import resolve_active_deal_for_item
from promotions.models import Coupon, FlashDeal
from restaurants.models import (
    Branch,
    MenuCategory,
    MenuItem,
    Restaurant,
    RestaurantMediaPost,
)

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
