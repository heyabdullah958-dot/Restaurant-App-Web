from rest_framework import views, generics, permissions
from rest_framework.response import Response
from django.utils import timezone
from .models import Coupon, FlashDeal
from .serializers import CouponValidateSerializer, CouponSerializer, FlashDealSerializer

class CouponValidateView(views.APIView):
    permission_classes = [permissions.AllowAny]
    
    def post(self, request, *args, **kwargs):
        serializer = CouponValidateSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        
        code = serializer.validated_data['code']
        subtotal = serializer.validated_data['subtotal']
        coupon = Coupon.objects.get(code__iexact=code)
        
        discount = 0
        if coupon.discount_type == 'percentage':
            discount = subtotal * (coupon.discount_value / 100)
            if coupon.max_discount:
                discount = min(discount, coupon.max_discount)
        else:
            discount = coupon.discount_value
            
        discount = min(discount, subtotal)
        
        return Response({
            'valid': True,
            'code': coupon.code,
            'discount': float(discount),
            'discount_type': coupon.discount_type,
            'discount_value': float(coupon.discount_value),
            'min_subtotal': float(coupon.min_subtotal or 0.0),
            'max_discount': float(coupon.max_discount) if coupon.max_discount else None,
        })

class CouponListCreateView(generics.ListCreateAPIView):
    serializer_class = CouponSerializer
    permission_classes = [permissions.IsAdminUser]

    def get_queryset(self):
        user = self.request.user
        qs = Coupon.objects.all().order_by('-created_at')
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                return Coupon.objects.none()
            qs = qs.filter(restaurant=managed_restaurant)

        restaurant_id = self.request.query_params.get('restaurant_id')
        branch_id = self.request.query_params.get('branch_id')
        if restaurant_id:
            qs = qs.filter(restaurant_id=restaurant_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            from rest_framework.exceptions import PermissionDenied
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                raise PermissionDenied("You do not manage any restaurant.")
            serializer.save(restaurant=managed_restaurant)
        else:
            serializer.save()

class CouponDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = [permissions.IsAdminUser]
    serializer_class = CouponSerializer

    def get_queryset(self):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                return Coupon.objects.none()
            return Coupon.objects.filter(restaurant=managed_restaurant)
        return Coupon.objects.all()

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            from rest_framework.exceptions import ValidationError
            managed_restaurant = get_managed_restaurant(user)
            restaurant = serializer.validated_data.get('restaurant')
            if restaurant and restaurant != managed_restaurant:
                raise ValidationError("You cannot reassign this coupon to another restaurant.")
            serializer.save(restaurant=managed_restaurant)
        else:
            serializer.save()

class ActiveCouponsView(generics.ListAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = CouponSerializer
    
    def get_queryset(self):
        now = timezone.now()
        qs = Coupon.objects.filter(is_active=True, valid_from__lte=now, valid_to__gte=now)
        restaurant_id = self.request.query_params.get('restaurant_id')
        branch_id = self.request.query_params.get('branch_id')
        if restaurant_id:
            from django.db.models import Q
            qs = qs.filter(Q(restaurant_id=restaurant_id) | Q(restaurant__isnull=True))
        if branch_id:
            from django.db.models import Q
            qs = qs.filter(Q(branch_id=branch_id) | Q(branch__isnull=True))
        return qs

class FlashDealListCreateView(generics.ListCreateAPIView):
    serializer_class = FlashDealSerializer

    def get_permissions(self):
        if self.request.method == 'GET':
            return [permissions.AllowAny()]
        return [permissions.IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        qs = FlashDeal.objects.all().prefetch_related('categories', 'menu_items').order_by('-created_at')
        if user and user.is_authenticated and not user.is_superuser and user.is_staff:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                return FlashDeal.objects.none()
            qs = qs.filter(restaurant=managed_restaurant)

        restaurant_id = self.request.query_params.get('restaurant_id')
        branch_id = self.request.query_params.get('branch_id')
        order_mode = self.request.query_params.get('order_mode')
        
        if restaurant_id:
            qs = qs.filter(restaurant_id=restaurant_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if order_mode:
            mode_upper = order_mode.upper()
            if mode_upper in ('PICKUP', 'TAKEAWAY'):
                qs = qs.filter(order_mode__in=['PICKUP', 'TAKEAWAY', 'ALL'])
            else:
                qs = qs.filter(order_mode__in=[mode_upper, 'ALL'])
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            from rest_framework.exceptions import PermissionDenied
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                raise PermissionDenied("You do not manage any restaurant.")
            serializer.save(restaurant=managed_restaurant)
        else:
            serializer.save()


class ActiveFlashDealsView(generics.ListAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = FlashDealSerializer
    
    def get_queryset(self):
        restaurant_id = self.request.query_params.get('restaurant_id')
        branch_id = self.request.query_params.get('branch_id')
        order_mode = self.request.query_params.get('order_mode')
        is_dine_in_only = self.request.query_params.get('is_dine_in_only')

        qs = FlashDeal.objects.filter(is_active=True).prefetch_related('categories', 'menu_items').order_by('-priority', '-created_at')

        if restaurant_id:
            from django.db.models import Q
            qs = qs.filter(Q(restaurant_id=restaurant_id) | Q(restaurant__isnull=True))
        if branch_id:
            from django.db.models import Q
            qs = qs.filter(Q(branch_id=branch_id) | Q(branch__isnull=True))

        if order_mode:
            mode_upper = order_mode.upper()
            if mode_upper in ('PICKUP', 'TAKEAWAY'):
                qs = qs.filter(order_mode__in=['PICKUP', 'TAKEAWAY', 'ALL'])
            else:
                qs = qs.filter(order_mode__in=[mode_upper, 'ALL'])
        elif is_dine_in_only is not None:
            if is_dine_in_only.lower() in ['true', '1']:
                qs = qs.filter(order_mode='DINE_IN')
            elif is_dine_in_only.lower() in ['false', '0']:
                qs = qs.filter(order_mode__in=['ALL', 'DELIVERY', 'PICKUP', 'TAKEAWAY'])

        # Filter in Python for exact timezone/midnight-rollover/redemption active check
        active_deals = [d for d in qs if d.is_currently_active()]
        return active_deals


class FlashDealDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = FlashDealSerializer

    def get_permissions(self):
        if self.request.method == 'GET':
            return [permissions.AllowAny()]
        return [permissions.IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        if user and user.is_authenticated and not user.is_superuser and user.is_staff:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                return FlashDeal.objects.none()
            return FlashDeal.objects.filter(restaurant=managed_restaurant).prefetch_related('categories', 'menu_items')
        return FlashDeal.objects.all().prefetch_related('categories', 'menu_items')

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            from rest_framework.exceptions import ValidationError
            managed_restaurant = get_managed_restaurant(user)
            restaurant = serializer.validated_data.get('restaurant')
            if restaurant and restaurant != managed_restaurant:
                raise ValidationError("You cannot reassign this deal to another restaurant.")
            serializer.save(restaurant=managed_restaurant)
        else:
            serializer.save()



