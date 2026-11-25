from datetime import time, timedelta
from decimal import Decimal
from django.core.management import call_command
from django.contrib.auth import get_user_model
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from orders.models import Order, OrderItem
from promotions.models import FlashDeal
from restaurants.models import Restaurant, Branch, MenuCategory, MenuItem, RestaurantReview

User = get_user_model()


@override_settings(
    REST_FRAMEWORK={
        'DEFAULT_AUTHENTICATION_CLASSES': (
            'rest_framework_simplejwt.authentication.JWTAuthentication',
        ),
        'DEFAULT_PERMISSION_CLASSES': (
            'rest_framework.permissions.AllowAny',
        ),
        'DEFAULT_THROTTLE_RATES': {
            'anon': '1000/min',
            'user': '1000/min',
            'login': '1000/min',
            'order_create': '1000/min',
            'order_tracking': '1000/min',
            'register': '1000/min',
            'password_reset': '1000/min',
            'coupon_validate': '1000/min',
        },
    }
)
class Phase33OrderLifecycleTests(APITestCase):
    def setUp(self):
        self.customer = User.objects.create_user(
            username='phase33_cust',
            email='phase33@example.com',
            password='Password@123',
            phone='03001234567',
            loyalty_points=50,
            is_active=True,
        )
        self.admin_user = User.objects.create_superuser(
            username='phase33_super',
            email='super33@example.com',
            password='Password@123',
        )

        self.jushh = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            cuisine_type='Turkish Doner & Shawarma',
            address='DHA Phase 1',
            city='Lahore',
            phone='03257217221',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            delivery_fee=Decimal('50.00'),
            is_active=True,
            logo='https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/jushh_logo.jpg',
        )
        self.fomo = Restaurant.objects.create(
            name='Fomo',
            slug='getafomo',
            cuisine_type='Trendy Cafe Items',
            address='65, Block D1, Gulberg III, Lahore',
            city='Lahore',
            phone='03212784841',
            opens_at=time(0, 0),
            closes_at=time(23, 59),
            is_active=True,
        )

        self.branch_dha = Branch.objects.create(
            restaurant=self.jushh,
            name='DHA Phase 1',
            address='Sector H, DHA Phase 1, Lahore',
            phone='03257217221',
            is_active=True,
        )
        self.branch_jt = Branch.objects.create(
            restaurant=self.jushh,
            name='Johar Town',
            address='Block R2, Phase 2 Johar Town, Lahore',
            phone='03269946142',
            is_active=True,
        )

        self.cat_savory = MenuCategory.objects.create(restaurant=self.jushh, name='TURKISH SPECIALS', order=1)
        self.cat_dessert = MenuCategory.objects.create(restaurant=self.jushh, name='DESSERTS', order=2)
        self.cat_beverages = MenuCategory.objects.create(restaurant=self.jushh, name='BEVERAGES', order=3)

        self.savory_item = MenuItem.objects.create(
            category=self.cat_savory,
            name='Chicken Grilled Sandwich',
            price=Decimal('750.00'),
            is_available=True,
            options=[
                {'name': 'Extra Garlic Toum Sauce', 'price_modifier': 60.0},
                {'name': 'Cheddar Cheese Slice', 'price_modifier': 90.0},
            ],
        )
        self.dessert_item = MenuItem.objects.create(
            category=self.cat_dessert,
            name='Lotus Can Dessert',
            price=Decimal('450.00'),
            is_available=True,
        )
        self.drink_item = MenuItem.objects.create(
            category=self.cat_beverages,
            name='Blueberry Mojito',
            price=Decimal('250.00'),
            is_available=True,
        )

        self.cat_fomo_coffee = MenuCategory.objects.create(restaurant=self.fomo, name='ARTISANAL COFFEE', order=1)
        self.fomo_coffee = MenuItem.objects.create(
            category=self.cat_fomo_coffee,
            name='Espresso Double',
            price=Decimal('520.00'),
            is_available=True,
        )

    def test_01_pickup_order_overrides_home_address_and_exposes_branch_info(self):
        self.client.force_authenticate(user=self.customer)
        payload = {
            'restaurant': self.jushh.id,
            'branch': self.branch_jt.id,
            'order_type': 'PICKUP',
            'delivery_address': 'Customer Private Home St 9, Wafaqi Colony, Lahore',
            'guest_phone': '03001234567',
            'payment_method': 'cod',
            'items': [
                {
                    'menu_item': self.savory_item.id,
                    'quantity': 1,
                    'selected_options': [],
                }
            ],
        }
        create_res = self.client.post('/api/orders/', payload, format='json')
        self.assertEqual(create_res.status_code, status.HTTP_201_CREATED, create_res.data)
        order_data = create_res.data['data']
        self.assertEqual(order_data['branch_name'], 'Johar Town')
        self.assertEqual(order_data['branch_address'], 'Block R2, Phase 2 Johar Town, Lahore')
        self.assertEqual(order_data['branch_phone'], '03269946142')
        self.assertNotIn('Wafaqi Colony', order_data['delivery_address'])
        self.assertIn('Johar Town', order_data['delivery_address'])

        # Unauthenticated public lookup on track endpoint still preserves public branch outlet info
        self.client.force_authenticate(user=None)
        track_res = self.client.get(f"/api/orders/{order_data['display_order_id']}/track/")
        self.assertEqual(track_res.status_code, status.HTTP_200_OK)
        tracked = track_res.data['data']
        self.assertEqual(tracked['branch_name'], 'Johar Town')
        self.assertEqual(tracked['branch_address'], 'Block R2, Phase 2 Johar Town, Lahore')
        self.assertNotEqual(tracked['delivery_address'], '[Protected]')

    def test_02_review_persistence_and_duplicate_guard(self):
        order = Order.objects.create(
            user=self.customer,
            restaurant=self.jushh,
            branch=self.branch_jt,
            order_type='DELIVERY',
            status='delivered',
            delivery_address='Customer Home',
            subtotal=Decimal('750.00'),
            delivery_fee=Decimal('50.00'),
            discount=Decimal('0.00'),
            total=Decimal('800.00'),
        )
        OrderItem.objects.create(
            order=order,
            menu_item=self.savory_item,
            quantity=1,
            unit_price=Decimal('750.00'),
            total_price=Decimal('750.00'),
        )

        self.client.force_authenticate(user=self.customer)
        list_before = self.client.get('/api/orders/my-orders/')
        self.assertEqual(list_before.status_code, 200)
        self.assertFalse(list_before.data['results'][0]['has_reviewed'])
        self.assertIsNone(list_before.data['results'][0]['review_rating'])

        review_res = self.client.post(
            f'/api/restaurants/{self.jushh.id}/reviews/',
            {'order': order.id, 'rating': 5, 'comment': 'Fresh and hot!'},
            format='json',
        )
        self.assertEqual(review_res.status_code, status.HTTP_201_CREATED, review_res.data)

        list_after = self.client.get('/api/orders/my-orders/')
        self.assertEqual(list_after.status_code, 200)
        self.assertTrue(list_after.data['results'][0]['has_reviewed'])
        self.assertEqual(list_after.data['results'][0]['review_rating'], 5)

        track_after = self.client.get(f'/api/orders/{order.id}/track/')
        self.assertEqual(track_after.status_code, 200)
        self.assertTrue(track_after.data['data']['has_reviewed'])
        self.assertEqual(track_after.data['data']['review_rating'], 5)
        self.assertEqual(track_after.data['data']['review_comment'], 'Fresh and hot!')

        dup_res = self.client.post(
            f'/api/restaurants/{self.jushh.id}/reviews/',
            {'order': order.id, 'rating': 4, 'comment': 'Duplicate'},
            format='json',
        )
        self.assertEqual(dup_res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_03_order_summary_math_breakdown_and_tier1_invariants(self):
        deal = FlashDeal.objects.create(
            title='30% Off Jushh',
            deal_type='percentage',
            discount_value=Decimal('30.00'),
            item_scope_type='SPECIFIC_ITEMS',
            restaurant=self.jushh,
            timing_type='ONE_TIME',
            start_time=timezone.now() - timedelta(minutes=10),
            end_time=timezone.now() + timedelta(hours=2),
            is_active=True,
        )
        deal.menu_items.add(self.savory_item)

        self.client.force_authenticate(user=self.customer)
        payload = {
            'restaurant': self.jushh.id,
            'branch': self.branch_jt.id,
            'order_type': 'DELIVERY',
            'delivery_address': 'Block R2 Johar Town',
            'guest_phone': '03001234567',
            'payment_method': 'cod',
            'use_loyalty_points': True,
            'points_to_redeem': 50,
            'items': [
                {
                    'menu_item': self.savory_item.id,
                    'quantity': 1,
                    'selected_options': [{'name': 'Cheddar Cheese Slice', 'price_modifier': 90.0}],
                }
            ],
        }
        res = self.client.post('/api/orders/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        d = res.data['data']

        # Savory item Rs. 750 - 30% (225) = 525 + 90 cheese = 615.00
        # Gross DB subtotal = 750 + 90 = 840.00; DB discount = 225 + 50 = 275.00
        self.assertEqual(Decimal(d['subtotal']), Decimal('840.00'))
        self.assertEqual(Decimal(d['discount']), Decimal('275.00'))
        self.assertEqual(Decimal(d['items_subtotal']), Decimal('615.00'))
        self.assertEqual(Decimal(d['flash_discount']), Decimal('225.00'))
        self.assertEqual(Decimal(d['loyalty_discount']), Decimal('50.00'))
        self.assertEqual(Decimal(d['coupon_discount']), Decimal('0.00'))
        self.assertEqual(Decimal(d['delivery_fee']), Decimal('50.00'))
        self.assertEqual(Decimal(d['total']), Decimal('615.00'))

        # Verify math reconciles identically on GET track endpoint
        track = self.client.get(f"/api/orders/{d['id']}/track/").data['data']
        reconciled = (
            Decimal(track['items_subtotal'])
            + Decimal(track['delivery_fee'])
            - Decimal(track['coupon_discount'])
            - Decimal(track['loyalty_discount'])
        )
        self.assertEqual(reconciled, Decimal(track['total']))

    def test_04_order_detail_includes_top_level_restaurant_logo_and_name(self):
        self.client.force_authenticate(user=self.customer)
        res = self.client.post(
            '/api/orders/',
            {
                'restaurant': self.jushh.id,
                'branch': self.branch_dha.id,
                'order_type': 'DELIVERY',
                'delivery_address': 'DHA Sector H',
                'guest_phone': '03001234567',
                'payment_method': 'cod',
                'items': [{'menu_item': self.savory_item.id, 'quantity': 1}],
            },
            format='json',
        )
        self.assertEqual(res.status_code, 201)
        order_id = res.data['data']['id']

        track = self.client.get(f'/api/orders/{order_id}/track/').data['data']
        self.assertEqual(track['restaurant_name'], 'Jushh PK')
        self.assertIn('jushh_logo.jpg', track['restaurant_logo'])

    def test_05_rider_phone_validation_rejects_9_digit_accepts_pakistani_11_digit(self):
        self.client.force_authenticate(user=self.admin_user)
        bad_res = self.client.post(
            '/api/admin/riders/',
            {'branch': self.branch_jt.id, 'name': 'Tariq', 'phone': '030048454', 'vehicle_type': 'BIKE'},
            format='json',
        )
        self.assertEqual(bad_res.status_code, status.HTTP_400_BAD_REQUEST)

        good_res_1 = self.client.post(
            '/api/admin/riders/',
            {'branch': self.branch_jt.id, 'name': 'Tariq', 'phone': '03004845400', 'vehicle_type': 'BIKE'},
            format='json',
        )
        self.assertEqual(good_res_1.status_code, status.HTTP_201_CREATED, good_res_1.data)

        good_res_2 = self.client.post(
            '/api/admin/riders/',
            {'branch': self.branch_jt.id, 'name': 'Bilal', 'phone': '+923001234567', 'vehicle_type': 'BIKE'},
            format='json',
        )
        self.assertEqual(good_res_2.status_code, status.HTTP_201_CREATED, good_res_2.data)

    def test_06_seed_menu_options_and_fomo_rename(self):
        call_command('sync_phase30_master_data')
        call_command('seed_menu_options')

        self.fomo.refresh_from_db()
        self.assertEqual(self.fomo.name, 'Fomo')

        self.savory_item.refresh_from_db()
        self.dessert_item.refresh_from_db()
        self.drink_item.refresh_from_db()
        self.fomo_coffee.refresh_from_db()

        savory_names = [o['name'] for o in self.savory_item.options]
        self.assertIn('Extra Garlic Toum Sauce', savory_names)
        self.assertNotIn('Extra Whipped Cream', savory_names)
        self.assertNotIn('Crispy Turkey Bacon Strips', savory_names)

        dessert_names = [o['name'] for o in self.dessert_item.options]
        self.assertIn('Extra Whipped Cream', dessert_names)

        self.assertEqual(self.drink_item.options, [])
        self.assertTrue(len(self.fomo_coffee.options) > 0)
