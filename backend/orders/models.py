import uuid
from django.db import models
from django.conf import settings
from django.core.validators import MinValueValidator, MaxValueValidator

def award_order_loyalty_points_if_delivered(order):
    """
    Idempotently awards loyalty points only after an order reaches 'delivered'.
    Uses select_for_update + F() + LoyaltyTransaction check to prevent duplicate credits.
    """
    if not order or not order.pk or not order.user_id or order.status != 'delivered':
        return 0

    from decimal import Decimal
    from django.db import transaction
    from django.db.models import F
    from django.contrib.auth import get_user_model
    from users.models import LoyaltyTransaction

    UserModel = get_user_model()
    with transaction.atomic():
        user_obj = UserModel.objects.select_for_update().filter(
            pk=order.user_id,
            is_guest=False,
        ).first()
        if not user_obj:
            return 0

        if LoyaltyTransaction.objects.filter(order_id=order.pk, transaction_type='earned').exists():
            return 0

        items_list = list(order.items.all())
        if items_list:
            eligible_subtotal = sum((Decimal(str(it.total_price or 0)) for it in items_list), Decimal('0.00'))
        else:
            eligible_subtotal = max(Decimal('0.00'), Decimal(str(order.subtotal or 0)))

        ratio = getattr(order.restaurant, 'loyalty_points_ratio', 100) if order.restaurant else 100
        if not ratio or ratio <= 0:
            return 0

        earned_points = int(eligible_subtotal // Decimal(str(ratio)))
        if earned_points <= 0:
            return 0

        UserModel.objects.filter(pk=user_obj.pk).update(
            loyalty_points=F('loyalty_points') + earned_points
        )
        LoyaltyTransaction.objects.create(
            user=user_obj,
            order=order,
            points=earned_points,
            transaction_type='earned',
            description=f"Points earned on delivered Order #{order.id} (Ratio: 1 point per Rs. {ratio})",
        )
        return earned_points


class Order(models.Model):
    STATUS_CHOICES = (
        ('received', 'Received'),
        ('preparing', 'Preparing'),
        ('out_for_delivery', 'Out for Delivery'),
        ('delivered', 'Delivered'),
        ('cancelled', 'Cancelled'),
    )

    ORDER_TYPES = (
        ('DELIVERY', 'Delivery'),
        ('TAKEAWAY', 'Takeaway'),
        ('DINE_IN', 'Dine-In'),
        ('PICKUP', 'Pickup'),
    )
    
    PAYMENT_METHODS = (
        ('cod', 'Cash on Delivery'),
        ('stripe', 'Stripe'),
        ('payfast', 'PayFast'),
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='orders'
    )
    restaurant = models.ForeignKey(
        'restaurants.Restaurant',
        on_delete=models.CASCADE,
        related_name='orders'
    )
    branch = models.ForeignKey(
        'restaurants.Branch',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='orders',
        help_text="Auto-assigned branch based on customer delivery area."
    )
    rider = models.ForeignKey(
        'restaurants.BranchRider',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='orders',
        help_text="Assigned rider for delivery."
    )
    tracking_token = models.UUIDField(
        default=uuid.uuid4,
        db_index=True,
        editable=False,
        help_text="Secure token for guest order tracking. Returned at order creation and stored client-side."
    )
    guest_name = models.CharField(max_length=100, blank=True, null=True)
    guest_phone = models.CharField(max_length=20, blank=True, null=True)
    display_order_id = models.CharField(
        max_length=64,
        blank=True,
        null=True,
        db_index=True,
        help_text="Tenant and branch scoped human-readable order ID (e.g., TS-LC-1001)."
    )
    order_type = models.CharField(max_length=20, choices=ORDER_TYPES, default='DELIVERY', db_index=True)
    table_number = models.CharField(max_length=30, blank=True, null=True, help_text="Table number for Dine-In orders.")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='received', db_index=True)
    payment_method = models.CharField(max_length=20, choices=PAYMENT_METHODS, default='cod', db_index=True)
    delivery_address = models.TextField()
    delivery_lat = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    delivery_lng = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    subtotal = models.DecimalField(max_digits=10, decimal_places=2)
    delivery_fee = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    discount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    total = models.DecimalField(max_digits=10, decimal_places=2)
    special_instructions = models.TextField(blank=True, null=True)
    cod_settled = models.BooleanField(
        default=False,
        db_index=True,
        help_text="Indicates whether physical COD cash has been settled and turned into branch drawer."
    )
    cod_settled_at = models.DateTimeField(
        null=True,
        blank=True,
        help_text="Timestamp when COD cash was settled."
    )
    cancellation_reason = models.TextField(blank=True, null=True, help_text="Reason recorded if order is cancelled.")
    cancelled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cancelled_orders'
    )
    dispatched_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        help_text="Timestamp when order first transitioned to out_for_delivery."
    )
    delivered_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        help_text="Timestamp when order first transitioned to delivered."
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['restaurant', '-created_at'], name='order_rest_created_idx'),
            models.Index(fields=['branch', '-created_at'], name='order_branch_created_idx'),
            models.Index(fields=['user', '-created_at'], name='order_user_created_idx'),
            models.Index(fields=['status', '-created_at'], name='order_status_created_idx'),
        ]

    def generate_display_order_id(self):
        brand_map = {
            'seenbanao': 'SB',
            'dineatblue': 'DB',
            'jushhpk': 'JK',
            'tandooristoppk': 'TS',
            'sandmelts': 'SM',
            'birdmanfoodspk': 'BM',
            'getafomo': 'GF',
        }
        
        branch_map = {
            'johar town': 'JT',
            'lake city': 'LC',
            'dha phase 1': 'DHA1',
            'gt road baghbanpura': 'GTR',
            'baghbanpura': 'BP',
            'mozang chungi': 'MC',
            'mozang': 'MC',
            'gulberg iii': 'G3',
        }

        brand_code = 'FS'
        if self.restaurant:
            handle = (getattr(self.restaurant, 'handle', None) or '').lower().replace(' ', '')
            name = (self.restaurant.name or '').lower().replace(' ', '')
            brand_code = brand_map.get(handle) or brand_map.get(name)
            if not brand_code:
                words = [w for w in (self.restaurant.name or '').split() if w]
                brand_code = ''.join([w[0].upper() for w in words[:3]]) or 'FS'

        branch_code = 'MAIN'
        if self.branch:
            bname = (self.branch.name or '').strip().lower()
            branch_code = branch_map.get(bname)
            if not branch_code:
                words = [w for w in (self.branch.name or '').split() if w]
                branch_code = ''.join([w[0].upper() for w in words[:3]]) or 'MAIN'

        if self.branch_id:
            existing_orders = Order.objects.filter(branch_id=self.branch_id).exclude(display_order_id='').exclude(display_order_id__isnull=True)
        elif self.restaurant_id:
            existing_orders = Order.objects.filter(restaurant_id=self.restaurant_id).exclude(display_order_id='').exclude(display_order_id__isnull=True)
        else:
            existing_orders = Order.objects.none()

        # Concurrency guard: lock branch or restaurant row if inside atomic transaction
        # to ensure serialized sequence generation without ID collision
        from django.db import transaction
        if transaction.get_connection().in_atomic_block:
            if self.branch_id:
                try:
                    from restaurants.models import Branch
                    Branch.objects.select_for_update().filter(id=self.branch_id).first()
                except Exception:
                    pass
            elif self.restaurant_id:
                try:
                    from restaurants.models import Restaurant
                    Restaurant.objects.select_for_update().filter(id=self.restaurant_id).first()
                except Exception:
                    pass

        prefix = f"{brand_code}-{branch_code}-"
        max_seq = 1000

        # Efficient indexed queries: scan top recent orders by descending ID and descending display_order_id
        matching_by_id = list(existing_orders.filter(display_order_id__startswith=prefix).order_by('-id')[:15].only('display_order_id'))
        matching_by_disp = list(existing_orders.filter(display_order_id__startswith=prefix).order_by('-display_order_id')[:15].only('display_order_id'))

        found_any = False
        for ord_obj in matching_by_id + matching_by_disp:
            if ord_obj.display_order_id:
                parts = ord_obj.display_order_id.split('-')
                if parts and parts[-1].isdigit():
                    max_seq = max(max_seq, int(parts[-1]))
                    found_any = True

        if not found_any:
            # Fallback for existing/legacy orders with differing prefix (evaluate all recent candidates)
            recent_orders = existing_orders.order_by('-id')[:15].only('display_order_id')
            for ord_obj in recent_orders:
                if ord_obj.display_order_id:
                    parts = ord_obj.display_order_id.split('-')
                    if parts and parts[-1].isdigit():
                        val = int(parts[-1])
                        if val > max_seq:
                            max_seq = val

        next_seq = max_seq + 1
        new_display_id = f"{prefix}{next_seq}"

        # Collision guard to ensure atomic sequence integrity
        while Order.objects.filter(display_order_id=new_display_id).exists():
            next_seq += 1
            new_display_id = f"{prefix}{next_seq}"

        return new_display_id

    def save(self, *args, **kwargs):
        from django.utils import timezone
        from restaurants.models import BranchRider
        is_new = self.pk is None
        old_status = None
        old_rider_id = None
        orig_dispatched_at = None
        orig_delivered_at = None

        if not self.display_order_id:
            self.display_order_id = self.generate_display_order_id()

        if not is_new:
            try:
                orig = Order.objects.get(pk=self.pk)
                old_status = orig.status
                old_rider_id = orig.rider_id
                orig_dispatched_at = orig.dispatched_at
                orig_delivered_at = orig.delivered_at
            except Order.DoesNotExist:
                pass

        stamped_fields = []
        if (
            self.status == 'out_for_delivery'
            and (is_new or old_status != 'out_for_delivery')
            and not self.dispatched_at
            and not orig_dispatched_at
        ):
            self.dispatched_at = timezone.now()
            stamped_fields.append('dispatched_at')

        if (
            self.status == 'delivered'
            and (is_new or old_status != 'delivered')
            and not self.delivered_at
            and not orig_delivered_at
        ):
            self.delivered_at = timezone.now()
            stamped_fields.append('delivered_at')

        if stamped_fields and 'update_fields' in kwargs and kwargs['update_fields'] is not None:
            update_fields = list(kwargs['update_fields'])
            for field_name in stamped_fields:
                if field_name not in update_fields:
                    update_fields.append(field_name)
            kwargs['update_fields'] = update_fields

        super().save(*args, **kwargs)

        # 1. Auto-release rider if order status transitions to delivered or cancelled
        if self.status in ['delivered', 'cancelled']:
            rider_to_check_id = self.rider_id or old_rider_id
            if rider_to_check_id:
                has_active = Order.objects.filter(rider_id=rider_to_check_id, status='out_for_delivery').exclude(pk=self.pk).exists()
                if not has_active:
                    BranchRider.objects.filter(pk=rider_to_check_id).update(status='AVAILABLE')

        # 2. Handle rider unassignment or reassignment
        if old_rider_id and old_rider_id != self.rider_id:
            has_active = Order.objects.filter(rider_id=old_rider_id, status='out_for_delivery').exclude(pk=self.pk).exists()
            if not has_active:
                BranchRider.objects.filter(pk=old_rider_id).update(status='AVAILABLE')

        # 3. If assigned rider & order status is out_for_delivery, mark rider ON_DELIVERY
        if self.rider_id and self.status == 'out_for_delivery':
            BranchRider.objects.filter(pk=self.rider_id).update(status='ON_DELIVERY')

        # 4. Idempotent Loyalty Point Accrual on Delivery + Post-Delivery Push Notification
        if self.status == 'delivered' and old_status != 'delivered':
            try:
                award_order_loyalty_points_if_delivered(self)
            except Exception as loyalty_err:
                import logging
                logging.getLogger(__name__).error(f"Failed to award delivery loyalty points for Order #{self.id}: {loyalty_err}")

            try:
                from config.notification_views import send_post_delivery_push_notification
                send_post_delivery_push_notification(self)
            except Exception as notif_err:
                import logging
                logging.getLogger(__name__).error(f"Failed to dispatch post-delivery push notification: {notif_err}")

        # 5. Automated "Out For Delivery" Push Notification trigger
        if self.status == 'out_for_delivery' and old_status != 'out_for_delivery':
            try:
                from config.notification_views import send_out_for_delivery_push_notification
                send_out_for_delivery_push_notification(self)
            except Exception as notif_err:
                import logging
                logging.getLogger(__name__).error(f"Failed to dispatch out-for-delivery push notification: {notif_err}")



    @property
    def is_pickup_order(self):
        return getattr(self, 'order_type', 'DELIVERY') in ('PICKUP', 'TAKEAWAY')

    def get_contextual_status_display(self):
        if self.status == 'out_for_delivery' and self.is_pickup_order:
            return 'Ready for Pickup'
        if self.status == 'delivered' and self.is_pickup_order:
            return 'Picked Up'
        if self.status == 'delivered' and getattr(self, 'order_type', None) == 'DINE_IN':
            return 'Served'
        return self.get_status_display()

    def __str__(self):
        disp = self.display_order_id or f"#{self.id or self.pk or 'new'}"
        rname = self.restaurant.name if self.restaurant else 'Unknown'
        return f"Order {disp} - {rname} ({self.status})"

class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name='items')
    menu_item = models.ForeignKey('restaurants.MenuItem', on_delete=models.CASCADE)
    quantity = models.IntegerField(default=1, validators=[MinValueValidator(1), MaxValueValidator(100)])
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    total_price = models.DecimalField(max_digits=10, decimal_places=2)
    special_notes = models.TextField(blank=True, null=True)
    selected_options = models.JSONField(default=list, blank=True)

    def __str__(self):
        disp = self.order.display_order_id or f"#{self.order.id or self.order.pk or 'new'}"
        return f"{self.quantity} x {self.menu_item.name} for Order {disp}"

class BranchCashRegister(models.Model):
    """
    Daily EOD (End of Day) Cash Reconciliation register for branch managers.
    Tracks total COD cash collected vs turned over to Super Admin.
    """
    branch = models.ForeignKey(
        'restaurants.Branch',
        on_delete=models.CASCADE,
        related_name='cash_registers'
    )
    date = models.DateField(db_index=True)
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='submitted_cash_registers'
    )
    total_orders_count = models.IntegerField(default=0)
    total_cod_collected = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    total_cod_handed_over = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    discrepancy_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    is_verified_by_admin = models.BooleanField(default=False)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_cash_registers'
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    notes = models.TextField(blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('branch', 'date')
        verbose_name = 'Branch Cash Register'
        verbose_name_plural = 'Branch Cash Registers'
        ordering = ['-date']

    def save(self, *args, **kwargs):
        self.discrepancy_amount = self.total_cod_handed_over - self.total_cod_collected
        super().save(*args, **kwargs)

    def __str__(self):
        return f"CashRegister ({self.branch.name} - {self.date}): Collected Rs. {self.total_cod_collected}, Handed Over Rs. {self.total_cod_handed_over}"


class CashSettlementLog(models.Model):
    rider = models.ForeignKey(
        'restaurants.BranchRider',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='settlement_logs',
        help_text="Rider who turned in the collected COD cash."
    )
    branch = models.ForeignKey(
        'restaurants.Branch',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='settlement_logs',
        help_text="Branch drawer where cash was deposited."
    )
    settled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='settled_cash_logs',
        help_text="Admin or Branch Manager who accepted the cash deposit."
    )
    order_ids = models.JSONField(
        default=list,
        blank=True,
        help_text="List of order IDs settled in this transaction."
    )
    amount_settled = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        help_text="Total physical cash deposited."
    )
    notes = models.TextField(
        blank=True,
        null=True,
        help_text="Optional reconciliation or register note."
    )
    created_at = models.DateTimeField(
        auto_now_add=True,
        db_index=True
    )

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Cash Settlement Log'
        verbose_name_plural = 'Cash Settlement Logs'

    def __str__(self):
        return f"Settlement #{self.id}: Rs. {self.amount_settled} from {self.rider.name} ({self.created_at.strftime('%Y-%m-%d %H:%M')})"
