from rest_framework import serializers
from .models import Restaurant, MenuCategory, MenuItem, Branch, BranchRider, RestaurantReview, RestaurantMediaPost


def build_absolute_image_url(image_field, context):
    """
    Return a proper absolute URL for an ImageField.
    - If Cloudinary: image_field.url is already absolute (https://res.cloudinary.com/...)
    - If local media: use request to build absolute URL
    - If None: return None
    """
    if not image_field:
        return None
    
    name = getattr(image_field, 'name', '')
    if name and (name.startswith('http://') or name.startswith('https://')):
        return name

    url = getattr(image_field, 'url', '')
    # Already absolute (Cloudinary, S3, etc.)
    if url.startswith('http://') or url.startswith('https://'):
        return url
    # Relative path — make absolute using request context
    request = context.get('request') if context else None
    if request:
        return request.build_absolute_uri(url)
    
    # Fallback to backend domain if request context is not available
    from django.conf import settings
    backend_url = getattr(settings, 'BACKEND_URL', 'https://restaurant-app-web.onrender.com')
    if settings.DEBUG:
        backend_url = getattr(settings, 'BACKEND_URL', 'http://127.0.0.1:8000')
    
    if url.startswith('/') and backend_url.endswith('/'):
        return backend_url + url[1:]
    elif not url.startswith('/') and not backend_url.endswith('/'):
        return backend_url + '/' + url
    return backend_url + url


class MenuItemSerializer(serializers.ModelSerializer):
    # GET requests ke liye absolute URL return karta hai
    image_url = serializers.SerializerMethodField(read_only=True)
    # POST/PATCH ke liye writable ImageField
    image = serializers.ImageField(required=False, allow_null=True)
    is_available = serializers.SerializerMethodField()

    active_flash_deal = serializers.SerializerMethodField()

    branch_availability_map = serializers.SerializerMethodField()
    other_available_branches = serializers.SerializerMethodField()

    class Meta:
        model = MenuItem
        fields = ('id', 'category', 'name', 'description', 'price', 'image', 'image_url',
                  'is_available', 'is_featured', 'preparation_time', 'options', 'active_flash_deal',
                  'branch_availability_map', 'other_available_branches')

    def get_image_url(self, obj):
        return build_absolute_image_url(obj.image, self.context)

    def get_is_available(self, obj):
        if not obj.is_available:
            return False
        request = self.context.get('request') if self.context else None
        branch_id = None
        if self.context and self.context.get('branch_id'):
            branch_id = self.context.get('branch_id')
        elif request:
            branch_id = request.query_params.get('branch_id') or request.query_params.get('branch')
            
        if branch_id:
            val = str(branch_id).strip()
            if val.isascii() and val.isdigit():
                bid = int(val)
                # Use context map if available
                overrides = self.context.get('branch_overrides_map')
                if overrides is not None:
                    override_val = overrides.get((bid, obj.id))
                    if override_val is not None:
                        return override_val
                else:
                    from .models import BranchMenuItemAvailability
                    # Verify branch belongs to this item's restaurant
                    branches = self.context.get('restaurant_branches')
                    if branches is not None:
                        if not any(b.id == bid for b in branches):
                            first_branch = next((b for b in branches if b.is_active), None) or (branches[0] if branches else None)
                            bid = first_branch.id if first_branch else bid
                    else:
                        if not obj.category.restaurant.branches.filter(id=bid).exists():
                            first_branch = obj.category.restaurant.branches.filter(is_active=True).first()
                            bid = first_branch.id if first_branch else bid
                    override = BranchMenuItemAvailability.objects.filter(branch_id=bid, menu_item=obj).first()
                    if override:
                        return override.is_available
            else:
                from django.db.models import Q
                from .models import BranchMenuItemAvailability
                override = BranchMenuItemAvailability.objects.filter(
                    Q(branch__slug__iexact=val) | Q(branch__name__iexact=val),
                    menu_item=obj
                ).first()
                if override:
                    return override.is_available
        return obj.is_available

    def get_active_flash_deal(self, obj):
        try:
            from promotions.deal_engine import resolve_active_deal_for_item
            request = self.context.get('request') if self.context else None
            order_mode = 'ALL'
            branch_id = None
            if request:
                order_mode = request.query_params.get('order_mode', 'ALL')
                branch_id = request.query_params.get('branch_id') or request.query_params.get('branch')
            if not branch_id and self.context:
                branch_id = self.context.get('branch_id')
            
            preloaded_deals = self.context.get('active_deals')
            return resolve_active_deal_for_item(obj, order_mode=order_mode, branch_id=branch_id, preloaded_deals=preloaded_deals)
        except Exception:
            return None

    def get_branch_availability_map(self, obj):
        res = {}
        overrides = self.context.get('branch_overrides_map')
        branches = self.context.get('restaurant_branches')
        if branches is None:
            branches = obj.category.restaurant.branches.all()
        for branch in branches:
            if overrides is not None:
                val = overrides.get((branch.id, obj.id))
                res[str(branch.id)] = val if val is not None else obj.is_available
            else:
                from .models import BranchMenuItemAvailability
                override = BranchMenuItemAvailability.objects.filter(branch_id=branch.id, menu_item=obj).first()
                res[str(branch.id)] = override.is_available if override else obj.is_available
        return res

    def get_other_available_branches(self, obj):
        is_avail = self.get_is_available(obj)
        if is_avail:
            return []
            
        res = []
        overrides = self.context.get('branch_overrides_map')
        branches = self.context.get('restaurant_branches')
        if branches is None:
            branches = obj.category.restaurant.branches.all()
        for branch in branches:
            if not branch.is_active:
                continue
            
            b_avail = obj.is_available
            if overrides is not None:
                val = overrides.get((branch.id, obj.id))
                if val is not None:
                    b_avail = val
            else:
                from .models import BranchMenuItemAvailability
                override = BranchMenuItemAvailability.objects.filter(branch_id=branch.id, menu_item=obj).first()
                if override:
                    b_avail = override.is_available
                    
            if b_avail:
                res.append({'id': branch.id, 'name': branch.name})
        return res


class MenuCategorySerializer(serializers.ModelSerializer):
    items = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = ('id', 'restaurant', 'name', 'icon', 'order', 'is_active', 'items')

    def get_items(self, obj):
        # Return all items with their is_available status so frontend apps can render out-of-stock badges
        all_items = obj.items.all()
        return MenuItemSerializer(all_items, many=True, context=self.context).data


class AdminMenuCategorySerializer(serializers.ModelSerializer):
    """Admin ke liye — ALL items (available + unavailable dono)"""
    items = serializers.SerializerMethodField()

    class Meta:
        model = MenuCategory
        fields = ('id', 'restaurant', 'name', 'icon', 'order', 'is_active', 'items')

    def get_items(self, obj):
        # NO is_available filter — admin ko sab items dikhne chahiye
        all_items = obj.items.all()
        return MenuItemSerializer(all_items, many=True, context=self.context).data


class AbsoluteImageField(serializers.ImageField):
    def to_representation(self, value):
        # FIX 2B: Guard against Cloudinary SDK errors (misconfigured credentials,
        # deleted asset, no .url property) which would raise 500 instead of returning None.
        if not value:
            return None
        try:
            return build_absolute_image_url(value, self.context)
        except Exception:
            return None


class BranchSerializer(serializers.ModelSerializer):
    restaurant_id = serializers.ReadOnlyField(source='restaurant.id')
    restaurant_name = serializers.ReadOnlyField(source='restaurant.name')
    is_currently_open = serializers.SerializerMethodField()

    class Meta:
        model = Branch
        fields = (
            'id', 'restaurant', 'restaurant_id', 'restaurant_name',
            'name', 'address', 'phone', 'is_active', 'is_dine_in_enabled',
            'area_keywords', 'latitude', 'longitude', 'delivery_radius_km',
            'is_currently_open',
        )

    def get_is_currently_open(self, obj):
        restaurant = obj.restaurant
        if getattr(restaurant, 'is_force_closed', False) or not getattr(restaurant, 'is_active', True) or not obj.is_active:
            return False
        opens_at = getattr(restaurant, 'opens_at', None)
        closes_at = getattr(restaurant, 'closes_at', None)
        if not opens_at or not closes_at:
            return True
        from django.utils import timezone
        now_time = timezone.localtime().time()
        if opens_at <= closes_at:
            return opens_at <= now_time <= closes_at
        return now_time >= opens_at or now_time <= closes_at


class BranchRiderSerializer(serializers.ModelSerializer):
    branch_name = serializers.ReadOnlyField(source='branch.name')
    restaurant_id = serializers.ReadOnlyField(source='branch.restaurant.id')
    restaurant_name = serializers.ReadOnlyField(source='branch.restaurant.name')
    restaurant_slug = serializers.ReadOnlyField(source='branch.restaurant.slug')
    is_cross_branch = serializers.SerializerMethodField()
    is_cross_brand = serializers.SerializerMethodField()

    class Meta:
        model = BranchRider
        fields = ('id', 'branch', 'branch_name', 'restaurant_id', 'restaurant_name', 'restaurant_slug', 'name', 'phone', 'vehicle_type', 'status', 'is_active', 'is_cross_branch', 'is_cross_brand', 'created_at')
        validators = [
            serializers.UniqueTogetherValidator(
                queryset=BranchRider.objects.all(),
                fields=['branch', 'phone'],
                message="A rider with this phone number already exists for this branch."
            )
        ]

    def get_is_cross_branch(self, obj):
        try:
            request = self.context.get('request')
            if not request:
                return getattr(obj, '_is_cross_branch', False)
            target_branch = request.query_params.get('branch_id')
            if not target_branch:
                return getattr(obj, '_is_cross_branch', False)
            
            target_str = str(target_branch).lower().strip()
            b_id = str(obj.branch_id) if obj.branch_id is not None else ''
            b_slug = str(obj.branch.slug).lower() if (obj.branch and getattr(obj.branch, 'slug', None)) else ''
            b_name = str(obj.branch.name).lower() if (obj.branch and getattr(obj.branch, 'name', None)) else ''
            
            is_match = (target_str == b_id or target_str == b_slug or target_str == b_name)
            return not is_match
        except Exception:
            return False

    def get_is_cross_brand(self, obj):
        try:
            request = self.context.get('request')
            if not request:
                return getattr(obj, '_is_cross_brand', False)
            target_rest = request.query_params.get('restaurant_id')
            if not target_rest and request.query_params.get('branch_id'):
                target_branch = str(request.query_params.get('branch_id')).strip()
                if target_branch.isascii() and target_branch.isdigit():
                    from restaurants.models import Branch
                    b = Branch.objects.filter(id=int(target_branch)).first()
                    if b:
                        target_rest = b.restaurant_id
            if not target_rest:
                return getattr(obj, '_is_cross_brand', False)

            target_str = str(target_rest).lower().strip()
            r_id = str(obj.branch.restaurant_id) if (obj.branch and getattr(obj.branch, 'restaurant_id', None)) else ''
            r_slug = str(obj.branch.restaurant.slug).lower() if (obj.branch and getattr(obj.branch, 'restaurant', None) and getattr(obj.branch.restaurant, 'slug', None)) else ''
            r_name = str(obj.branch.restaurant.name).lower() if (obj.branch and getattr(obj.branch, 'restaurant', None) and getattr(obj.branch.restaurant, 'name', None)) else ''

            is_match = (target_str == r_id or target_str == r_slug or target_str == r_name)
            return not is_match
        except Exception:
            return False

    def validate_phone(self, value):
        import re
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Phone number cannot be blank.")
        compact = re.sub(r'[\s\-()]', '', cleaned)
        is_pk_mobile = bool(re.match(r'^(\+92|92|0)3\d{9}$', compact))
        is_pk_landline = bool(re.match(r'^(\+92|92|0)[1-9]\d{8,9}$', compact))
        if not (is_pk_mobile or is_pk_landline):
            raise serializers.ValidationError(
                "Please enter a valid 11-digit Pakistani mobile number (e.g. 03001234567 or +923001234567)."
            )
        return cleaned


class RestaurantSerializer(serializers.ModelSerializer):
    logo = AbsoluteImageField(required=False, allow_null=True)
    cover_image = AbsoluteImageField(required=False, allow_null=True)
    banner_image = AbsoluteImageField(required=False, allow_null=True)
    branches = BranchSerializer(many=True, read_only=True)
    is_open = serializers.BooleanField(read_only=True)
    is_currently_open = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = (
            'id', 'name', 'slug', 'cuisine_type', 'logo', 'cover_image', 'banner_image',
            'description', 'address', 'city', 'phone', 'is_active', 'is_force_closed', 'is_dine_in_enabled', 'is_open', 'is_currently_open',
            'is_featured', 'opens_at', 'closes_at', 'delivery_time_min', 'delivery_time_max',
            'min_order_amount', 'delivery_fee', 'rating', 'total_reviews',
            'loyalty_points_ratio', 'branches'
        )

    def get_is_currently_open(self, obj):
        if getattr(obj, 'is_force_closed', False) or not getattr(obj, 'is_active', True):
            return False
        opens_at = getattr(obj, 'opens_at', None)
        closes_at = getattr(obj, 'closes_at', None)
        if not opens_at or not closes_at:
            return True
        from django.utils import timezone
        now_time = timezone.localtime().time()
        if opens_at <= closes_at:
            return opens_at <= now_time <= closes_at
        return now_time >= opens_at or now_time <= closes_at


class RestaurantDetailSerializer(serializers.ModelSerializer):
    logo = AbsoluteImageField(required=False, allow_null=True)
    cover_image = AbsoluteImageField(required=False, allow_null=True)
    banner_image = AbsoluteImageField(required=False, allow_null=True)
    categories = serializers.SerializerMethodField()
    branches = BranchSerializer(many=True, read_only=True)
    is_open = serializers.BooleanField(read_only=True)
    is_currently_open = serializers.SerializerMethodField()

    class Meta:
        model = Restaurant
        fields = (
            'id', 'name', 'slug', 'cuisine_type', 'logo', 'cover_image', 'banner_image',
            'description', 'address', 'city', 'phone', 'is_active', 'is_force_closed', 'is_open', 'is_currently_open',
            'is_featured', 'opens_at', 'closes_at', 'delivery_time_min', 'delivery_time_max',
            'min_order_amount', 'delivery_fee', 'rating', 'total_reviews',
            'loyalty_points_ratio', 'branches', 'categories'
        )

    def get_is_currently_open(self, obj):
        if getattr(obj, 'is_force_closed', False) or not getattr(obj, 'is_active', True):
            return False
        opens_at = getattr(obj, 'opens_at', None)
        closes_at = getattr(obj, 'closes_at', None)
        if not opens_at or not closes_at:
            return True
        from django.utils import timezone
        now_time = timezone.localtime().time()
        if opens_at <= closes_at:
            return opens_at <= now_time <= closes_at
        return now_time >= opens_at or now_time <= closes_at

    def get_categories(self, obj):
        # Use prefetched categories to avoid extra database query
        all_cats = obj.categories.all()
        active_cats = [cat for cat in all_cats if cat.is_active]
        active_cats.sort(key=lambda c: (c.order, c.name))

        ctx = dict(self.context) if self.context else {}
        
        from .models import BranchMenuItemAvailability
        all_overrides = BranchMenuItemAvailability.objects.filter(branch__restaurant=obj).values('branch_id', 'menu_item_id', 'is_available')
        ctx['branch_overrides_map'] = {(ov['branch_id'], ov['menu_item_id']): ov['is_available'] for ov in all_overrides}
        
        ctx['restaurant_branches'] = list(obj.branches.all())
        
        from promotions.models import FlashDeal
        ctx['active_deals'] = list(FlashDeal.objects.filter(is_active=True).prefetch_related('categories', 'menu_items'))
        
        request = ctx.get('request')
        req_branch = ctx.get('branch_id') or ((request.query_params.get('branch_id') or request.query_params.get('branch')) if request else None)
        
        valid_branch_id = None
        if req_branch:
            try:
                if obj.branches.filter(id=req_branch).exists():
                    valid_branch_id = req_branch
            except Exception:
                valid_branch_id = None

        if not valid_branch_id:
            first_branch = obj.branches.filter(is_active=True).first() or obj.branches.first()
            if first_branch:
                valid_branch_id = first_branch.id

        ctx['branch_id'] = valid_branch_id
        return MenuCategorySerializer(active_cats, many=True, context=ctx).data


class RestaurantReviewSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    restaurant_name = serializers.ReadOnlyField(source='restaurant.name')
    restaurant = serializers.PrimaryKeyRelatedField(
        queryset=Restaurant.objects.all(),
        required=False
    )

    class Meta:
        model = RestaurantReview
        fields = (
            'id', 'restaurant', 'restaurant_name', 'order', 'user', 'user_name',
            'rating', 'comment', 'created_at'
        )
        read_only_fields = ('id', 'user', 'created_at')

    def get_user_name(self, obj):
        if obj.user:
            return obj.user.get_full_name() or obj.user.username
        return 'Anonymous'

    def validate_rating(self, value):
        if value < 1 or value > 5:
            raise serializers.ValidationError("Rating must be between 1 and 5.")
        return value

    def validate(self, attrs):
        order = attrs.get('order') or (self.instance.order if self.instance else None)
        restaurant = attrs.get('restaurant') or (self.instance.restaurant if self.instance else None)

        if not restaurant and order and hasattr(order, 'restaurant'):
            attrs['restaurant'] = order.restaurant
            restaurant = order.restaurant

        if not restaurant:
            raise serializers.ValidationError({"restaurant": "This field is required."})

        return super().validate(attrs)


class RestaurantMediaPostSerializer(serializers.ModelSerializer):
    restaurant_name = serializers.CharField(source='restaurant.name', read_only=True)
    restaurant_logo = serializers.SerializerMethodField()
    branch_name = serializers.CharField(source='branch.name', read_only=True, default='')
    linked_item_details = serializers.SerializerMethodField()
    is_active = serializers.BooleanField(required=False, default=True)
    active_count_for_restaurant = serializers.SerializerMethodField()
    max_quota = serializers.IntegerField(default=10, read_only=True)

    class Meta:
        model = RestaurantMediaPost
        fields = (
            'id',
            'restaurant',
            'restaurant_name',
            'restaurant_logo',
            'branch',
            'branch_name',
            'title',
            'caption',
            'media_type',
            'media_url',
            'cloudinary_public_id',
            'thumbnail_url',
            'linked_menu_item',
            'linked_item_details',
            'is_active',
            'created_by',
            'created_at',
            'active_count_for_restaurant',
            'max_quota',
        )
        read_only_fields = (
            'id',
            'cloudinary_public_id',
            'created_by',
            'created_at',
            'active_count_for_restaurant',
            'max_quota'
        )

    def get_restaurant_logo(self, obj):
        if obj.restaurant and obj.restaurant.logo:
            return build_absolute_image_url(obj.restaurant.logo, self.context)
        return None

    def get_linked_item_details(self, obj):
        item = obj.linked_menu_item
        if not item:
            return None
        img_url = build_absolute_image_url(item.image, self.context)
        return {
            'id': item.id,
            'name': item.name,
            'price': float(item.price),
            'image': img_url,
            'is_available': item.is_available,
            'category_name': item.category.name if item.category else '',
        }

    def validate(self, attrs):
        from .media_service import validate_cloudinary_media_url

        media_url = attrs.get('media_url')
        if media_url:
            try:
                attrs['media_url'] = validate_cloudinary_media_url(media_url, field_label='media URL')
            except ValueError as exc:
                raise serializers.ValidationError({'media_url': str(exc)})

        thumbnail_url = attrs.get('thumbnail_url')
        if thumbnail_url:
            try:
                attrs['thumbnail_url'] = validate_cloudinary_media_url(thumbnail_url, field_label='thumbnail URL')
            except ValueError as exc:
                raise serializers.ValidationError({'thumbnail_url': str(exc)})

        restaurant = attrs.get('restaurant') or (self.instance.restaurant if self.instance else None)
        linked_item = attrs.get('linked_menu_item')
        if linked_item and restaurant:
            item_restaurant_id = getattr(linked_item.category, 'restaurant_id', None) if linked_item.category else None
            if item_restaurant_id and item_restaurant_id != restaurant.id:
                raise serializers.ValidationError({
                    'linked_menu_item': 'Selected menu item does not belong to this restaurant brand.'
                })
        return super().validate(attrs)

    def get_active_count_for_restaurant(self, obj):
        if not obj.restaurant_id:
            return 0
        active_map = self.context.get('active_count_map') if self.context else None
        if active_map is not None:
            return active_map.get(obj.restaurant_id, 0)
        if not hasattr(self, '_active_count_cache'):
            self._active_count_cache = {}
        if obj.restaurant_id not in self._active_count_cache:
            self._active_count_cache[obj.restaurant_id] = RestaurantMediaPost.objects.filter(
                restaurant_id=obj.restaurant_id,
                is_active=True,
            ).count()
        return self._active_count_cache[obj.restaurant_id]

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        from .media_service import build_cloudinary_video_thumbnail

        raw_thumb = str(ret.get('thumbnail_url') or '').strip()
        media_url = str(ret.get('media_url') or '').strip()
        media_type = str(ret.get('media_type') or 'VIDEO').upper()

        resolved_thumb = ''
        if raw_thumb and 'unsplash.com' not in raw_thumb.lower():
            if '/video/upload/' in raw_thumb and '/video/upload/so_0' not in raw_thumb:
                resolved_thumb = build_cloudinary_video_thumbnail(raw_thumb) or raw_thumb
            else:
                resolved_thumb = raw_thumb

        if not resolved_thumb:
            if media_type == 'VIDEO':
                resolved_thumb = build_cloudinary_video_thumbnail(media_url)
            elif media_type == 'IMAGE' and media_url:
                resolved_thumb = media_url

        if not resolved_thumb and getattr(instance, 'linked_menu_item', None) and getattr(instance.linked_menu_item, 'image', None):
            resolved_thumb = build_absolute_image_url(instance.linked_menu_item.image, self.context) or ''

        if not resolved_thumb and getattr(instance, 'restaurant', None) and getattr(instance.restaurant, 'logo', None):
            resolved_thumb = build_absolute_image_url(instance.restaurant.logo, self.context) or ''

        ret['thumbnail_url'] = resolved_thumb
        return ret


