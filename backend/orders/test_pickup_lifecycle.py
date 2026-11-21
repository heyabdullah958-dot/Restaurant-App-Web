from decimal import Decimal
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from config.models import AdminAuditLog
from orders.models import Order, OrderItem
from restaurants.models import Restaurant, Branch, BranchRider, MenuCategory, MenuItem
from users.models import ManagerProfile

User = get_user_model()


class PickupOrderLifecycleTestCase(APITestCase):
    """
    Phase 29 Test Suite:
    Verifies 2-step Pickup order lifecycle (Preparing -> Ready for Pickup -> Picked Up),
    pickup-aware status labels & notifications, Stage-3 cancellation rules, and Delivery regressions.
    """

    def setUp(self):
        self.restaurant = Restaurant.objects.create(
            name='Jushh PK',
            slug='jushhpk',
            cuisine_type='Burgers',
            address='DHA Phase 1, Lahore',
            city='Lahore',
            phone='03257217221',
            opens_at='00:00:00',
            closes_at='23:59:59',
            min_order_amount=Decimal('100.00'),
            delivery_fee=Decimal('150.00'),
            is_active=True,
        )
        self.branch = Branch.objects.create(
            restaurant=self.restaurant,
            name='DHA Phase 1',
            address='Sector H, DHA Phase 1, Lahore',
            phone='03257217221',
            latitude=Decimal('31.470000'),
            longitude=Decimal('74.410000'),
            delivery_radius_km=Decimal('10.00'),
            is_active=True,
        )
        self.category = MenuCategory.objects.create(
            restaurant=self.restaurant,
            name='Shawaya & Combos',
            is_active=True,
        )
        self.menu_item = MenuItem.objects.create(
            category=self.category,
            name='Half Dubai Shawaya',
            price=Decimal('1400.00'),
            is_available=True,
        )
        self.rider = BranchRider.objects.create(
            branch=self.branch,
            name='Bilal Rider',
            phone='03001112233',
            status='AVAILABLE',
            is_active=True,
        )

        # Registered customer
        self.customer = User.objects.create_user(
            username='hello123',
            email='hello123@example.com',
            phone='03001234567',
            password='Password123!',
            is_guest=False,
        )

        # Branch manager (non-superuser) scoped to self.branch
        self.branch_manager = User.objects.create_user(
            username='manager_jushh_dha1',
            email='dha1@jushh.pk',
            password='Password123!',
            is_staff=True,
            is_superuser=False,
        )
        ManagerProfile.objects.create(
            user=self.branch_manager,
            restaurant=self.restaurant,
            branch=self.branch,
        )

    def _create_order(self, order_type='PICKUP', initial_status='received', address='Counter Pickup - DHA Phase 1'):
        order = Order.objects.create(
            user=self.customer,
            restaurant=self.restaurant,
            branch=self.branch,
            guest_name='hello123',
            guest_phone='123456789',
            order_type=order_type,
            status=initial_status,
            payment_method='cod',
            delivery_address=address,
            subtotal=Decimal('1400.00'),
            delivery_fee=Decimal('0.00') if order_type != 'DELIVERY' else Decimal('150.00'),
            discount=Decimal('0.00'),
            total=Decimal('1400.00') if order_type != 'DELIVERY' else Decimal('1550.00'),
        )
        OrderItem.objects.create(
            order=order,
            menu_item=self.menu_item,
            quantity=1,
            unit_price=Decimal('1400.00'),
            total_price=Decimal('1400.00'),
        )
        return order

    def test_pickup_two_step_lifecycle_and_notifications(self):
        """
        PICKUP order advances:
        received -> preparing -> out_for_delivery ('Ready for Pickup') -> delivered ('Picked Up')
        and writes pickup-specific notification messages into AdminAuditLog.
        """
        order = self._create_order(order_type='PICKUP', initial_status='received')
        disp_id = order.display_order_id

        self.client.force_authenticate(user=self.branch_manager)

        # Step 1 -> 2: received -> preparing
        res_prep = self.client.patch(f'/api/orders/{order.id}/', {'status': 'preparing'}, format='json')
        self.assertEqual(res_prep.status_code, status.HTTP_200_OK)
        self.assertEqual(res_prep.data['status'], 'preparing')
        self.assertEqual(res_prep.data['status_label'], 'Preparing')

        # Step 2 -> 3: preparing -> out_for_delivery (Ready for Pickup)
        res_ready = self.client.patch(f'/api/orders/{order.id}/', {'status': 'out_for_delivery'}, format='json')
        self.assertEqual(res_ready.status_code, status.HTTP_200_OK)
        self.assertEqual(res_ready.data['status'], 'out_for_delivery')
        self.assertEqual(res_ready.data['status_label'], 'Ready for Pickup')

        # Tracking API reflects Ready for Pickup for customer
        self.client.force_authenticate(user=self.customer)
        res_track_3 = self.client.get(f'/api/orders/{order.id}/track/')
        self.assertEqual(res_track_3.status_code, status.HTTP_200_OK)
        self.assertEqual(res_track_3.data['data']['status'], 'out_for_delivery')
        self.assertEqual(res_track_3.data['data']['status_label'], 'Ready for Pickup')

        # Verify Stage 3 Push Audit Log uses pickup wording
        ready_notif = AdminAuditLog.objects.filter(
            model_name='Notification',
            object_id=order.id,
            changes__payload__type='READY_FOR_PICKUP',
        ).first()
        self.assertIsNotNone(ready_notif)
        self.assertIn('Ready for Pickup', ready_notif.changes['title'])
        self.assertIn(f'Order {disp_id} from Jushh PK is packed and waiting at the counter.', ready_notif.changes['body'])

        # Step 3 -> 4: out_for_delivery -> delivered (Picked Up)
        self.client.force_authenticate(user=self.branch_manager)
        res_picked = self.client.patch(f'/api/orders/{order.id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(res_picked.status_code, status.HTTP_200_OK)
        self.assertEqual(res_picked.data['status'], 'delivered')
        self.assertEqual(res_picked.data['status_label'], 'Picked Up')

        # Customer my-orders reflects Picked Up status_label
        self.client.force_authenticate(user=self.customer)
        res_my = self.client.get('/api/orders/my-orders/')
        self.assertEqual(res_my.status_code, status.HTTP_200_OK)
        results = res_my.data.get('results', res_my.data) if isinstance(res_my.data, dict) else res_my.data
        matching = next((o for o in results if o['id'] == order.id), None)
        self.assertIsNotNone(matching)
        self.assertEqual(matching['status_label'], 'Picked Up')

        # Verify Stage 4 Push Audit Log uses Picked Up wording
        picked_notif = AdminAuditLog.objects.filter(
            model_name='Notification',
            object_id=order.id,
            changes__payload__type='ORDER_PICKED_UP',
        ).first()
        self.assertIsNotNone(picked_notif)
        self.assertIn('Picked Up', picked_notif.changes['title'])
        self.assertIn(f'Order {disp_id} from Jushh PK has been collected.', picked_notif.changes['body'])

    def test_takeaway_two_step_lifecycle(self):
        """TAKEAWAY orders follow the same 2-step pickup lifecycle and labels."""
        order = self._create_order(order_type='TAKEAWAY', initial_status='preparing')
        self.client.force_authenticate(user=self.branch_manager)

        res_ready = self.client.patch(f'/api/orders/{order.id}/', {'status': 'out_for_delivery'}, format='json')
        self.assertEqual(res_ready.status_code, status.HTTP_200_OK)
        self.assertEqual(res_ready.data['status_label'], 'Ready for Pickup')

        res_done = self.client.patch(f'/api/orders/{order.id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(res_done.status_code, status.HTTP_200_OK)
        self.assertEqual(res_done.data['status_label'], 'Picked Up')

    def test_pickup_cancellation_allowed_in_ready_for_pickup_with_reason(self):
        """
        PICKUP orders waiting in Stage 3 ('out_for_delivery' / Ready for Pickup) CAN be
        cancelled if a reason is provided (e.g. customer no-show), and reject blank reason.
        """
        order = self._create_order(order_type='PICKUP', initial_status='out_for_delivery')
        self.client.force_authenticate(user=self.branch_manager)

        # Missing reason -> 400
        res_no_reason = self.client.patch(f'/api/orders/{order.id}/', {'status': 'cancelled'}, format='json')
        self.assertEqual(res_no_reason.status_code, status.HTTP_400_BAD_REQUEST)

        # Valid reason -> 200 Cancelled
        res_cancel = self.client.patch(
            f'/api/orders/{order.id}/',
            {'status': 'cancelled', 'cancellation_reason': 'Customer did not show up within counter hold window'},
            format='json',
        )
        self.assertEqual(res_cancel.status_code, status.HTTP_200_OK)
        order.refresh_from_db()
        self.assertEqual(order.status, 'cancelled')
        self.assertIn('did not show up', order.cancellation_reason)

    def test_delivery_cancellation_still_blocked_in_out_for_delivery(self):
        """DELIVERY orders already in 'out_for_delivery' remain blocked against cancellation."""
        order = self._create_order(order_type='DELIVERY', initial_status='out_for_delivery', address='House 12 DHA Phase 1')
        self.client.force_authenticate(user=self.branch_manager)

        res_cancel = self.client.patch(
            f'/api/orders/{order.id}/',
            {'status': 'cancelled', 'cancellation_reason': 'Attempt cancel on active rider delivery'},
            format='json',
        )
        self.assertEqual(res_cancel.status_code, status.HTTP_400_BAD_REQUEST)
        order.refresh_from_db()
        self.assertEqual(order.status, 'out_for_delivery')

    def test_delivery_rider_dispatch_and_notifications_unchanged(self):
        """Standard DELIVERY rider dispatch, notifications, and rider release remain regression-free."""
        order = self._create_order(order_type='DELIVERY', initial_status='preparing', address='House 99 DHA Phase 1')
        self.client.force_authenticate(user=self.branch_manager)

        # Dispatch rider -> transitions to out_for_delivery + marks rider ON_DELIVERY
        res_assign = self.client.post(
            f'/api/orders/{order.id}/assign-rider/',
            {'rider_id': self.rider.id},
            format='json',
        )
        self.assertEqual(res_assign.status_code, status.HTTP_200_OK)
        order.refresh_from_db()
        self.rider.refresh_from_db()
        self.assertEqual(order.status, 'out_for_delivery')
        self.assertEqual(order.get_contextual_status_display(), 'Out for Delivery')
        self.assertEqual(self.rider.status, 'ON_DELIVERY')

        out_notif = AdminAuditLog.objects.filter(
            model_name='Notification',
            object_id=order.id,
            changes__payload__type='OUT_FOR_DELIVERY',
        ).first()
        self.assertIsNotNone(out_notif)
        self.assertIn('On Its Way', out_notif.changes['title'])

        # Complete delivery -> status delivered + releases rider AVAILABLE
        res_deliv = self.client.patch(f'/api/orders/{order.id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(res_deliv.status_code, status.HTTP_200_OK)
        self.assertEqual(res_deliv.data['status_label'], 'Delivered')
        self.rider.refresh_from_db()
        self.assertEqual(self.rider.status, 'AVAILABLE')

        deliv_notif = AdminAuditLog.objects.filter(
            model_name='Notification',
            object_id=order.id,
            changes__payload__type='ORDER_DELIVERED',
        ).first()
        self.assertIsNotNone(deliv_notif)
        self.assertIn('was just delivered', deliv_notif.changes['body'])

    def test_dine_in_single_step_and_notification_copy(self):
        """DINE_IN order single-step completion ('Served') and dine-in notification copy."""
        order = self._create_order(order_type='DINE_IN', initial_status='preparing', address='Table #5')
        self.client.force_authenticate(user=self.branch_manager)

        res_served = self.client.patch(f'/api/orders/{order.id}/', {'status': 'delivered'}, format='json')
        self.assertEqual(res_served.status_code, status.HTTP_200_OK)
        self.assertEqual(res_served.data['status_label'], 'Served')

        served_notif = AdminAuditLog.objects.filter(
            model_name='Notification',
            object_id=order.id,
            changes__payload__type='ORDER_SERVED',
        ).first()
        self.assertIsNotNone(served_notif)
        self.assertIn('Order Served', served_notif.changes['title'])
