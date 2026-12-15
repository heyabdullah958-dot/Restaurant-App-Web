import logging
import re
from rest_framework import serializers
from .models import Coupon, FlashDeal

logger = logging.getLogger(__name__)

class CouponValidateSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=30)
    subtotal = serializers.DecimalField(max_digits=10, decimal_places=2)
    restaurant_id = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    branch_id = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    order_type = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    guest_phone = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    phone = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    
    def validate(self, data):
        code = data.get('code')
        try:
            coupon = Coupon.objects.get(code__iexact=str(code).strip())
        except Coupon.DoesNotExist:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{code}' NOT FOUND in DB.")
            raise serializers.ValidationError("Invalid promo code.")
            
        from django.utils import timezone
        now = timezone.now()
        if not coupon.is_active:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' (ID #{coupon.id}) is INACTIVE.")
            raise serializers.ValidationError(f"Promo code '{coupon.code}' is currently inactive.")
            
        if coupon.valid_from and now < coupon.valid_from:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' is NOT YET ACTIVE (Valid from: {coupon.valid_from}, Now: {now}).")
            raise serializers.ValidationError(f"Promo code '{coupon.code}' is not active yet.")
            
        if coupon.valid_to and now > coupon.valid_to:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' is EXPIRED (Valid until: {coupon.valid_to}, Now: {now}).")
            raise serializers.ValidationError(f"Promo code '{coupon.code}' has expired.")
            
        if coupon.usage_limit > 0 and coupon.times_used >= coupon.usage_limit:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' USAGE LIMIT REACHED ({coupon.times_used}/{coupon.usage_limit}).")
            raise serializers.ValidationError(f"Promo code '{coupon.code}' usage limit has been reached.")

        subtotal = data.get('subtotal') or 0
        min_sub = coupon.min_subtotal or 0
        if subtotal < min_sub:
            logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' MIN ORDER NOT MET (Subtotal Rs.{subtotal} < Min Rs.{min_sub}).")
            raise serializers.ValidationError(f"Minimum subtotal of Rs. {min_sub:.0f} required to use promo code '{coupon.code}'.")

        # Resolve restaurant_id scope flexible matching (int ID vs slug vs brand name string)
        raw_rest = data.get('restaurant_id')
        req_rest_id = None
        if raw_rest is not None and str(raw_rest).strip():
            rest_str = str(raw_rest).strip()
            if rest_str.isdigit():
                req_rest_id = int(rest_str)
            else:
                from restaurants.models import Restaurant
                rest_obj = Restaurant.objects.filter(slug__iexact=rest_str).first()
                if not rest_obj:
                    rest_obj = Restaurant.objects.filter(name__iexact=rest_str).first()
                if rest_obj:
                    req_rest_id = rest_obj.id

        if coupon.restaurant_id:
            if req_rest_id is None or coupon.restaurant_id != req_rest_id:
                restaurant_name = coupon.restaurant.name if coupon.restaurant else "another brand"
                logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' SCOPE MISMATCH (Coupon Rest ID #{coupon.restaurant_id} vs Request Rest ID #{req_rest_id}).")
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is only valid for {restaurant_name}.")

        # Resolve branch_id scope flexible matching
        raw_branch = data.get('branch_id')
        req_branch_id = None
        if raw_branch is not None and str(raw_branch).strip():
            branch_str = str(raw_branch).strip()
            if branch_str.isdigit():
                req_branch_id = int(branch_str)
            else:
                from restaurants.models import Branch
                branch_obj = Branch.objects.filter(name__iexact=branch_str).first()
                if branch_obj:
                    req_branch_id = branch_obj.id

        if coupon.branch_id:
            if req_branch_id is None or coupon.branch_id != req_branch_id:
                branch_name = coupon.branch.name if coupon.branch else "another branch"
                logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' BRANCH MISMATCH (Coupon Branch ID #{coupon.branch_id} vs Request Branch ID #{req_branch_id}).")
                raise serializers.ValidationError(f"Promo code '{coupon.code}' is only valid for branch '{branch_name}'.")

        raw_order_type = str(data.get('order_type') or '').strip().upper()
        if getattr(coupon, 'is_dine_in_only', False) and raw_order_type and raw_order_type != 'DINE_IN':
            raise serializers.ValidationError(f"Promo code '{coupon.code}' is valid for Dine-In orders only.")

        request = self.context.get('request')
        from .models import CouponUsage
        from django.db.models import Q

        # Check authenticated user usage
        if request and request.user and request.user.is_authenticated:
            user_count = CouponUsage.objects.filter(coupon=coupon, user=request.user).count()
            if user_count >= coupon.per_user_limit:
                logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' PER-USER LIMIT REACHED for user #{request.user.id}.")
                raise serializers.ValidationError(f"You have already used promo code '{coupon.code}' the maximum allowed times.")

        # Check phone number usage across guest orders, customer orders, and profile phone
        phone_input = data.get('phone') or data.get('guest_phone')
        if not phone_input and request and request.user and getattr(request.user, 'phone', None):
            phone_input = request.user.phone

        if phone_input:
            phone_str = str(phone_input).strip()
            phone_count = CouponUsage.objects.filter(
                coupon=coupon
            ).filter(
                Q(order__guest_phone=phone_str) | Q(order__user__phone=phone_str) | Q(user__phone=phone_str)
            ).distinct().count()

            if phone_count >= coupon.per_user_limit:
                logger.warning(f"[PROMO VALIDATION FAILED] Code '{coupon.code}' PER-PHONE LIMIT REACHED for phone '{phone_str}'.")
                raise serializers.ValidationError(f"This phone number has already used promo code '{coupon.code}' the maximum allowed times.")
            
        return data

class CouponSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = Coupon
        fields = [
            'id', 'code', 'discount_type', 'discount_value', 'min_subtotal', 'max_discount',
            'restaurant', 'restaurant_name', 'branch', 'branch_name', 'is_dine_in_only',
            'valid_from', 'valid_to', 'usage_limit', 'times_used', 'per_user_limit',
            'is_active', 'created_at'
        ]

    def to_internal_value(self, data):
        data_copy = data.copy() if hasattr(data, 'copy') else dict(data)
        if 'discount_type' in data_copy and isinstance(data_copy['discount_type'], str):
            data_copy['discount_type'] = data_copy['discount_type'].lower()
        if 'code' in data_copy and isinstance(data_copy['code'], str):
            data_copy['code'] = data_copy['code'].upper().strip()
        for date_field, time_suffix in (('valid_from', '00:00:00+05:00'), ('valid_to', '23:59:59+05:00')):
            raw_val = data_copy.get(date_field)
            if isinstance(raw_val, str):
                trimmed = raw_val.strip()
                if re.fullmatch(r'\d{4}-\d{2}-\d{2}', trimmed):
                    data_copy[date_field] = f'{trimmed}T{time_suffix}'
        return super().to_internal_value(data_copy)

    def validate(self, data):
        discount_type = data.get('discount_type') or getattr(self.instance, 'discount_type', None)
        discount_value = data.get('discount_value', getattr(self.instance, 'discount_value', None))
        if discount_value is not None:
            if discount_value <= 0:
                raise serializers.ValidationError({"discount_value": "Discount value must be greater than 0."})
            if discount_type == 'percentage' and discount_value > 90:
                raise serializers.ValidationError({"discount_value": "Percentage discount cannot exceed 90%."})

        min_subtotal = data.get('min_subtotal', getattr(self.instance, 'min_subtotal', None))
        if min_subtotal is not None and min_subtotal < 0:
            raise serializers.ValidationError({"min_subtotal": "Minimum subtotal cannot be negative."})

        if 'usage_limit' in data or self.instance is None:
            usage_limit = data.get('usage_limit', getattr(self.instance, 'usage_limit', None))
            if usage_limit is not None and usage_limit < 0:
                raise serializers.ValidationError({"usage_limit": "Usage limit cannot be negative (use 0 for unlimited)."})

        if 'per_user_limit' in data or self.instance is None:
            per_user_limit = data.get('per_user_limit', getattr(self.instance, 'per_user_limit', None))
            if per_user_limit is not None and per_user_limit < 1:
                raise serializers.ValidationError({"per_user_limit": "Per-user limit must be at least 1."})

        if 'max_discount' in data or self.instance is None:
            max_discount = data.get('max_discount', getattr(self.instance, 'max_discount', None))
            if max_discount is not None and max_discount < 0:
                raise serializers.ValidationError({"max_discount": "Max discount cannot be negative."})

        valid_from = data.get('valid_from', getattr(self.instance, 'valid_from', None))
        valid_to = data.get('valid_to', getattr(self.instance, 'valid_to', None))
        if valid_from and valid_to and valid_to < valid_from:
            raise serializers.ValidationError({"valid_to": "Expiration date must be after start date."})

        target_rest = data.get('restaurant', getattr(self.instance, 'restaurant', None))
        request = self.context.get('request')
        if not target_rest and request and request.user and not request.user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            target_rest = get_managed_restaurant(request.user)
        branch = data.get('branch', getattr(self.instance, 'branch', None))
        if branch and target_rest and branch.restaurant_id != target_rest.id:
            raise serializers.ValidationError({"branch": "Selected branch does not belong to the target restaurant."})

        return data


class FlashDealSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_slug = serializers.CharField(source='restaurant.slug', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    is_currently_active = serializers.SerializerMethodField()
    current_redemptions = serializers.SerializerMethodField()
    redemptions_left = serializers.SerializerMethodField()
    window_ends_at = serializers.SerializerMethodField()
    discount_display_text = serializers.SerializerMethodField()
    categories_details = serializers.SerializerMethodField()
    menu_items_details = serializers.SerializerMethodField()

    class Meta:
        model = FlashDeal
        fields = [
            'id', 'title', 'description', 'deal_type', 'discount_value', 'max_discount', 'min_subtotal',
            'restaurant', 'restaurant_name', 'restaurant_slug', 'branch', 'branch_name', 'order_mode',
            'item_scope_type', 'categories', 'categories_details', 'menu_items', 'menu_items_details',
            'timing_type', 'start_time', 'end_time', 'daily_start_time', 'daily_end_time', 'active_days',
            'valid_from', 'valid_until', 'timezone', 'max_orders', 'orders_used', 'current_redemptions',
            'redemptions_left', 'redemption_reset_frequency', 'priority', 'image', 'is_active',
            'is_currently_active', 'window_ends_at', 'discount_display_text', 'created_at'
        ]

    def validate(self, data):
        deal_type = data.get('deal_type') or getattr(self.instance, 'deal_type', None)
        discount_value = data.get('discount_value', getattr(self.instance, 'discount_value', None))
        if discount_value is not None:
            if discount_value <= 0 and deal_type != 'bogo':
                raise serializers.ValidationError({"discount_value": "Discount value must be greater than 0."})
            if deal_type == 'percentage' and discount_value > 100:
                raise serializers.ValidationError({"discount_value": "Percentage discount cannot exceed 100%."})

        min_subtotal = data.get('min_subtotal', getattr(self.instance, 'min_subtotal', None))
        if min_subtotal is not None and min_subtotal < 0:
            raise serializers.ValidationError({"min_subtotal": "Minimum subtotal cannot be negative."})

        start_time = data.get('start_time', getattr(self.instance, 'start_time', None))
        end_time = data.get('end_time', getattr(self.instance, 'end_time', None))
        if start_time and end_time and end_time <= start_time:
            raise serializers.ValidationError({"end_time": "End time must be after start time."})

        valid_from = data.get('valid_from', getattr(self.instance, 'valid_from', None))
        valid_until = data.get('valid_until', getattr(self.instance, 'valid_until', None))
        if valid_from and valid_until and valid_until < valid_from:
            raise serializers.ValidationError({"valid_until": "Valid until must be on or after valid from date."})

        request = self.context.get('request')
        if request and getattr(request, 'user', None) and not request.user.is_superuser:
            from config.admin_utils import get_managed_restaurant, get_managed_branch
            managed_rest = get_managed_restaurant(request.user)
            if not managed_rest:
                managed_branch = get_managed_branch(request.user)
                if managed_branch:
                    managed_rest = managed_branch.restaurant
            if not managed_rest:
                raise serializers.ValidationError({"restaurant": "You do not manage any restaurant."})
            supplied_rest = data.get('restaurant')
            if supplied_rest is not None and supplied_rest.id != managed_rest.id:
                raise serializers.ValidationError({"restaurant": "You cannot create or modify deals for another restaurant."})
            if self.instance and self.instance.restaurant_id and self.instance.restaurant_id != managed_rest.id:
                raise serializers.ValidationError({"restaurant": "You cannot modify deals belonging to another restaurant."})
            target_rest = managed_rest
            data['restaurant'] = managed_rest
        else:
            target_rest = data.get('restaurant', getattr(self.instance, 'restaurant', None))

        branch = data.get('branch', getattr(self.instance, 'branch', None))
        if branch and target_rest and branch.restaurant_id != target_rest.id:
            raise serializers.ValidationError({"branch": "Selected branch does not belong to the target restaurant."})

        if target_rest:
            categories = data.get('categories', None)
            if categories is not None:
                for cat in categories:
                    if cat.restaurant_id != target_rest.id:
                        raise serializers.ValidationError({"categories": f"Category '{cat.name}' belongs to another restaurant."})
            menu_items = data.get('menu_items', None)
            if menu_items is not None:
                for mi in menu_items:
                    if mi.category and mi.category.restaurant_id != target_rest.id:
                        raise serializers.ValidationError({"menu_items": f"Menu item '{mi.name}' belongs to another restaurant."})

        return data

    def get_is_currently_active(self, obj):
        return obj.is_currently_active()

    def get_current_redemptions(self, obj):
        return obj.current_redemption_count()

    def get_redemptions_left(self, obj):
        if obj.max_orders > 0:
            return max(0, obj.max_orders - obj.current_redemption_count())
        return None

    def get_window_ends_at(self, obj):
        from .deal_engine import compute_window_ends_at
        return compute_window_ends_at(obj)

    def get_discount_display_text(self, obj):
        if obj.deal_type == 'percentage':
            cap_text = f" (Max Rs. {int(obj.max_discount)})" if obj.max_discount else ""
            return f"{int(obj.discount_value)}% OFF{cap_text}"
        elif obj.deal_type == 'flat':
            return f"Flat Rs. {int(obj.discount_value)} OFF"
        elif obj.deal_type == 'bogo':
            return "Buy 1 Get 1 Free"
        return f"{obj.title}"

    def get_categories_details(self, obj):
        return [{'id': c.id, 'name': c.name} for c in obj.categories.all()]

    def get_menu_items_details(self, obj):
        return [
            {
                'id': item.id,
                'name': item.name,
                'price': float(item.price),
                'category_name': item.category.name if item.category else ''
            }
            for item in obj.menu_items.all()
        ]

