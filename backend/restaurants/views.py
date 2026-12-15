from django.db.models import Q, Count
import logging
import hashlib
from rest_framework import generics, permissions, viewsets, status
from rest_framework.views import APIView
from rest_framework.response import Response
from config.permissions import IsReviewAuthorOrReadOnly, IsSuperUser
from .models import Restaurant, RestaurantReview, RestaurantMediaPost
from .serializers import (
    RestaurantSerializer, RestaurantDetailSerializer, MenuCategorySerializer,
    AdminMenuCategorySerializer, RestaurantReviewSerializer, RestaurantMediaPostSerializer
)

logger = logging.getLogger(__name__)


class RestaurantListView(generics.ListAPIView):
    """
    GET /api/restaurants/
    Lists all active restaurants. Optional filters: ?featured=true, ?city=Islamabad, ?cuisine=Desi
    BUG-07 FIX: Added select_related to prevent unnecessary joins.
    """
    serializer_class = RestaurantSerializer
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def get_queryset(self):
        # Always return all restaurants so offline restaurants remain visible across UI with is_active=False status
        queryset = Restaurant.objects.all().prefetch_related('branches')

        is_featured = self.request.query_params.get('featured')
        city = self.request.query_params.get('city')
        cuisine = self.request.query_params.get('cuisine')

        if is_featured:
            queryset = queryset.filter(is_featured=is_featured.lower() == 'true')
        if city:
            queryset = queryset.filter(city__iexact=city)
        if cuisine:
            queryset = queryset.filter(cuisine_type__icontains=cuisine)

        return queryset


class RestaurantDetailView(generics.RetrieveAPIView):
    """
    GET /api/restaurants/{slug_or_id}/
    BUG-07 FIX: prefetch_related('categories__items') reduces N+1 to 3 queries max.
    Supports both restaurant slug and numeric restaurant ID lookups.
    """
    queryset = Restaurant.objects.all().prefetch_related(
        'branches',
        'categories',
        'categories__items'
    )
    serializer_class = RestaurantDetailSerializer
    lookup_field = 'slug'
    permission_classes = [permissions.AllowAny]

    def get_object(self):
        slug_or_id = self.kwargs.get('slug')
        queryset = self.get_queryset()
        slug_str = str(slug_or_id).strip()
        if slug_str.isascii() and slug_str.isdigit():
            obj = queryset.filter(id=int(slug_str)).first()
            if obj:
                return obj
        obj = queryset.filter(slug__iexact=slug_or_id).first()
        if not obj:
            from django.http import Http404
            raise Http404(f"Restaurant '{slug_or_id}' not found")
        return obj


class RestaurantMenuView(generics.GenericAPIView):
    """
    GET /api/restaurants/{slug_or_id}/menu/
    BUG-07 FIX: prefetch_related on categories and items.
    Supports both restaurant slug and numeric restaurant ID lookups.
    """
    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        try:
            base_qs = Restaurant.objects.prefetch_related(
                'categories',
                'categories__items'
            )
            restaurant = None
            slug_str = str(slug).strip()
            if slug_str.isascii() and slug_str.isdigit():
                restaurant = base_qs.filter(id=int(slug_str)).first()
            if not restaurant:
                restaurant = base_qs.filter(slug__iexact=slug).first()

            if not restaurant:
                return Response({
                    'success': False,
                    'message': f'Restaurant "{slug}" not found'
                }, status=404)

            # Use prefetched categories to avoid extra DB query
            all_cats = list(restaurant.categories.all())
            categories = [cat for cat in all_cats if cat.is_active]
            categories.sort(key=lambda c: (c.order, c.name))
            
            # Admin/staff users get all items (including unavailable ones)
            ctx = {'request': request}
            
            from .models import BranchMenuItemAvailability
            all_overrides = BranchMenuItemAvailability.objects.filter(branch__restaurant=restaurant).values('branch_id', 'menu_item_id', 'is_available')
            ctx['branch_overrides_map'] = {(ov['branch_id'], ov['menu_item_id']): ov['is_available'] for ov in all_overrides}
            ctx['restaurant_branches'] = list(restaurant.branches.all())
            
            from promotions.models import FlashDeal
            ctx['active_deals'] = list(FlashDeal.objects.filter(is_active=True).prefetch_related('categories', 'menu_items'))

            req_branch = request.query_params.get('branch_id') or request.query_params.get('branch')
            valid_branch_id = None
            if req_branch:
                try:
                    if restaurant.branches.filter(id=req_branch).exists():
                        valid_branch_id = req_branch
                except Exception:
                    valid_branch_id = None

            if not valid_branch_id:
                first_branch = restaurant.branches.filter(is_active=True).first() or restaurant.branches.first()
                if first_branch:
                    valid_branch_id = first_branch.id

            ctx['branch_id'] = valid_branch_id
            if request.user and request.user.is_authenticated and request.user.is_staff:
                serializer = AdminMenuCategorySerializer(categories, many=True, context=ctx)
            else:
                serializer = MenuCategorySerializer(categories, many=True, context=ctx)
            return Response({
                'success': True,
                'data': serializer.data
            })
        except Exception as e:
            logger.error(f"Restaurant menu retrieval failed: {e}")
            from django.conf import settings
            msg = str(e) if settings.DEBUG else "An unexpected error occurred while loading the menu."
            return Response({
                'success': False,
                'message': msg
            }, status=500)


from rest_framework import viewsets
from .models import MenuCategory, MenuItem
from .serializers import MenuItemSerializer

class AdminRestaurantViewSet(viewsets.ModelViewSet):
    serializer_class = RestaurantSerializer
    permission_classes = [permissions.IsAdminUser]

    def get_permissions(self):
        if self.action in ['create', 'destroy']:
            return [IsSuperUser()]
        return [permissions.IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser:
            return Restaurant.objects.all()
        from config.admin_utils import get_managed_restaurant
        managed_restaurant = get_managed_restaurant(user)
        if managed_restaurant:
            return Restaurant.objects.filter(id=managed_restaurant.id)
        return Restaurant.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        if not (user and user.is_authenticated and user.is_superuser):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Only superusers can create restaurants.")
        serializer.save()

    def perform_update(self, serializer):
        user = self.request.user
        # Non-superusers (branch managers) cannot toggle is_force_closed or master is_active
        if not user.is_superuser:
            serializer.save(
                is_force_closed=serializer.instance.is_force_closed,
                is_active=serializer.instance.is_active
            )
        else:
            serializer.save()

    def perform_destroy(self, instance):
        user = self.request.user
        if not (user and user.is_authenticated and user.is_superuser):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Only superusers can delete restaurants.")
        instance.delete()

class AdminMenuCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = MenuCategorySerializer
    permission_classes = [permissions.IsAdminUser]

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser:
            return MenuCategory.objects.all()
        from config.admin_utils import get_managed_restaurant
        managed_restaurant = get_managed_restaurant(user)
        if managed_restaurant:
            return MenuCategory.objects.filter(restaurant=managed_restaurant)
        return MenuCategory.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            if not managed_restaurant:
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("You do not manage any restaurant.")
            serializer.save(restaurant=managed_restaurant)
        else:
            serializer.save()

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(user)
            restaurant = serializer.validated_data.get('restaurant')
            if restaurant and restaurant != managed_restaurant:
                from rest_framework.exceptions import ValidationError
                raise ValidationError("You cannot reassign this category to another restaurant.")
        serializer.save()

class AdminMenuItemViewSet(viewsets.ModelViewSet):
    serializer_class = MenuItemSerializer
    permission_classes = [permissions.IsAdminUser]

    def _get_managed_restaurant(self, user):
        from config.admin_utils import get_managed_restaurant, get_managed_branch
        managed_restaurant = get_managed_restaurant(user)
        if not managed_restaurant:
            managed_branch = get_managed_branch(user)
            if managed_branch:
                managed_restaurant = managed_branch.restaurant
        return managed_restaurant

    def check_permissions(self, request):
        super().check_permissions(request)
        user = request.user
        if user and user.is_authenticated and not user.is_superuser and not self._get_managed_restaurant(user):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You do not manage any restaurant.")

    def get_queryset(self):
        user = self.request.user
        if user.is_superuser:
            return MenuItem.objects.all()
        managed_restaurant = self._get_managed_restaurant(user)
        if managed_restaurant:
            return MenuItem.objects.filter(category__restaurant=managed_restaurant)
        return MenuItem.objects.none()

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from rest_framework.exceptions import PermissionDenied, ValidationError
            managed_restaurant = self._get_managed_restaurant(user)
            if not managed_restaurant:
                raise PermissionDenied("You do not manage any restaurant.")
            category = serializer.validated_data.get('category')
            if category and category.restaurant != managed_restaurant:
                raise ValidationError("You cannot add items to a category belonging to another restaurant.")
        serializer.save()

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from rest_framework.exceptions import PermissionDenied, ValidationError
            managed_restaurant = self._get_managed_restaurant(user)
            if not managed_restaurant:
                raise PermissionDenied("You do not manage any restaurant.")
            existing_category = getattr(serializer.instance, 'category', None)
            if not existing_category or existing_category.restaurant != managed_restaurant:
                raise PermissionDenied("You cannot modify items belonging to another restaurant.")
            category = serializer.validated_data.get('category')
            if category and category.restaurant != managed_restaurant:
                raise ValidationError("You cannot move items to a category belonging to another restaurant.")
        serializer.save()


from .models import Branch

class BranchListView(generics.ListAPIView):
    """
    GET /api/branches/
    Lists all branches for a specific restaurant with live is_active status.
    Requires ?restaurant_id=1, ?restaurant_slug=tandooristoppk, or ?all=true.
    If no filter is provided, returns empty list [] to prevent tenant leakage.
    """
    permission_classes = [permissions.AllowAny]
    pagination_class = None

    def get(self, request):
        restaurant_id = request.query_params.get('restaurant_id')
        restaurant_slug = request.query_params.get('restaurant_slug')
        show_all = request.query_params.get('all') in ('true', '1')

        qs = Branch.objects.all().select_related('restaurant')
        if restaurant_id:
            qs = qs.filter(restaurant_id=restaurant_id)
        elif restaurant_slug:
            qs = qs.filter(restaurant__slug=restaurant_slug)
        elif not show_all:
            return Response({
                'success': True,
                'data': []
            })

        return Response({
            'success': True,
            'data': [{
                'id': b.id,
                'name': b.name,
                'address': b.address,
                'phone': b.phone,
                'is_active': b.is_active,
                'area_keywords': b.area_keywords,
                'latitude': float(b.latitude) if b.latitude is not None else None,
                'longitude': float(b.longitude) if b.longitude is not None else None,
                'delivery_radius_km': float(b.delivery_radius_km) if b.delivery_radius_km is not None else 10.0,
                'is_currently_open': BranchSerializer(b, context={'request': request}).data.get('is_currently_open', True),
            } for b in qs]
        })

from .serializers import BranchSerializer
from .models import BranchRider
from .serializers import BranchRiderSerializer

class AdminBranchViewSet(viewsets.ModelViewSet):
    serializer_class = BranchSerializer
    permission_classes = [permissions.IsAdminUser]
    pagination_class = None

    def get_permissions(self):
        if self.action in ('create', 'destroy'):
            return [IsSuperUser()]
        return [permissions.IsAdminUser()]

    def get_queryset(self):
        user = self.request.user
        qs = Branch.objects.select_related('restaurant')

        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant, get_managed_branch
            managed_branch = get_managed_branch(user)
            if managed_branch:
                qs = qs.filter(id=managed_branch.id)
            else:
                managed_restaurant = get_managed_restaurant(user)
                if managed_restaurant:
                    qs = qs.filter(restaurant=managed_restaurant)
                else:
                    return Branch.objects.none()

        restaurant_id = self.request.query_params.get('restaurant_id')
        if restaurant_id:
            val = str(restaurant_id).strip()
            if val.isascii() and val.isdigit():
                qs = qs.filter(restaurant_id=int(val))
            else:
                qs = qs.filter(restaurant__slug__iexact=val)

        is_active_param = self.request.query_params.get('is_active')
        if is_active_param is not None and str(is_active_param).strip() != '':
            val_lower = str(is_active_param).strip().lower()
            if val_lower in ('true', '1'):
                qs = qs.filter(is_active=True)
            elif val_lower in ('false', '0'):
                qs = qs.filter(is_active=False)

        return qs.order_by('restaurant__name', 'name', 'id')

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_restaurant, get_managed_branch
            from rest_framework.exceptions import PermissionDenied
            branch = self.get_object()
            managed_branch = get_managed_branch(user)
            if managed_branch and branch != managed_branch:
                raise PermissionDenied("You do not manage this branch.")
            managed_restaurant = get_managed_restaurant(user)
            if not managed_branch and (not managed_restaurant or branch.restaurant != managed_restaurant):
                raise PermissionDenied("You do not manage this branch.")
            serializer.save(restaurant=branch.restaurant)
            return
        serializer.save()


class MyBranchView(APIView):
    """
    GET /api/restaurants/admin/my-branch/
    Returns ONLY the single Branch object assigned to the logged in Branch Manager.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if user.is_superuser:
            first_branch = Branch.objects.first()
            if not first_branch:
                return Response({'detail': 'No branches configured.'}, status=404)
            return Response(BranchSerializer(first_branch, context={'request': request}).data)

        from config.admin_utils import get_managed_branch, get_managed_restaurant
        managed_branch = get_managed_branch(user)
        if managed_branch:
            return Response(BranchSerializer(managed_branch, context={'request': request}).data)

        managed_restaurant = get_managed_restaurant(user)
        if managed_restaurant:
            first_branch = Branch.objects.filter(restaurant=managed_restaurant).first()
            if first_branch:
                return Response(BranchSerializer(first_branch, context={'request': request}).data)

        return Response({'detail': 'No branch assigned to your user account.'}, status=404)


class AdminBranchRiderViewSet(viewsets.ModelViewSet):
    serializer_class = BranchRiderSerializer
    permission_classes = [permissions.IsAdminUser]
    pagination_class = None

    def get_queryset(self):
        user = self.request.user
        
        # Auto-heal riders stuck on ON_DELIVERY who have 0 active out_for_delivery orders
        try:
            from orders.models import Order
            active_rider_ids = list(Order.objects.filter(status='out_for_delivery', rider__isnull=False).values_list('rider_id', flat=True))
            BranchRider.objects.filter(status='ON_DELIVERY').exclude(id__in=active_rider_ids).update(status='AVAILABLE')
        except Exception:
            pass

        base_qs = BranchRider.objects.all().select_related('branch', 'branch__restaurant')
        
        branch_id = self.request.query_params.get('branch_id')
        restaurant_id = self.request.query_params.get('restaurant_id')
        status_param = self.request.query_params.get('status')
        is_active_param = self.request.query_params.get('is_active')
        allow_global_param = self.request.query_params.get('allow_global')
        include_inactive = (self.request.query_params.get('include_inactive') or '').strip().lower() in ('true', '1')

        is_super = bool(user and user.is_superuser)
        allow_global = is_super and (allow_global_param in ['true', '1'])

        if not is_super:
            from config.admin_utils import get_managed_restaurant, get_managed_branch
            managed_branch = get_managed_branch(user)
            managed_restaurant = get_managed_restaurant(user)
            if managed_branch:
                base_qs = base_qs.filter(branch=managed_branch)
            elif managed_restaurant:
                base_qs = base_qs.filter(branch__restaurant=managed_restaurant)
            else:
                return BranchRider.objects.none()
        elif not include_inactive and not branch_id and not restaurant_id:
            # Default HQ Riders feed hides inactive/sandbox brands (e.g. playreview_sandbox)
            base_qs = base_qs.filter(branch__restaurant__is_active=True)

        status_filter = status_param.upper() if status_param else None
        is_act_filter = True if (is_active_param and is_active_param.lower() in ['true', '1']) else (False if (is_active_param and is_active_param.lower() in ['false', '0']) else None)

        if branch_id:
            val = str(branch_id).strip()
            if val.isascii() and val.isdigit():
                branch_q = Q(branch_id=int(val))
            else:
                branch_q = Q(branch__name__iexact=val)
            
            t1_qs = base_qs.filter(branch_q)
            if status_filter:
                t1_qs = t1_qs.filter(status__iexact=status_filter)
            if is_act_filter is not None:
                t1_qs = t1_qs.filter(is_active=is_act_filter)
            # Return branch-scoped queryset directly unless global fallback is explicitly requested by superuser
            if t1_qs.exists() or not allow_global:
                return t1_qs

        if restaurant_id:
            val_r = str(restaurant_id).strip()
            if val_r.isascii() and val_r.isdigit():
                rest_q = Q(branch__restaurant_id=int(val_r))
            else:
                rest_q = Q(branch__restaurant__slug__iexact=val_r)
            
            t2_qs = base_qs.filter(rest_q)
            if status_filter:
                t2_qs = t2_qs.filter(status__iexact=status_filter)
            if is_act_filter is not None:
                t2_qs = t2_qs.filter(is_active=is_act_filter)
            # Return restaurant-scoped queryset directly unless global fallback is explicitly requested by superuser
            if t2_qs.exists() or not allow_global:
                return t2_qs

        qs = base_qs
        if status_filter:
            qs = qs.filter(status__iexact=status_filter)
        if is_act_filter is not None:
            qs = qs.filter(is_active=is_act_filter)

        return qs

    def perform_create(self, serializer):
        user = self.request.user
        branch = serializer.validated_data.get('branch')
        if not user.is_superuser:
            from config.admin_utils import get_managed_branch, get_managed_restaurant
            from rest_framework.exceptions import PermissionDenied, ValidationError
            managed_branch = get_managed_branch(user)
            managed_restaurant = get_managed_restaurant(user)
            if not branch:
                if managed_branch:
                    branch = managed_branch
                else:
                    raise ValidationError({'branch': 'Branch is required.'})
            if managed_branch and branch != managed_branch:
                raise PermissionDenied("You can only add riders for your managed branch.")
            elif not managed_branch:
                if not managed_restaurant or branch.restaurant != managed_restaurant:
                    raise PermissionDenied("You can only add riders for branches of your managed restaurant.")
        else:
            if not branch:
                from rest_framework.exceptions import ValidationError
                raise ValidationError({'branch': 'Branch is required.'})
        serializer.save(branch=branch)

    def perform_update(self, serializer):
        user = self.request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_branch, get_managed_restaurant
            from rest_framework.exceptions import PermissionDenied
            managed_branch = get_managed_branch(user)
            branch = serializer.validated_data.get('branch')
            if branch:
                if managed_branch and branch != managed_branch:
                    raise PermissionDenied("You cannot reassign riders to another branch.")
                elif not managed_branch:
                    managed_restaurant = get_managed_restaurant(user)
                    if not managed_restaurant or branch.restaurant != managed_restaurant:
                        raise PermissionDenied("You cannot reassign riders to another restaurant.")
        serializer.save()


class BranchItemAvailabilityView(generics.GenericAPIView):
    """
    POST /api/restaurants/branch-item-availability/
    Allows branch managers or super admins to override is_available per branch (or brand-wide if branch_id is omitted).
    Payload: { "branch_id": 1, "menu_item_id": 5, "is_available": false }
    """
    permission_classes = [permissions.IsAdminUser]

    def post(self, request):
        branch_id = request.data.get('branch_id')
        menu_item_id = request.data.get('menu_item_id')
        is_available = bool(request.data.get('is_available', True))

        if not menu_item_id:
            return Response({'error': 'menu_item_id is required.'}, status=400)

        from .models import Branch, MenuItem, BranchMenuItemAvailability
        try:
            menu_item = MenuItem.objects.select_related('category__restaurant').get(id=menu_item_id)
        except MenuItem.DoesNotExist:
            return Response({'error': 'MenuItem not found.'}, status=404)

        restaurant = menu_item.category.restaurant
        branch = None
        if branch_id is not None and str(branch_id).strip() != '':
            try:
                branch = Branch.objects.get(id=branch_id, restaurant=restaurant)
            except (Branch.DoesNotExist, ValueError, TypeError):
                return Response({'error': f'Branch #{branch_id} not found for this restaurant.'}, status=404)

        user = request.user
        if not user.is_superuser:
            from config.admin_utils import get_managed_branch, get_managed_restaurant
            managed_branch = get_managed_branch(user)
            managed_restaurant = get_managed_restaurant(user)
            exact_group_match = user.groups.filter(name=f"manager_{restaurant.slug}").exists()

            if managed_branch is not None:
                if not branch or branch.id != managed_branch.id:
                    return Response(
                        {'error': 'You do not have management permissions for this restaurant/branch.'},
                        status=403
                    )
            else:
                has_brand_perm = bool(
                    user.is_staff and (
                        (managed_restaurant is not None and managed_restaurant.id == restaurant.id) or
                        exact_group_match
                    )
                )
                if not has_brand_perm:
                    return Response(
                        {'error': 'You do not have management permissions for this restaurant/branch.'},
                        status=403
                    )

        if branch:
            override, created = BranchMenuItemAvailability.objects.update_or_create(
                branch=branch,
                menu_item=menu_item,
                defaults={'is_available': is_available}
            )
            # If restaurant has only 1 active branch, sync menu_item.is_available
            active_branch_count = restaurant.branches.filter(is_active=True).count()
            if active_branch_count <= 1:
                menu_item.is_available = is_available
                menu_item.save(update_fields=['is_available'])
        else:
            # Brand-wide toggle: update global item state and all branch overrides
            menu_item.is_available = is_available
            menu_item.save(update_fields=['is_available'])
            for br in restaurant.branches.all():
                BranchMenuItemAvailability.objects.update_or_create(
                    branch=br,
                    menu_item=menu_item,
                    defaults={'is_available': is_available}
                )

        return Response({
            'success': True,
            'branch_id': branch.id if branch else None,
            'menu_item_id': menu_item.id,
            'is_available': is_available
        })


class RestaurantReviewViewSet(viewsets.ModelViewSet):
    serializer_class = RestaurantReviewSerializer
    permission_classes = [IsReviewAuthorOrReadOnly]

    def get_queryset(self):
        qs = RestaurantReview.objects.all().select_related('restaurant', 'user', 'order')

        slug = self.kwargs.get('slug')
        restaurant_id = self.kwargs.get('restaurant_id')

        param_restaurant = self.request.query_params.get('restaurant')
        param_slug = self.request.query_params.get('restaurant_slug')
        param_id = self.request.query_params.get('restaurant_id')

        if slug:
            qs = qs.filter(restaurant__slug=slug)
        elif restaurant_id:
            qs = qs.filter(restaurant_id=restaurant_id)
        elif param_slug:
            qs = qs.filter(restaurant__slug=param_slug)
        elif param_id:
            qs = qs.filter(restaurant_id=param_id)
        elif param_restaurant:
            pr_str = str(param_restaurant).strip()
            if pr_str.isascii() and pr_str.isdigit():
                qs = qs.filter(restaurant_id=int(pr_str))
            else:
                qs = qs.filter(restaurant__slug=param_restaurant)
        else:
            include_inactive = (self.request.query_params.get('include_inactive') or '').strip().lower() in ('true', '1')
            if not include_inactive:
                qs = qs.filter(restaurant__is_active=True)

        return qs.order_by('-created_at')

    def create(self, request, *args, **kwargs):
        from rest_framework.exceptions import ValidationError, PermissionDenied
        from orders.models import Order
        import hmac

        data = {k: v for k, v in request.data.items() if not hasattr(v, 'read')}
        order_id = data.get('order')
        restaurant_input = data.get('restaurant')
        slug = self.kwargs.get('slug')
        restaurant_id = self.kwargs.get('restaurant_id')

        order_obj = None
        restaurant_obj = None

        if order_id is not None and str(order_id).strip() != '':
            try:
                order_obj = Order.objects.get(id=order_id)
            except (Order.DoesNotExist, ValueError, TypeError):
                raise ValidationError({'order': 'Order not found.'})

            raw_token = data.get('tracking_token') or request.query_params.get('tracking_token')
            provided_token = str(raw_token).strip() if raw_token is not None else ''
            if provided_token.lower() in ('', 'none', 'null', 'undefined'):
                provided_token = ''
            order_token = str(order_obj.tracking_token).strip() if getattr(order_obj, 'tracking_token', None) else ''

            is_owner = bool(
                order_obj.user_id
                and request.user
                and request.user.is_authenticated
                and order_obj.user_id == request.user.id
            )
            is_super = bool(request.user and request.user.is_authenticated and request.user.is_superuser)
            has_valid_token = bool(
                order_token
                and provided_token
                and hmac.compare_digest(order_token.lower(), provided_token.lower())
            )

            if not (is_owner or is_super or has_valid_token):
                raise PermissionDenied("You do not have permission to review this order.")

            if order_obj.status != 'delivered':
                raise ValidationError({'order': 'You can only review delivered orders.'})

            if RestaurantReview.objects.filter(order=order_obj).exists():
                raise ValidationError({'order': 'You have already reviewed this order.'})

            restaurant_obj = order_obj.restaurant

        if not restaurant_obj:
            if restaurant_input:
                if isinstance(restaurant_input, int) and not isinstance(restaurant_input, bool):
                    restaurant_obj = Restaurant.objects.filter(id=restaurant_input).first()
                elif isinstance(restaurant_input, str) and restaurant_input.strip().isascii() and restaurant_input.strip().isdigit():
                    restaurant_obj = Restaurant.objects.filter(id=int(restaurant_input.strip())).first()
                else:
                    restaurant_obj = Restaurant.objects.filter(slug=restaurant_input).first()
            elif slug:
                restaurant_obj = Restaurant.objects.filter(slug=slug).first()
            elif restaurant_id:
                restaurant_obj = Restaurant.objects.filter(id=restaurant_id).first()

        if not restaurant_obj:
            raise ValidationError({'restaurant': 'Restaurant is required for review.'})

        data['restaurant'] = restaurant_obj.id

        user_obj = request.user if (request.user and request.user.is_authenticated) else None

        if not order_id and user_obj and RestaurantReview.objects.filter(user=user_obj, restaurant=restaurant_obj, order__isnull=True).exists():
            raise ValidationError({'restaurant': 'You have already submitted a review for this restaurant.'})

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        serializer.save(user=user_obj, restaurant=restaurant_obj, order=order_obj)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def perform_update(self, serializer):
        instance = self.get_object()
        user = self.request.user
        if not (user.is_superuser or instance.user == user):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You can only edit your own reviews.")
        serializer.save(user=instance.user, restaurant=instance.restaurant, order=instance.order)

    def perform_destroy(self, instance):
        user = self.request.user
        if not (user.is_superuser or instance.user == user):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("You can only delete your own reviews.")
        instance.delete()


class PlatformSettingsView(APIView):
    """
    GET /api/restaurants/platform-settings/
    PATCH /api/restaurants/platform-settings/
    Allows viewing platform settings for any caller, and updating for superusers.
    """
    def get_permissions(self):
        if self.request.method in ['PATCH', 'PUT', 'POST']:
            return [permissions.IsAdminUser()]
        return [permissions.AllowAny()]

    def get(self, request):
        settings_obj = PlatformSettings.get_settings()
        return Response({
            'success': True,
            'data': {
                'loyalty_earn_rate_pkr': settings_obj.loyalty_earn_rate_pkr,
                'loyalty_point_value_pkr': settings_obj.loyalty_point_value_pkr,
                'welcome_bonus_points': settings_obj.welcome_bonus_points,
                'updated_at': settings_obj.updated_at,
            }
        })

    def patch(self, request):
        if not request.user.is_superuser:
            return Response({'success': False, 'message': 'Superuser permission required.'}, status=403)

        settings_obj = PlatformSettings.get_settings()
        data = request.data
        if 'loyalty_earn_rate_pkr' in data and data['loyalty_earn_rate_pkr'] is not None:
            settings_obj.loyalty_earn_rate_pkr = int(data['loyalty_earn_rate_pkr'])
        if 'loyalty_point_value_pkr' in data and data['loyalty_point_value_pkr'] is not None:
            settings_obj.loyalty_point_value_pkr = int(data['loyalty_point_value_pkr'])
        if 'welcome_bonus_points' in data and data['welcome_bonus_points'] is not None:
            settings_obj.welcome_bonus_points = int(data['welcome_bonus_points'])

        settings_obj.save()
        return Response({
            'success': True,
            'message': 'Platform settings updated successfully',
            'data': {
                'loyalty_earn_rate_pkr': settings_obj.loyalty_earn_rate_pkr,
                'loyalty_point_value_pkr': settings_obj.loyalty_point_value_pkr,
                'welcome_bonus_points': settings_obj.welcome_bonus_points,
                'updated_at': settings_obj.updated_at,
            }
        })


from django.db.models import Q, Count, Count

class PopularTagsView(APIView):
    """
    GET /api/v1/search/popular-tags/
    GET /api/restaurants/popular-tags/
    Dynamically returns top 6-8 active menu items from live database menu across active tenant restaurants.
    Excludes out-of-stock items (is_available=False) and inactive restaurants.
    Permission: AllowAny (Unauthenticated/Guest allowed).
    """
    authentication_classes = []
    permission_classes = [permissions.AllowAny]


    def get(self, request):
        try:
            items_qs = MenuItem.objects.filter(
                is_available=True,
                category__is_active=True,
                category__restaurant__is_active=True,
                category__restaurant__is_force_closed=False
            ).select_related('category', 'category__restaurant')

            # Order by order count or item ID to get popular active dishes
            items_qs = items_qs.annotate(order_count=Count('items')).order_by('-order_count', 'id')

            tags = []
            seen_names = set()
            for item in items_qs:
                clean_name = item.name.strip()
                if clean_name.lower() not in seen_names:
                    seen_names.add(clean_name.lower())
                    img_url = ""
                    try:
                        if item.image:
                            img_url = item.image.url
                    except (ValueError, AttributeError):
                        pass

                    tags.append({
                        'id': item.id,
                        'name': clean_name,
                        'category': item.category.name,
                        'restaurant_id': item.category.restaurant.id,
                        'restaurant_name': item.category.restaurant.name,
                        'restaurant_slug': item.category.restaurant.slug,
                        'price': float(item.price),
                        'image_url': img_url
                    })
                if len(tags) >= 8:
                    break

            return Response({
                'success': True,
                'results': tags,
                'tags': [t['name'] for t in tags]
            })
        except Exception as e:
            return Response({
                'success': True,
                'results': [],
                'tags': ['Tandoori Chicken', 'Reshmi Kabab', 'Double Smash Burger', 'Special Roghani Naan']
            })


class PublicSearchView(APIView):
    """
    GET /api/v1/search/?q={query}
    GET /api/restaurants/search/?q={query}
    Public search API for dishes & restaurants across all active tenants.
    Permission: AllowAny (Unauthenticated/Guest allowed).
    """
    authentication_classes = []
    permission_classes = [permissions.AllowAny]


    def get(self, request):
        query = request.query_params.get('q', '').strip()
        if not query:
            return Response({'success': True, 'restaurants': [], 'dishes': []})

        try:
            matching_restaurants = Restaurant.objects.filter(
                is_active=True,
                is_force_closed=False
            ).filter(
                Q(name__icontains=query) | Q(cuisine_type__icontains=query) | Q(description__icontains=query)
            )

            matching_dishes = MenuItem.objects.filter(
                is_available=True,
                category__is_active=True,
                category__restaurant__is_active=True,
                category__restaurant__is_force_closed=False
            ).filter(
                Q(name__icontains=query) | Q(description__icontains=query) | Q(category__name__icontains=query)
            ).select_related('category', 'category__restaurant')[:20]

            serialized_restaurants = RestaurantSerializer(matching_restaurants, many=True, context={'request': request}).data

            dishes_data = []
            for item in matching_dishes:
                img_url = ""
                try:
                    if item.image:
                        img_url = item.image.url
                except (ValueError, AttributeError):
                    pass

                dishes_data.append({
                    'id': item.id,
                    'name': item.name,
                    'description': item.description,
                    'price': float(item.price),
                    'image_url': img_url,
                    'category_name': item.category.name,
                    'restaurant_name': item.category.restaurant.name,
                    'restaurant_slug': item.category.restaurant.slug,
                })

            return Response({
                'success': True,
                'restaurants': serialized_restaurants,
                'dishes': dishes_data
            })
        except Exception as e:
            logger.error(f"Public search query failed: {e}")
            from django.conf import settings
            msg = str(e) if settings.DEBUG else "An error occurred while processing the search query."
            return Response({'success': False, 'message': msg}, status=500)


class RestaurantMediaPostViewSet(viewsets.ModelViewSet):
    """
    CRUD ViewSet for Dine-In Video & Photo Posts with 10-Video FIFO Quota.
    - Public / Customer: GET /api/dine-in-posts/ (Active posts only, ordered by -created_at)
    - Admin / Manager: Full CRUD with tenant-scoped permissions and Cloudinary purge on delete.
    """
    queryset = RestaurantMediaPost.objects.select_related(
        'restaurant', 'branch', 'linked_menu_item', 'linked_menu_item__category'
    ).all()
    serializer_class = RestaurantMediaPostSerializer
    pagination_class = None

    def get_permissions(self):
        if self.action in ['list', 'retrieve']:
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def _resolve_user_manager_scope(self, user):
        if not user or user.is_anonymous or user.is_superuser:
            return None, None
        if hasattr(user, 'manager_profile'):
            return user.manager_profile.restaurant, user.manager_profile.branch
        from config.admin_utils import get_managed_restaurant, get_managed_branch
        return get_managed_restaurant(user), get_managed_branch(user)

    def get_queryset(self):
        queryset = RestaurantMediaPost.objects.select_related(
            'restaurant', 'branch', 'linked_menu_item', 'linked_menu_item__category'
        ).all()

        user = self.request.user
        managed_restaurant, managed_branch = self._resolve_user_manager_scope(user)
        is_super = bool(user and user.is_authenticated and user.is_superuser)
        has_tenant = bool(user and user.is_authenticated and managed_restaurant is not None)

        include_inactive = self.request.query_params.get('include_inactive', '').lower() == 'true'

        # Detail actions: superuser sees all; bound managers see their own restaurant's posts (including drafts)
        # plus active posts so update()/destroy() reach explicit 403 ownership enforcement;
        # unassigned is_staff or public callers only see active posts.
        if getattr(self, 'action', None) in ['retrieve', 'update', 'partial_update', 'destroy']:
            if is_super:
                return queryset
            if has_tenant:
                return queryset.filter(Q(restaurant=managed_restaurant) | Q(is_active=True, restaurant__is_active=True))
            return queryset.filter(is_active=True, restaurant__is_active=True)

        if is_super and include_inactive:
            pass
        elif has_tenant and include_inactive:
            queryset = queryset.filter(restaurant=managed_restaurant)
        else:
            queryset = queryset.filter(is_active=True, restaurant__is_active=True)

        restaurant_id = self.request.query_params.get('restaurant_id')
        if restaurant_id:
            r_val = str(restaurant_id).strip()
            if r_val.isascii() and r_val.isdigit():
                queryset = queryset.filter(restaurant_id=int(r_val))
            else:
                queryset = queryset.filter(restaurant__slug__iexact=r_val)

        restaurant_slug = self.request.query_params.get('restaurant_slug')
        if restaurant_slug:
            queryset = queryset.filter(restaurant__slug=restaurant_slug)

        branch_id = self.request.query_params.get('branch_id')
        if branch_id:
            b_val = str(branch_id).strip()
            if b_val.isascii() and b_val.isdigit():
                queryset = queryset.filter(branch_id=int(b_val))
            else:
                queryset = queryset.filter(branch__name__iexact=b_val)

        media_type = self.request.query_params.get('media_type')
        if media_type:
            queryset = queryset.filter(media_type=media_type.upper())

        return queryset.order_by('-created_at')

    def list(self, request, *args, **kwargs):
        posts = list(self.filter_queryset(self.get_queryset()))
        rest_ids = {p.restaurant_id for p in posts if p.restaurant_id}
        active_counts = {}
        if rest_ids:
            active_counts = dict(
                RestaurantMediaPost.objects.filter(restaurant_id__in=rest_ids, is_active=True)
                .values_list('restaurant_id')
                .annotate(cnt=Count('id'))
            )
        ctx = self.get_serializer_context()
        ctx['active_count_map'] = active_counts
        serializer = self.get_serializer(posts, many=True, context=ctx)
        response = Response(serializer.data)
        response['Cache-Control'] = 'no-cache, no-store, must-revalidate, max-age=0'
        response['Pragma'] = 'no-cache'
        try:
            posts_data = response.data if isinstance(response.data, list) else (response.data.get('results', []) if isinstance(response.data, dict) else [])
            sig = "-".join(f"{p.get('id')}:{p.get('is_active')}:{p.get('title')}" for p in posts_data)
            response['ETag'] = f'"{hashlib.md5(sig.encode()).hexdigest()}"'
        except Exception as e:
            logger.debug(f"ETag calculation skipped: {e}")
        return response

    def create(self, request, *args, **kwargs):
        user = request.user
        managed_restaurant, managed_branch = self._resolve_user_manager_scope(user)
        if not user.is_superuser and managed_restaurant is None:
            return Response(
                {"detail": "Only admins and branch managers can create media posts."},
                status=status.HTTP_403_FORBIDDEN
            )

        data = {
            k: v for k, v in request.data.items()
            if k not in ('media_file', 'video', 'file') and not hasattr(v, 'read')
        }

        # Normalize payload aliases & empty FK values
        if 'caption' not in data and 'description' in data:
            data['caption'] = data['description']
        if 'linked_menu_item' not in data:
            alias_item = data.get('menu_item') or data.get('tagged_item')
            if alias_item is not None:
                data['linked_menu_item'] = alias_item
        if data.get('linked_menu_item') in ('', 'null', 'undefined', 'None'):
            data['linked_menu_item'] = None

        # Enforce tenant scoping for branch managers
        if not user.is_superuser and managed_restaurant:
            data['restaurant'] = managed_restaurant.id
            if managed_branch:
                data['branch'] = managed_branch.id
        elif 'restaurant' not in data:
            return Response({"restaurant": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST)

        # Verify linked_menu_item belongs to target restaurant (prevent cross-brand tagging)
        if data.get('linked_menu_item'):
            from .models import MenuItem
            linked_item = MenuItem.objects.select_related('category__restaurant').filter(pk=data['linked_menu_item']).first()
            if not linked_item or str(linked_item.category.restaurant_id) != str(data['restaurant']):
                return Response(
                    {"linked_menu_item": ["Tagged menu item does not belong to this restaurant brand."]},
                    status=status.HTTP_400_BAD_REQUEST
                )

        # Handle media upload or direct URL
        media_file = request.FILES.get('media_file') or request.FILES.get('video') or request.FILES.get('file')
        direct_url = data.get('media_url', '')
        media_type = data.get('media_type', 'VIDEO')

        if not media_file and not direct_url:
            msg = "Either media_file or media_url must be provided."
            return Response(
                {"success": False, "error": msg, "message": msg},
                status=status.HTTP_400_BAD_REQUEST
            )

        from django.conf import settings as dj_settings
        from .media_service import handle_media_upload_or_url, purge_overflow_media_posts
        try:
            media_info = handle_media_upload_or_url(
                media_file=media_file,
                direct_url=direct_url,
                media_type=media_type,
                request=request
            )
        except ValueError as ve:
            logger.warning(f"Media upload validation error: {ve}")
            return Response(
                {"success": False, "error": str(ve), "message": str(ve)},
                status=status.HTTP_400_BAD_REQUEST
            )
        except Exception as e:
            logger.exception(f"Unexpected error processing media upload: {e}")
            msg = f"Upload failed: {str(e)}" if dj_settings.DEBUG else "Media upload failed. Please try again with a valid image or MP4 video."
            return Response(
                {"success": False, "error": msg, "message": msg},
                status=status.HTTP_400_BAD_REQUEST
            )

        data['media_url'] = media_info['media_url']
        data['thumbnail_url'] = media_info.get('thumbnail_url', '')
        data['media_type'] = media_info.get('media_type', media_type)

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        post = serializer.save(
            created_by=user,
            cloudinary_public_id=media_info.get('cloudinary_public_id', '')
        )

        # Enforce 10-post FIFO auto-cleanup
        purge_overflow_media_posts(post.restaurant)

        headers = self.get_success_headers(serializer.data)
        res_serializer = self.get_serializer(post)
        res_data = dict(res_serializer.data)
        res_data['quota_message'] = f"{res_data.get('active_count_for_restaurant', 1)} / 10 slots used"
        return Response(res_data, status=status.HTTP_201_CREATED, headers=headers)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        user = request.user

        # Enforce strict tenant/branch ownership (fail closed for unassigned staff)
        managed_restaurant, managed_branch = self._resolve_user_manager_scope(user)
        if not user.is_superuser and managed_restaurant is None:
            return Response(
                {"detail": "You do not have permission to modify posts."},
                status=status.HTTP_403_FORBIDDEN
            )
        if not user.is_superuser and instance.restaurant != managed_restaurant:
            return Response(
                {"detail": "You do not have permission to modify posts for another restaurant."},
                status=status.HTTP_403_FORBIDDEN
            )
        if not user.is_superuser and managed_branch and instance.branch_id and instance.branch_id != managed_branch.id:
            return Response(
                {"detail": "You do not have permission to modify posts for another branch."},
                status=status.HTTP_403_FORBIDDEN
            )

        data = {
            k: v for k, v in request.data.items()
            if k not in ('media_file', 'video', 'file') and not hasattr(v, 'read')
        }
        if data.get('linked_menu_item') in ('', 'null', 'undefined', 'None'):
            data['linked_menu_item'] = None
        if 'restaurant' in data and not user.is_superuser:
            data['restaurant'] = instance.restaurant.id
        if data.get('linked_menu_item'):
            from .models import MenuItem
            target_rest_id = data.get('restaurant', instance.restaurant_id)
            linked_item = MenuItem.objects.select_related('category__restaurant').filter(pk=data['linked_menu_item']).first()
            if not linked_item or str(linked_item.category.restaurant_id) != str(target_rest_id):
                return Response(
                    {"linked_menu_item": ["Tagged menu item does not belong to this restaurant brand."]},
                    status=status.HTTP_400_BAD_REQUEST
                )

        serializer = self.get_serializer(instance, data=data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(serializer.data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        user = request.user

        managed_restaurant, managed_branch = self._resolve_user_manager_scope(user)
        if not user.is_superuser and managed_restaurant is None:
            return Response(
                {"detail": "You do not have permission to delete posts."},
                status=status.HTTP_403_FORBIDDEN
            )
        if not user.is_superuser and instance.restaurant != managed_restaurant:
            return Response(
                {"detail": "You do not have permission to delete posts for another restaurant."},
                status=status.HTTP_403_FORBIDDEN
            )
        if not user.is_superuser and managed_branch and instance.branch_id and instance.branch_id != managed_branch.id:
            return Response(
                {"detail": "You do not have permission to delete posts for another branch."},
                status=status.HTTP_403_FORBIDDEN
            )

        from .media_service import delete_media_post
        delete_media_post(instance)
        return Response(status=status.HTTP_204_NO_CONTENT)







