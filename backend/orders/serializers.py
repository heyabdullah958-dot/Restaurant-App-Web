from decimal import Decimal
from rest_framework import serializers
from django.db import transaction
from django.db.models import F
from .models import Order, OrderItem, CashSettlementLog
from restaurants.models import MenuItem, Restaurant, BranchRider
from restaurants.serializers import RestaurantSerializer, build_absolute_image_url, BranchRiderSerializer
from promotions.models import Coupon, CouponUsage


class OrderItemSerializer(serializers.ModelSerializer):
    menu_item_name = serializers.CharField(source='menu_item.name', read_only=True)

    class Meta:
        model = OrderItem
        fields = ('id', 'menu_item', 'menu_item_name', 'quantity', 'unit_price', 'total_price', 'special_notes', 'selected_options')
        read_only_fields = ('unit_price', 'total_price')


class OrderCreateItemSerializer(serializers.Serializer):
    menu_item = serializers.PrimaryKeyRelatedField(
        queryset=MenuItem.objects.select_related('category__restaurant')
    )
    quantity = serializers.IntegerField(min_value=1, max_value=100)
    special_notes = serializers.CharField(
        required=False, 
        allow_blank=True, 
        allow_null=True,
        max_length=500
    )
    selected_options = serializers.JSONField(required=False, default=list)


def _resolve_order_item_options(menu_item, selected_opts):
    """Validate client-supplied item options against DB MenuItem.options and sum modifiers."""
    db_options = menu_item.options or []
    if isinstance(db_options, dict):
        db_options = db_options.get('addons') or db_options.get('options') or []
    if not isinstance(db_options, list):
        db_options = []

    price_modifier_sum = Decimal('0.00')
    sanitized_selected_options = []

    for opt in (selected_opts or []):
        if isinstance(opt, dict) and opt.get('name'):
            opt_name_clean = str(opt.get('name', '')).strip().lower()
            matched_db_opt = next(
                (
                    o for o in db_options
                    if isinstance(o, dict) and str(o.get('name', '')).strip().lower() == opt_name_clean
                ),
                None,
            )
            if matched_db_opt:
                try:
                    mod_val = float(matched_db_opt.get('price_modifier', 0) or 0)
                    mod_dec = Decimal(str(max(0.0, mod_val)))
                    price_modifier_sum += mod_dec
                    sanitized_selected_options.append({
                        'name': matched_db_opt.get('name', opt.get('name')),
                        'price_modifier': float(mod_dec),
                    })
                except (ValueError, TypeError):
                    sanitized_selected_options.append({
                        'name': opt.get('name'),
                        'price_modifier': 0.0,
                    })
            else:
                # Not found in DB options — preserve name if user customized, but strictly zero price_modifier
                sanitized_selected_options.append({
                    'name': opt.get('name'),
                    'price_modifier': 0.0,
                })

    return price_modifier_sum, sanitized_selected_options


class OrderCreateSerializer(serializers.ModelSerializer):
    items = OrderCreateItemSerializer(many=True, write_only=True)
    use_loyalty_points = serializers.BooleanField(required=False, default=False, write_only=True)
    points_to_redeem = serializers.IntegerField(required=False, default=0, min_value=0, write_only=True)
    coupon_code = serializers.CharField(required=False, allow_blank=True, allow_null=True, write_only=True)
    delivery_address = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    delivery_lat = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True, coerce_to_string=False)
    delivery_lng = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True, coerce_to_string=False)
    order_type = serializers.CharField(required=False, default='DELIVERY')
    table_number = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def to_internal_value(self, data):
        if isinstance(data, dict):
            data = data.copy()
            for coord_key in ('delivery_lat', 'delivery_lng'):
                val = data.get(coord_key)
                if val is not None and isinstance(val, (float, int, str)):
                    try:
                        data[coord_key] = round(float(val), 6)
                    except (ValueError, TypeError):
                        pass
        return super().to_internal_value(data)

    class Meta:
        model = Order
        fields = (
            'id', 'display_order_id', 'tracking_token', 'restaurant', 'branch', 'guest_name', 'guest_phone', 'payment_method',
            'order_type', 'table_number', 'delivery_address', 'delivery_lat', 'delivery_lng', 'special_instructions',
            'items', 'subtotal', 'delivery_fee', 'discount', 'total',
            'use_loyalty_points', 'points_to_redeem', 'coupon_code'
        )
        read_only_fields = ('id', 'display_order_id', 'tracking_token', 'subtotal', 'delivery_fee', 'discount', 'total')

    def validate(self, attrs):
        """
        Validate guest fields, operating hours, distance radius, coupon validity, min order amount, and loyalty redemption.
        """
        request = self.context.get('request')
        user = getattr(request, 'user', None) if request else None
        is_guest_or_anon = not user or user.is_anonymous or getattr(user, 'is_guest', False)

        # Enforce registered account requirement — zero guest orders permitted
        if is_guest_or_anon:
            raise serializers.ValidationError(
                "Account registration is required to place an order. Please sign in or register."
            )

        # Require phone for all users
        has_phone = bool(attrs.get('guest_phone')) or getattr(user, 'phone', None)
        if not has_phone:
            raise serializers.ValidationError(
                "A contact phone number is required to place an order."
            )

        # Must have at least one item
        if not attrs.get('items'):
            raise serializers.ValidationError("Order must have at least one menu item.")

        restaurant = attrs.get('restaurant')

        # Task 3: Operating Hours Enforcement
        if restaurant:
            if getattr(restaurant, 'is_force_closed', False) or not getattr(restaurant, 'is_active', True):
                raise serializers.ValidationError(f"{restaurant.name} is currently closed.")
            opens_at = getattr(restaurant, 'opens_at', None)
            closes_at = getattr(restaurant, 'closes_at', None)
            if opens_at and closes_at:
                from django.utils import timezone
                now_time = timezone.localtime().time()
                is_currently_open = (opens_at <= now_time <= closes_at) if opens_at <= closes_at else (now_time >= opens_at or now_time <= closes_at)
                if not is_currently_open:
                    raise serializers.ValidationError(f"{restaurant.name} is currently closed and not accepting orders.")

        # Validate loyalty points redemption
        use_loyalty = attrs.get('use_loyalty_points', False)
        pts_to_redeem = attrs.get('points_to_redeem', 0)
        if use_loyalty or pts_to_redeem > 0:
            if is_guest_or_anon:
                raise serializers.ValidationError(
                    "Loyalty points can only be redeemed by registered accounts. Please log in or register."
                )
            user_pts = getattr(request.user, 'loyalty_points', 0)
            if pts_to_redeem > user_pts:
                raise serializers.ValidationError(
                    f"You only have {user_pts} loyalty points available (requested {pts_to_redeem})."
                )

        # Resolve target branch early to enforce branch-specific stock and radius rules
        branch = attrs.get('branch')
        if not branch and restaurant:
            from config.admin_utils import resolve_branch_for_order
            branch = resolve_branch_for_order(
                restaurant,
                attrs.get('delivery_address', ''),
                attrs.get('delivery_lat'),
                attrs.get('delivery_lng')
            )
            if branch:
                attrs['branch'] = branch

        if branch and not branch.is_active:
            raise serializers.ValidationError(
                f"Branch '{branch.name}' is currently closed and not accepting orders."
            )

        ord_type_val = str(attrs.get('order_type') or 'DELIVERY').upper()
        if ord_type_val == 'DELIVERY':
            delivery_addr = attrs.get('delivery_address')
            if not delivery_addr or not str(delivery_addr).strip() or str(delivery_addr).strip() in ['PICKUP AT OUTLET']:
                raise serializers.ValidationError({
                    'delivery_address': 'A valid delivery address is required for delivery orders.'
                })

        items = attrs.get('items', [])
        from restaurants.models import BranchMenuItemAvailability
        validated_items = []
        gross_subtotal = Decimal('0.00')
        for item_data in items:
            menu_item = item_data['menu_item']
            if not menu_item.is_available:
                raise serializers.ValidationError(
                    f"'{menu_item.name}' is currently unavailable. "
                    f"Please remove it from your cart and try again."
                )
            if branch:
                branch_override = BranchMenuItemAvailability.objects.filter(
                    branch=branch,
                    menu_item=menu_item
                ).first()
                if branch_override and not branch_override.is_available:
                    raise serializers.ValidationError(
                        f"'{menu_item.name}' is currently out of stock at {branch.name}. "
                        f"Please remove it from your cart and try again."
                    )

            price_modifier_sum, _ = _resolve_order_item_options(
                menu_item, item_data.get('selected_options', [])
            )
            quantity = item_data['quantity']
            gross_subtotal += (menu_item.price + price_modifier_sum) * quantity
            validated_items.append((menu_item, quantity, price_modifier_sum))

        # Minimum order amount validation & subtotal calculation with active flash deals
        from promotions.deal_engine import resolve_active_deal_for_item
        b_id = branch.id if branch else None
        subtotal = Decimal('0.00')
        for menu_item, quantity, price_modifier_sum in validated_items:
            deal = resolve_active_deal_for_item(
                menu_item,
                order_mode=ord_type_val,
                branch_id=b_id,
                order_subtotal=gross_subtotal,
            )
            if deal and deal.get('discount_amount', 0) > 0:
                item_price = Decimal(str(deal['discounted_price']))
            else:
                item_price = menu_item.price
            item_price += price_modifier_sum
            subtotal += item_price * quantity

        if restaurant and restaurant.min_order_amount > 0:
            if subtotal < restaurant.min_order_amount:
                raise serializers.ValidationError(
                    f"Minimum order amount for {restaurant.name} is "
                    f"Rs. {restaurant.min_order_amount:.0f}. "
                    f"Your subtotal is Rs. {subtotal:.0f}."
                )

        # Task 2: Delivery Radius Enforcement & Tenant Relational Validation
        delivery_lat = attrs.get('delivery_lat')
        delivery_lng = attrs.get('delivery_lng')
        branch = attrs.get('branch')
        
        # Enforce relational integrity: branch MUST belong to the specified restaurant tenant
        if branch and restaurant:
            if branch.restaurant_id != restaurant.id:
                raise serializers.ValidationError(
                    f"Selected branch '{branch.name}' (ID {branch.id}) does not belong to restaurant '{restaurant.name}' (ID {restaurant.id})."
                )

        ord_type_val = str(attrs.get('order_type') or 'DELIVERY').upper()
        if ord_type_val == 'DELIVERY' and delivery_lat is not None and delivery_lng is not None and restaurant:
            if not branch:
                from config.admin_utils import resolve_branch_for_order
                branch = resolve_branch_for_order(
                    restaurant,
                    attrs.get('delivery_address', ''),
                    delivery_lat,
                    delivery_lng
                )
            if branch:
                b_lat = branch.latitude
                b_lng = branch.longitude
                if b_lat is None or b_lng is None:
                    from config.admin_utils import BRANCH_COORDINATES
                    b_name_lower = branch.name.lower().strip()
                    coords = BRANCH_COORDINATES.get(b_name_lower)
                    if not coords:
                        for key, val in BRANCH_COORDINATES.items():
                            if key in b_name_lower:
                                coords = val
                                break
                    if coords:
                        b_lat, b_lng = coords[0], coords[1]
                if b_lat is not None and b_lng is not None:
                    from config.admin_utils import haversine_distance
                    dist_km = haversine_distance(delivery_lat, delivery_lng, b_lat, b_lng)
                    max_radius = float(branch.delivery_radius_km) if branch.delivery_radius_km else 10.0
                    if dist_km > max_radius:
                        raise serializers.ValidationError(
                            f"Delivery address is outside our service area for {branch.name} "
                            f"({dist_km:.1f} km away, maximum radius is {max_radius:.1f} km)."
                        )

        # Task 4: Coupon Validation
        coupon_code = attrs.get('coupon_code')
        if coupon_code:
            from promotions.models import Coupon, CouponUsage
            try:
                coupon = Coupon.objects.get(code__iexact=str(coupon_code).strip())
            except Coupon.DoesNotExist:
                raise serializers.ValidationError("Invalid promo code.")

            from django.utils import timezone
            now = timezone.now()
            if not coupon.is_active:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is currently inactive.")

            if coupon.valid_from and now < coupon.valid_from:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is not active yet.")

            if coupon.valid_to and now > coupon.valid_to:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' has expired.")

            if coupon.usage_limit > 0 and coupon.times_used >= coupon.usage_limit:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' usage limit has been reached.")

            if coupon.restaurant and restaurant and coupon.restaurant != restaurant:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is only valid for {coupon.restaurant.name}.")

            branch = attrs.get('branch')
            if coupon.branch and coupon.branch != branch:
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is only valid for branch '{coupon.branch.name}'.")

            if getattr(coupon, 'is_dine_in_only', False) and ord_type_val != 'DINE_IN':
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is valid for Dine-In orders only.")

            min_sub = coupon.min_subtotal or 0
            if subtotal < min_sub:
                raise serializers.ValidationError(
                    f"Minimum subtotal of Rs. {min_sub:.0f} required to use promo code '{coupon.code}'."
                )

            if not is_guest_or_anon and request and request.user:
                user_usage_count = CouponUsage.objects.filter(coupon=coupon, user=request.user).count()
                if user_usage_count >= coupon.per_user_limit:
                    raise serializers.ValidationError("You have already used this promo code the maximum allowed times.")
            elif attrs.get('guest_phone'):
                phone = str(attrs.get('guest_phone')).strip()
                phone_usage_count = CouponUsage.objects.filter(coupon=coupon, order__guest_phone=phone).count()
                if phone_usage_count >= coupon.per_user_limit:
                    raise serializers.ValidationError("This phone number has already used this promo code the maximum allowed times.")

            attrs['_validated_coupon'] = coupon

        return attrs

    def create(self, validated_data):
        with transaction.atomic():
            items_data = validated_data.pop('items')
            use_loyalty = validated_data.pop('use_loyalty_points', False)
            pts_to_redeem = validated_data.pop('points_to_redeem', 0)
            coupon = validated_data.pop('_validated_coupon', None)
            coupon_code_param = validated_data.pop('coupon_code', None)
            restaurant = validated_data['restaurant']

            if not coupon and coupon_code_param:
                coupon = Coupon.objects.filter(code__iexact=str(coupon_code_param).strip(), is_active=True).first()

            request = self.context.get('request')
            user = getattr(request, 'user', None) if request else None
            if not user or user.is_anonymous or getattr(user, 'is_guest', False):
                raise serializers.ValidationError("Account registration is required to place an order.")

            if not user.phone and validated_data.get('guest_phone'):
                user.phone = str(validated_data.get('guest_phone')).strip()
                user.save(update_fields=['phone'])
            
            validated_data['user'] = user

            if coupon:
                # Concurrency Protection: Row-lock coupon record during creation
                coupon = Coupon.objects.select_for_update().filter(pk=coupon.pk, is_active=True).first()
                if not coupon:
                    raise serializers.ValidationError("Coupon is no longer available.")

                from promotions.models import CouponUsage
                # Re-verify per-user limit inside locked transaction with row-locks
                if user and not user.is_guest:
                    user_usage_count = len(list(CouponUsage.objects.select_for_update().filter(coupon=coupon, user=user)))
                    if user_usage_count >= coupon.per_user_limit:
                        raise serializers.ValidationError("You have already used this promo code the maximum allowed times.")
                elif validated_data.get('guest_phone'):
                    phone = str(validated_data.get('guest_phone')).strip()
                    phone_usage_count = len(list(CouponUsage.objects.select_for_update().filter(coupon=coupon, order__guest_phone=phone)))
                    if phone_usage_count >= coupon.per_user_limit:
                        raise serializers.ValidationError("This phone number has already used this promo code the maximum allowed times.")

            from promotions.deal_engine import resolve_active_deal_for_item
            from promotions.models import FlashDeal, FlashDealRedemption

            ord_type = str(validated_data.get('order_type', 'DELIVERY')).upper()
            validated_data['order_type'] = ord_type

            branch_obj = validated_data.get('branch')
            b_id = branch_obj.id if branch_obj else None

            # Pass 1: Validate every item & branch stock, sanitize DB options, and compute exact gross_subtotal
            from restaurants.models import BranchMenuItemAvailability
            prepared_items = []
            gross_subtotal = Decimal('0.00')

            for item_data in items_data:
                menu_item = item_data['menu_item']
                quantity = item_data['quantity']

                if menu_item.category.restaurant != restaurant:
                    raise serializers.ValidationError(
                        f"Menu item '{menu_item.name}' does not belong to restaurant '{restaurant.name}'."
                    )

                if not menu_item.is_available:
                    raise serializers.ValidationError(
                        f"Menu item '{menu_item.name}' is currently unavailable."
                    )

                if branch_obj:
                    branch_override = BranchMenuItemAvailability.objects.filter(
                        branch=branch_obj,
                        menu_item=menu_item
                    ).first()
                    if branch_override and not branch_override.is_available:
                        raise serializers.ValidationError(
                            f"'{menu_item.name}' is currently out of stock at {branch_obj.name}."
                        )

                price_modifier_sum, sanitized_selected_options = _resolve_order_item_options(
                    menu_item, item_data.get('selected_options', [])
                )
                base_price = menu_item.price
                gross_subtotal += (base_price + price_modifier_sum) * quantity

                prepared_items.append({
                    'menu_item': menu_item,
                    'quantity': quantity,
                    'base_price': base_price,
                    'price_modifier_sum': price_modifier_sum,
                    'special_notes': item_data.get('special_notes', ''),
                    'selected_options': sanitized_selected_options,
                })

            # Pass 2: Resolve per-item Flash Deals against gross_subtotal (enforcing min_subtotal)
            subtotal = Decimal('0.00')
            total_flash_discount = Decimal('0.00')
            order_items_to_create = []
            applied_flash_deals = []

            for prep in prepared_items:
                menu_item = prep['menu_item']
                quantity = prep['quantity']
                base_price = prep['base_price']
                price_modifier_sum = prep['price_modifier_sum']

                active_deal_info = resolve_active_deal_for_item(
                    menu_item,
                    order_mode=ord_type,
                    branch_id=b_id,
                    order_subtotal=gross_subtotal,
                )
                item_flash_saving = Decimal('0.00')
                if active_deal_info and active_deal_info.get('discount_amount', 0) > 0:
                    item_flash_saving = Decimal(str(active_deal_info['discount_amount']))
                    deal_id = active_deal_info.get('deal_id')
                    if deal_id:
                        applied_flash_deals.append({
                            'deal_id': deal_id,
                            'discount_amount': item_flash_saving * quantity,
                        })

                # Line-item unit price after flash deal deduction + validated add-ons
                unit_price = max(Decimal('0.00'), base_price - item_flash_saving) + price_modifier_sum
                total_price = unit_price * quantity
                subtotal += total_price
                total_flash_discount += (item_flash_saving * quantity)

                order_items_to_create.append({
                    'menu_item': menu_item,
                    'quantity': quantity,
                    'unit_price': unit_price,
                    'total_price': total_price,
                    'special_notes': prep['special_notes'],
                    'selected_options': prep['selected_options'],
                })

            delivery_fee = restaurant.delivery_fee

            if ord_type in ['DINE_IN', 'TAKEAWAY', 'PICKUP']:
                delivery_fee = Decimal('0.00')

            curr_addr = validated_data.get('delivery_address')
            if ord_type == 'DINE_IN' and (not curr_addr or curr_addr in ['Address Provided via Phone', 'PICKUP AT OUTLET']):
                tbl = validated_data.get('table_number') or 'N/A'
                br_obj = validated_data.get('branch')
                br_title = br_obj.name if br_obj else restaurant.name
                validated_data['delivery_address'] = f"Dine-In (Table #{tbl}) - {br_title}"
            elif ord_type in ['TAKEAWAY', 'PICKUP']:
                br_obj = validated_data.get('branch')
                if br_obj:
                    br_addr = (br_obj.address or '').strip()
                    validated_data['delivery_address'] = f"{br_obj.name} Branch — {br_addr}" if br_addr else f"Counter Pickup - {br_obj.name}"
                else:
                    validated_data['delivery_address'] = f"Counter Pickup - {restaurant.name}"

            # Coupon discount calculation
            coupon_discount = Decimal('0.00')
            if coupon:
                if coupon.discount_type == 'percentage':
                    coupon_discount = subtotal * (coupon.discount_value / Decimal('100.00'))
                    if coupon.max_discount:
                        coupon_discount = min(coupon_discount, coupon.max_discount)
                else:
                    coupon_discount = coupon.discount_value
                coupon_discount = min(coupon_discount, subtotal)

                # Atomic increment of times_used supporting unlimited campaigns (usage_limit = 0)
                from django.db.models import Q
                updated = Coupon.objects.filter(
                    Q(pk=coupon.pk, is_active=True) &
                    (Q(usage_limit=0) | Q(times_used__lt=F('usage_limit')))
                ).update(times_used=F('times_used') + 1)

                if updated == 0:
                    raise serializers.ValidationError("Coupon usage limit has been reached.")

            # Loyalty Points Redemption with Row-Level Locking
            loyalty_discount = Decimal('0.00')
            actual_pts_redeemed = 0
            if user and not user.is_guest and (use_loyalty or pts_to_redeem > 0):
                from django.contrib.auth import get_user_model
                UserModel = get_user_model()
                locked_user = UserModel.objects.select_for_update().filter(pk=user.pk).first()
                if locked_user:
                    avail_pts = locked_user.loyalty_points
                    rem_subtotal = max(Decimal('0.00'), subtotal - coupon_discount)
                    actual_pts_redeemed = min(pts_to_redeem if pts_to_redeem > 0 else avail_pts, avail_pts, int(rem_subtotal))
                    if actual_pts_redeemed > 0:
                        loyalty_discount = Decimal(actual_pts_redeemed)

            total = subtotal + delivery_fee - coupon_discount - loyalty_discount
            total = max(Decimal('0.00'), round(total, 2))
            recorded_discount = total_flash_discount + coupon_discount + loyalty_discount

            # Create Order
            order = Order.objects.create(
                subtotal=gross_subtotal,
                delivery_fee=delivery_fee,
                discount=recorded_discount,
                total=total,
                **validated_data
            )

            # Record CouponUsage
            if coupon:
                from promotions.models import CouponUsage
                CouponUsage.objects.create(
                    coupon=coupon,
                    user=user if user and not user.is_guest else None,
                    order=order
                )

            # Atomically enforce max_orders and record FlashDealRedemption if active flash deals apply
            if applied_flash_deals:
                from promotions.models import FlashDeal as FlashDealModel
                claimed_deal_ids = set()
                for deal_rec in applied_flash_deals:
                    d_id = deal_rec['deal_id']
                    if d_id not in claimed_deal_ids:
                        claimed_deal_ids.add(d_id)
                        deal_obj = FlashDealModel.objects.select_for_update().filter(id=d_id, is_active=True).first()
                        if not deal_obj or not deal_obj.is_currently_active():
                            raise serializers.ValidationError("Selected flash deal is no longer available.")
                        if deal_obj.max_orders > 0 and deal_obj.current_redemption_count() >= deal_obj.max_orders:
                            raise serializers.ValidationError(f"Flash deal '{deal_obj.title}' has reached its maximum redemption limit.")
                        FlashDealModel.objects.filter(pk=deal_obj.pk).update(orders_used=F('orders_used') + 1)
                        FlashDealRedemption.objects.create(
                            flash_deal=deal_obj,
                            order=order,
                            user=user if user and not user.is_guest else None,
                            discount_applied=Decimal(str(deal_rec['discount_amount']))
                        )

            # Deduct loyalty points if redeemed (Strict Concurrency Check)
            if user and not user.is_guest and actual_pts_redeemed > 0:
                from django.contrib.auth import get_user_model
                UserModel = get_user_model()
                updated_count = UserModel.objects.filter(pk=user.pk, loyalty_points__gte=actual_pts_redeemed).update(
                    loyalty_points=F('loyalty_points') - actual_pts_redeemed
                )
                if updated_count == 0:
                    raise serializers.ValidationError({"loyalty_points": "Insufficient loyalty points available or points already redeemed."})

                from users.models import LoyaltyTransaction
                LoyaltyTransaction.objects.create(
                    user=user,
                    order=order,
                    points=-actual_pts_redeemed,
                    transaction_type='redeemed',
                    description=f"Redeemed on Order #{order.id}"
                )

            # Loyalty points are earned idempotently upon order delivery (Order.save -> status='delivered')
            # to prevent cancel-after-redeem loyalty point farming (G2-C).

            # Auto-assign branch if not provided
            if not order.branch:
                from config.admin_utils import resolve_branch_for_order
                assigned_branch = resolve_branch_for_order(
                    restaurant,
                    order.delivery_address,
                    order.delivery_lat,
                    order.delivery_lng
                )
                if assigned_branch:
                    order.branch = assigned_branch
                    order.save(update_fields=['branch'])

            # Create OrderItems
            for item in order_items_to_create:
                OrderItem.objects.create(order=order, **item)

            return order


def _get_order_review(obj):
    try:
        return obj.review
    except Exception:
        return None


def _get_order_items_subtotal(obj) -> Decimal:
    try:
        items = list(obj.items.all())
        if items:
            return sum((Decimal(str(it.total_price or 0)) for it in items), Decimal('0.00'))
    except Exception:
        pass
    return Decimal(str(obj.subtotal or 0))


def _get_order_loyalty_discount(obj) -> Decimal:
    try:
        txs = getattr(obj, '_prefetched_objects_cache', {}).get('loyalty_transactions')
        if txs is None:
            txs = obj.loyalty_transactions.all()
        redeemed = sum(
            abs(int(tx.points))
            for tx in txs
            if getattr(tx, 'transaction_type', '') == 'redeemed' and int(tx.points or 0) < 0
        )
        return Decimal(redeemed)
    except Exception:
        return Decimal('0.00')


class OrderListSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_logo = serializers.SerializerMethodField()
    branch_id = serializers.SerializerMethodField()
    branch_name = serializers.SerializerMethodField()
    branch_address = serializers.SerializerMethodField()
    branch_phone = serializers.SerializerMethodField()
    status_label = serializers.SerializerMethodField()
    has_reviewed = serializers.SerializerMethodField()
    review_rating = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            'id', 'display_order_id', 'tracking_token', 'restaurant', 'restaurant_name', 'restaurant_logo',
            'branch_id', 'branch_name', 'branch_address', 'branch_phone',
            'order_type', 'table_number', 'status', 'status_label', 'total',
            'has_reviewed', 'review_rating', 'created_at',
        )
        read_only_fields = fields

    def get_restaurant_logo(self, obj):
        return build_absolute_image_url(obj.restaurant.logo, self.context)

    def get_branch_id(self, obj):
        return obj.branch.id if obj.branch else None

    def get_branch_name(self, obj):
        return obj.branch.name if obj.branch else None

    def get_branch_address(self, obj):
        return obj.branch.address if obj.branch else None

    def get_branch_phone(self, obj):
        return obj.branch.phone if obj.branch else None

    def get_status_label(self, obj):
        return obj.get_contextual_status_display()

    def get_has_reviewed(self, obj):
        return _get_order_review(obj) is not None

    def get_review_rating(self, obj):
        rev = _get_order_review(obj)
        return rev.rating if rev is not None else None


class AdminOrderListSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    branch_name = serializers.SerializerMethodField()
    branch_id = serializers.SerializerMethodField()
    branch_address = serializers.SerializerMethodField()
    branch_phone = serializers.SerializerMethodField()
    rider = BranchRiderSerializer(read_only=True)
    rider_id = serializers.PrimaryKeyRelatedField(queryset=BranchRider.objects.all(), source='rider', required=False, allow_null=True)
    items = OrderItemSerializer(many=True, read_only=True)
    status_label = serializers.SerializerMethodField()
    items_subtotal = serializers.SerializerMethodField()
    flash_discount = serializers.SerializerMethodField()
    loyalty_discount = serializers.SerializerMethodField()
    coupon_discount = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            'id', 'display_order_id', 'restaurant', 'restaurant_name',
            'branch_id', 'branch_name', 'branch_address', 'branch_phone',
            'rider', 'rider_id',
            'guest_name', 'guest_phone',
            'order_type', 'table_number',
            'status', 'status_label', 'payment_method',
            'cod_settled', 'cod_settled_at',
            'delivery_address', 'delivery_lat', 'delivery_lng',
            'subtotal', 'items_subtotal', 'delivery_fee', 'discount',
            'flash_discount', 'loyalty_discount', 'coupon_discount', 'total',
            'special_instructions',
            'items',
            'dispatched_at', 'delivered_at',
            'created_at', 'updated_at',
        )
        read_only_fields = ('dispatched_at', 'delivered_at', 'created_at', 'updated_at')

    def get_branch_name(self, obj):
        return obj.branch.name if obj.branch else None

    def get_branch_id(self, obj):
        return obj.branch.id if obj.branch else None

    def get_branch_address(self, obj):
        return obj.branch.address if obj.branch else None

    def get_branch_phone(self, obj):
        return obj.branch.phone if obj.branch else None

    def get_status_label(self, obj):
        return obj.get_contextual_status_display()

    def get_items_subtotal(self, obj):
        return f"{_get_order_items_subtotal(obj):.2f}"

    def get_flash_discount(self, obj):
        items_sub = _get_order_items_subtotal(obj)
        val = max(Decimal('0.00'), Decimal(str(obj.subtotal or 0)) - items_sub)
        return f"{val:.2f}"

    def get_loyalty_discount(self, obj):
        return f"{_get_order_loyalty_discount(obj):.2f}"

    def get_coupon_discount(self, obj):
        items_sub = _get_order_items_subtotal(obj)
        loyalty_disc = _get_order_loyalty_discount(obj)
        val = max(
            Decimal('0.00'),
            items_sub + Decimal(str(obj.delivery_fee or 0)) - Decimal(str(obj.total or 0)) - loyalty_disc,
        )
        return f"{val:.2f}"


class OrderDetailSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    restaurant = RestaurantSerializer(read_only=True)
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_logo = serializers.SerializerMethodField()
    branch_id = serializers.SerializerMethodField()
    branch_name = serializers.SerializerMethodField()
    branch_address = serializers.SerializerMethodField()
    branch_phone = serializers.SerializerMethodField()
    rider = BranchRiderSerializer(read_only=True)
    rider_id = serializers.PrimaryKeyRelatedField(
        source='rider',
        read_only=True
    )
    status_label = serializers.SerializerMethodField()
    has_reviewed = serializers.SerializerMethodField()
    review_rating = serializers.SerializerMethodField()
    review_comment = serializers.SerializerMethodField()
    items_subtotal = serializers.SerializerMethodField()
    flash_discount = serializers.SerializerMethodField()
    loyalty_discount = serializers.SerializerMethodField()
    coupon_discount = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            'id', 'display_order_id', 'tracking_token', 'restaurant', 'restaurant_name', 'restaurant_logo',
            'branch', 'branch_id', 'branch_name', 'branch_address', 'branch_phone',
            'rider', 'rider_id', 'guest_name', 'guest_phone', 'order_type', 'table_number',
            'status', 'status_label', 'payment_method',
            'cod_settled', 'cod_settled_at',
            'delivery_address', 'delivery_lat', 'delivery_lng',
            'subtotal', 'items_subtotal', 'delivery_fee', 'discount',
            'flash_discount', 'loyalty_discount', 'coupon_discount', 'total',
            'special_instructions', 'items',
            'has_reviewed', 'review_rating', 'review_comment',
            'dispatched_at', 'delivered_at', 'created_at', 'updated_at'
        )
        read_only_fields = (
            'id', 'display_order_id', 'tracking_token', 'restaurant', 'restaurant_name', 'restaurant_logo',
            'branch', 'branch_id', 'branch_name', 'branch_address', 'branch_phone',
            'rider', 'rider_id',
            'guest_name', 'guest_phone', 'order_type', 'table_number',
            'delivery_address', 'delivery_lat', 'delivery_lng', 'special_instructions',
            'status_label',
            'subtotal', 'items_subtotal', 'delivery_fee', 'discount',
            'flash_discount', 'loyalty_discount', 'coupon_discount', 'total',
            'has_reviewed', 'review_rating', 'review_comment',
            'cod_settled', 'cod_settled_at', 'payment_method',
            'dispatched_at', 'delivered_at', 'created_at', 'updated_at'
        )

    def get_restaurant_logo(self, obj):
        return build_absolute_image_url(obj.restaurant.logo, self.context)

    def get_branch_id(self, obj):
        return obj.branch.id if obj.branch else None

    def get_branch_name(self, obj):
        return obj.branch.name if obj.branch else None

    def get_branch_address(self, obj):
        return obj.branch.address if obj.branch else None

    def get_branch_phone(self, obj):
        return obj.branch.phone if obj.branch else None

    def get_status_label(self, obj):
        return obj.get_contextual_status_display()

    def get_has_reviewed(self, obj):
        return _get_order_review(obj) is not None

    def get_review_rating(self, obj):
        rev = _get_order_review(obj)
        return rev.rating if rev is not None else None

    def get_review_comment(self, obj):
        rev = _get_order_review(obj)
        return rev.comment if rev is not None else None

    def get_items_subtotal(self, obj):
        return f"{_get_order_items_subtotal(obj):.2f}"

    def get_flash_discount(self, obj):
        items_sub = _get_order_items_subtotal(obj)
        val = max(Decimal('0.00'), Decimal(str(obj.subtotal or 0)) - items_sub)
        return f"{val:.2f}"

    def get_loyalty_discount(self, obj):
        return f"{_get_order_loyalty_discount(obj):.2f}"

    def get_coupon_discount(self, obj):
        items_sub = _get_order_items_subtotal(obj)
        loyalty_disc = _get_order_loyalty_discount(obj)
        val = max(
            Decimal('0.00'),
            items_sub + Decimal(str(obj.delivery_fee or 0)) - Decimal(str(obj.total or 0)) - loyalty_disc,
        )
        return f"{val:.2f}"

    def validate(self, attrs):
        # State transition validation (lock delivered orders / block invalid cancellations)
        if 'status' in attrs:
            new_status = attrs['status']
            if self.instance:
                current_status = self.instance.status
                if current_status == 'delivered':
                    raise serializers.ValidationError(
                        f"This order has already been {self.instance.get_contextual_status_display().lower()}. You cannot change its status from '{current_status}' to '{new_status}'."
                    )
                if new_status == 'cancelled' and current_status == 'out_for_delivery':
                    if not self.instance.is_pickup_order:
                        raise serializers.ValidationError(
                            "This order is already out for delivery. You cannot cancel it now."
                        )
        return attrs

    def update(self, instance, validated_data):
        rider = validated_data.get('rider', getattr(instance, 'rider', None))
        status = validated_data.get('status', instance.status)
        if rider and status == 'out_for_delivery':
            rider.status = 'ON_DELIVERY'
            rider.save(update_fields=['status'])
        elif status == 'delivered' and instance.rider:
            instance.rider.status = 'AVAILABLE'
            instance.rider.save(update_fields=['status'])
        return super().update(instance, validated_data)

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        request = self.context.get('request')
        if request:
            ret['restaurant'] = RestaurantSerializer(
                instance.restaurant,
                context={'request': request}
            ).data
        # Backend Serializer Protection: Omit rider details unless order status is out_for_delivery or delivered
        if instance.status not in ['out_for_delivery', 'delivered']:
            ret['rider'] = None
        return ret


class CashSettlementLogSerializer(serializers.ModelSerializer):
    rider_name = serializers.CharField(source='rider.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    settled_by_name = serializers.CharField(source='settled_by.username', read_only=True)

    class Meta:
        model = CashSettlementLog
        fields = (
            'id', 'rider', 'rider_name', 'branch', 'branch_name',
            'settled_by', 'settled_by_name', 'order_ids',
            'amount_settled', 'notes', 'created_at'
        )

