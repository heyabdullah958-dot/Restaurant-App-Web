"""
Admin Customer & Manager Management Views — GetFood Partner
API endpoints for the React admin dashboard and Partner app.
Super admin only (IsSuperUser).
"""
import re
from collections.abc import Mapping
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from rest_framework import generics
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import permissions
from django.db.models import Sum, Count
from .models import User, LoyaltyTransaction
from .serializers import UserSerializer


def _parse_positive_int(value, field_name='id'):
    if isinstance(value, bool):
        raise ValueError(f'{field_name} must be a positive integer.')
    if isinstance(value, int):
        if value <= 0:
            raise ValueError(f'{field_name} must be a positive integer.')
        return value
    if isinstance(value, str):
        stripped = value.strip()
        if not re.fullmatch(r'[0-9]+', stripped):
            raise ValueError(f'{field_name} must be a positive integer.')
        parsed = int(stripped)
        if parsed <= 0:
            raise ValueError(f'{field_name} must be a positive integer.')
        return parsed
    raise ValueError(f'{field_name} must be a positive integer.')


class IsSuperUser(permissions.BasePermission):
    """
    Allows access only to superusers.
    """
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.is_superuser)

class AdminCustomerListView(generics.ListAPIView):
    """
    GET /api/admin/customers/
    Returns paginated list of all non-staff customers with order counts and loyalty points.
    Super admin only.
    """
    serializer_class = UserSerializer
    permission_classes = [IsSuperUser]

    def get_queryset(self):
        from django.db.models import Q
        qs = User.objects.filter(is_staff=False).annotate(
            delivered_orders_count=Count('orders', filter=Q(orders__status='delivered')),
            delivered_total_spent=Sum('orders__total', filter=Q(orders__status='delivered')),
            all_orders_count=Count('orders')
        )
        search = self.request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(username__icontains=search) |
                Q(email__icontains=search) |
                Q(phone__icontains=search)
            )
        return qs

    def list(self, request, *args, **kwargs):
        from django.db.models import Q
        try:
            page_size = min(max(int(request.query_params.get('page_size', 50)), 1), 200)
        except (ValueError, TypeError):
            page_size = 50
        try:
            page = max(int(request.query_params.get('page', 1)), 1)
        except (ValueError, TypeError):
            page = 1
        offset = (page - 1) * page_size

        base_qs = self.get_queryset()
        counts = {
            'active': base_qs.filter(Q(is_guest=False) | Q(all_orders_count__gt=0)).count(),
            'guests_zero': base_qs.filter(is_guest=True, all_orders_count=0).count(),
            'registered': base_qs.filter(is_guest=False).count(),
            'all': base_qs.count(),
        }

        customer_type = (request.query_params.get('customer_type') or 'all').strip().lower()
        if customer_type == 'registered':
            queryset = base_qs.filter(is_guest=False)
        elif customer_type == 'active':
            queryset = base_qs.filter(Q(is_guest=False) | Q(all_orders_count__gt=0))
        elif customer_type == 'guests_zero':
            queryset = base_qs.filter(is_guest=True, all_orders_count=0)
        else:
            queryset = base_qs

        # Registered users always appear at the top, followed by ordering volume & newest signups
        queryset = queryset.order_by('is_guest', '-all_orders_count', '-date_joined')

        total = queryset.count()
        users_page = queryset[offset:offset + page_size]

        results = []
        for user in users_page:
            delivered_cnt = getattr(user, 'delivered_orders_count', 0)
            all_cnt = getattr(user, 'all_orders_count', 0)
            spent = getattr(user, 'delivered_total_spent', 0) or 0.0

            results.append({
                'id': user.id,
                'username': user.username,
                'name': user.get_full_name() or user.username,
                'email': user.email or '',
                'phone': user.phone or '',
                'loyalty_points': user.loyalty_points,
                'is_guest': user.is_guest,
                'date_joined': user.date_joined.isoformat() if user.date_joined else None,
                'orders_count': delivered_cnt if delivered_cnt > 0 else all_cnt,
                'orders_placed': delivered_cnt if delivered_cnt > 0 else all_cnt,
                'total_orders': all_cnt,
                'total_spent': float(spent),
            })

        return Response({
            'count': total,
            'page': page,
            'page_size': page_size,
            'total_pages': (total + page_size - 1) // page_size,
            'counts': counts,
            'results': results,
        })


class AdminCustomerLoyaltyView(APIView):
    """
    PATCH /api/admin/customers/<pk>/loyalty/
    Manually adjust a customer's loyalty points. Creates a LoyaltyTransaction record.
    Super admin only.

    Body:
        { "loyalty_points": 500, "reason": "Compensation for late order" }
    """
    permission_classes = [IsSuperUser]

    def patch(self, request, pk):
        if not isinstance(request.data, Mapping):
            return Response({'error': 'Invalid payload; expected a JSON object.'}, status=400)

        try:
            user = User.objects.get(pk=pk, is_staff=False)
        except User.DoesNotExist:
            return Response({'error': 'Customer not found'}, status=404)

        raw_points = request.data.get('loyalty_points')
        raw_reason = request.data.get('reason')
        reason = str(raw_reason).strip() if raw_reason is not None else ''
        if not reason:
            reason = 'Admin manual adjustment'

        if raw_points is None:
            return Response({'error': 'loyalty_points is required'}, status=400)

        if isinstance(raw_points, (bool, float)):
            return Response({'error': 'loyalty_points must be an integer'}, status=400)

        if isinstance(raw_points, str):
            stripped = raw_points.strip()
            if not re.fullmatch(r'[0-9]+', stripped):
                return Response({'error': 'loyalty_points must be a non-negative integer'}, status=400)
            new_points = int(stripped)
        elif isinstance(raw_points, int):
            new_points = raw_points
        else:
            return Response({'error': 'loyalty_points must be an integer'}, status=400)

        if new_points < 0:
            return Response({'error': 'loyalty_points cannot be negative'}, status=400)

        old_points = user.loyalty_points
        diff = new_points - old_points
        user.loyalty_points = new_points
        user.save(update_fields=['loyalty_points'])

        if diff != 0:
            LoyaltyTransaction.objects.create(
                user=user,
                points=diff,
                transaction_type='earned' if diff > 0 else 'redeemed',
                description=f"Admin adjustment: {reason} (by {request.user.username})"
            )

        return Response({
            'success': True,
            'user_id': user.id,
            'username': user.username,
            'old_points': old_points,
            'new_points': user.loyalty_points,
            'diff': diff,
        })


class AdminCustomerDetailView(APIView):
    """
    GET /api/admin/customers/<pk>/
    Returns detailed profile + loyalty transaction history for a single customer.
    """
    permission_classes = [IsSuperUser]

    def get(self, request, pk):
        from orders.models import Order
        try:
            user = User.objects.get(pk=pk, is_staff=False)
        except User.DoesNotExist:
            return Response({'error': 'Customer not found'}, status=404)

        transactions = LoyaltyTransaction.objects.filter(user=user).order_by('-created_at')[:50]
        recent_orders = (
            Order.objects.filter(user=user)
            .select_related('restaurant', 'branch')
            .annotate(items_count=Count('items'))
            .order_by('-created_at')[:50]
        )

        return Response({
            'id': user.id,
            'username': user.username,
            'email': user.email or '',
            'phone': user.phone or '',
            'loyalty_points': user.loyalty_points,
            'is_guest': user.is_guest,
            'date_joined': user.date_joined.isoformat() if user.date_joined else None,
            'total_orders': user.orders.count() if hasattr(user, 'orders') else 0,
            'orders': [{
                'id': o.id,
                'display_order_id': o.display_order_id or f"#{o.id}",
                'restaurant_name': o.restaurant.name if o.restaurant else '',
                'branch_name': o.branch.name if o.branch else '',
                'status': o.status,
                'status_label': o.get_contextual_status_display(),
                'order_type': o.order_type,
                'total': float(o.total),
                'items_count': o.items_count,
                'created_at': o.created_at.isoformat() if o.created_at else None,
            } for o in recent_orders],
            'loyalty_history': [{
                'id': t.id,
                'points': t.points,
                'transaction_type': t.transaction_type,
                'description': t.description,
                'created_at': t.created_at.isoformat(),
            } for t in transactions],
        })


from config.admin_utils import get_managed_restaurant

class AdminManagerCreateView(APIView):
    """
    POST /api/admin/managers/create/
    Creates a branch manager user + ManagerProfile.
    Body: { 
      "restaurant_id": int, 
      "branch_id": int, 
      "notification_email": str,
      "password": str (optional, auto-generated if not provided)
    }
    Super admin only.
    """
    permission_classes = [IsSuperUser]

    def post(self, request):
        from restaurants.models import Restaurant, Branch
        from users.models import ManagerProfile
        from django.contrib.auth.models import Group
        import secrets

        if not isinstance(request.data, Mapping):
            return Response({'error': 'Invalid payload; expected a JSON object.'}, status=400)

        raw_restaurant_id = request.data.get('restaurant_id')
        raw_branch_id = request.data.get('branch_id')
        raw_notif_email = request.data.get('notification_email')
        raw_password = request.data.get('password')

        if raw_restaurant_id in (None, '') or raw_branch_id in (None, ''):
            return Response({'error': 'restaurant_id and branch_id are required.'}, status=400)

        try:
            restaurant_id = _parse_positive_int(raw_restaurant_id, 'restaurant_id')
            branch_id = _parse_positive_int(raw_branch_id, 'branch_id')
        except ValueError as exc:
            return Response({'error': str(exc)}, status=400)

        if not isinstance(raw_notif_email, str) or not raw_notif_email.strip():
            return Response({'error': 'notification_email is required.'}, status=400)
        notification_email = raw_notif_email.strip().lower()
        try:
            validate_email(notification_email)
        except DjangoValidationError:
            return Response({'error': 'notification_email must be a valid email address.'}, status=400)

        if raw_password is not None and not isinstance(raw_password, str):
            return Response({'error': 'password must be a string.'}, status=400)
        password = (raw_password or '').strip() or secrets.token_urlsafe(12)

        try:
            restaurant = Restaurant.objects.get(pk=restaurant_id)
            branch = Branch.objects.get(pk=branch_id, restaurant=restaurant)
        except Restaurant.DoesNotExist:
            return Response({'error': 'Restaurant not found.'}, status=404)
        except Branch.DoesNotExist:
            return Response({'error': 'Branch not found or does not belong to this restaurant.'}, status=404)

        # Username: manager_{restaurant_slug}_{branch_name_slug}
        branch_slug = re.sub(r'[^a-z0-9]+', '_', branch.name.lower()).strip('_')
        username = f"manager_{restaurant.slug}_{branch_slug}"
        
        User = get_user_model()
        if User.objects.filter(username=username).exists():
            return Response({'error': f'Manager account already exists: {username}'}, status=409)
        
        # Create user
        user = User.objects.create_user(
            username=username,
            email=notification_email,
            password=password,
            is_staff=True,
            is_active=True,
            must_change_password=True,
        )
        
        # Add to restaurant manager group (preserve existing group-based auth)
        group_name = f"manager_{restaurant.slug}"
        group, _ = Group.objects.get_or_create(name=group_name)
        user.groups.add(group)
        
        # Create ManagerProfile
        ManagerProfile.objects.create(
            user=user,
            restaurant=restaurant,
            branch=branch,
            notification_email=notification_email,
        )
        
        return Response({
            'success': True,
            'id': user.id,
            'username': username,
            'password': password,
            'restaurant': restaurant.name,
            'branch': branch.name,
            'notification_email': notification_email,
            'must_change_password': True,
            'message': f'Manager account created. Save the password — it is shown only once.'
        }, status=201)


def _resolve_manager_restaurant(user, active_restaurants_map=None):
    profile = getattr(user, 'manager_profile', None)
    if profile and profile.restaurant_id:
        return profile.restaurant

    from restaurants.models import Restaurant
    for group in user.groups.all():
        if group.name.startswith('manager_'):
            slug = group.name[len('manager_'):]
            if active_restaurants_map is not None:
                rest = active_restaurants_map.get(slug)
                if rest:
                    return rest
            else:
                rest = Restaurant.objects.filter(slug=slug).first()
                if rest:
                    return rest
    return None


def _serialize_manager(user, restaurant=None):
    profile = getattr(user, 'manager_profile', None)
    if not restaurant:
        restaurant = _resolve_manager_restaurant(user)
    branch = profile.branch if (profile and profile.branch_id) else None
    branch_id = branch.id if branch else None
    branch_name = branch.name if branch else ''
    notification_email = (
        profile.notification_email
        if (profile and profile.notification_email)
        else (user.email or '')
    )
    return {
        'id': user.id,
        'username': user.username,
        'email': user.email or '',
        'role': 'branch_manager' if branch_id else 'brand_manager',
        'must_change_password': user.must_change_password,
        'restaurant_name': restaurant.name if restaurant else '',
        'restaurant_id': restaurant.id if restaurant else None,
        'branch_name': branch_name,
        'branch_id': branch_id,
        'notification_email': notification_email,
        'is_active': bool(user.is_active),
    }


def _parse_strict_bool(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        v = value.strip().lower()
        if v in ('true', '1'):
            return True
        if v in ('false', '0'):
            return False
    raise ValueError("Invalid boolean value.")


class AdminManagerListView(APIView):
    """
    GET /api/admin/managers/
    Returns list of all active-brand restaurant/branch managers.
    Super admin only.
    """
    permission_classes = [IsSuperUser]

    def get(self, request):
        from restaurants.models import Restaurant

        restaurants_map = {
            r.slug: r
            for r in Restaurant.objects.filter(is_active=True)
        }

        managers = (
            User.objects.filter(is_staff=True, is_superuser=False)
            .select_related('manager_profile', 'manager_profile__restaurant', 'manager_profile__branch')
            .prefetch_related('groups')
            .order_by('username')
        )

        results = []
        for u in managers:
            restaurant = _resolve_manager_restaurant(u, active_restaurants_map=restaurants_map)
            if not restaurant or not restaurant.is_active:
                continue
            results.append(_serialize_manager(u, restaurant=restaurant))
        return Response(results)


class AdminManagerDetailView(APIView):
    """
    GET / PATCH / DELETE /api/admin/managers/<pk>/
    Super admin only.
    """
    permission_classes = [IsSuperUser]

    def _get_target(self, request, pk):
        target = (
            User.objects.filter(pk=pk)
            .select_related('manager_profile', 'manager_profile__restaurant', 'manager_profile__branch')
            .prefetch_related('groups')
            .first()
        )
        if not target:
            return None, Response({'error': 'Manager not found.'}, status=404)
        if target.is_superuser:
            return None, Response({'error': 'Superuser accounts cannot be modified or deleted here.'}, status=403)
        if not target.is_staff:
            return None, Response({'error': 'Manager not found.'}, status=404)
        return target, None

    def get(self, request, pk):
        target, err = self._get_target(request, pk)
        if err:
            return err
        return Response(_serialize_manager(target))

    def patch(self, request, pk):
        from django.contrib.auth.models import Group
        from django.db import transaction
        from restaurants.models import Restaurant, Branch
        from users.models import ManagerProfile

        if not isinstance(request.data, Mapping):
            return Response({'error': 'Invalid payload; expected a JSON object.'}, status=400)

        target, err = self._get_target(request, pk)
        if err:
            return err

        data = request.data
        profile = getattr(target, 'manager_profile', None)
        current_restaurant = _resolve_manager_restaurant(target)

        new_username = target.username
        if 'username' in data:
            raw_username_val = data.get('username')
            if not isinstance(raw_username_val, str):
                return Response({'error': 'Username must be a string.'}, status=400)
            raw_username = raw_username_val.strip()
            if not raw_username:
                return Response({'error': 'Username cannot be empty.'}, status=400)
            if User.objects.filter(username__iexact=raw_username).exclude(pk=target.pk).exists():
                return Response({'error': 'A user with this username already exists.'}, status=400)
            new_username = raw_username

        new_email = target.email or ''
        email_provided = 'email' in data
        if email_provided:
            raw_email_val = data.get('email')
            if raw_email_val is not None and not isinstance(raw_email_val, str):
                return Response({'error': 'email must be a string.'}, status=400)
            new_email = (raw_email_val or '').strip().lower()
            if new_email:
                try:
                    validate_email(new_email)
                except DjangoValidationError:
                    return Response({'error': 'email must be a valid email address.'}, status=400)
                if User.objects.filter(email__iexact=new_email).exclude(pk=target.pk).exists():
                    return Response({'error': 'A user with this email already exists.'}, status=400)

        notif_provided = 'notification_email' in data
        if notif_provided:
            raw_notif_val = data.get('notification_email')
            if raw_notif_val is not None and not isinstance(raw_notif_val, str):
                return Response({'error': 'notification_email must be a string.'}, status=400)
            new_notif_email = (raw_notif_val or '').strip().lower()
            if new_notif_email:
                try:
                    validate_email(new_notif_email)
                except DjangoValidationError:
                    return Response({'error': 'notification_email must be a valid email address.'}, status=400)
        else:
            new_notif_email = (
                new_email
                if email_provided
                else (profile.notification_email if profile else new_email)
            )

        target_restaurant = current_restaurant
        restaurant_changed = False
        if 'restaurant_id' in data:
            raw_rest_id = data.get('restaurant_id')
            if raw_rest_id in (None, ''):
                return Response({'error': 'restaurant_id cannot be empty.'}, status=400)
            try:
                rest_id = _parse_positive_int(raw_rest_id, 'restaurant_id')
            except ValueError as exc:
                return Response({'error': str(exc)}, status=400)
            target_restaurant = Restaurant.objects.filter(pk=rest_id).first()
            if not target_restaurant:
                return Response({'error': 'Restaurant not found.'}, status=404)
            restaurant_changed = (not current_restaurant or current_restaurant.id != target_restaurant.id)

        branch_provided = 'branch_id' in data
        clear_branch = False
        new_branch = profile.branch if profile else None
        if branch_provided:
            raw_branch_id = data.get('branch_id')
            if raw_branch_id is None or raw_branch_id == '':
                clear_branch = True
                new_branch = None
            else:
                try:
                    branch_id = _parse_positive_int(raw_branch_id, 'branch_id')
                except ValueError as exc:
                    return Response({'error': str(exc)}, status=400)
                new_branch = Branch.objects.filter(pk=branch_id).first()
                if not new_branch:
                    return Response({'error': 'Branch not found.'}, status=404)
                if target_restaurant and new_branch.restaurant_id != target_restaurant.id:
                    return Response({'error': 'Branch does not belong to the selected restaurant.'}, status=400)
                if not target_restaurant:
                    target_restaurant = new_branch.restaurant
        elif restaurant_changed and new_branch and target_restaurant and new_branch.restaurant_id != target_restaurant.id:
            return Response(
                {'error': 'Existing branch does not belong to the new restaurant. Please specify branch_id or set branch_id to null.'},
                status=400,
            )

        will_have_profile = (not clear_branch) and ((branch_provided and new_branch is not None) or (profile is not None))
        if notif_provided and not will_have_profile:
            if not email_provided:
                if new_notif_email and User.objects.filter(email__iexact=new_notif_email).exclude(pk=target.pk).exists():
                    return Response({'error': 'A user with this email already exists.'}, status=400)
                new_email = new_notif_email
            elif new_notif_email != new_email:
                return Response(
                    {'error': 'Brand managers without a branch do not support a separate notification_email; update email or match notification_email.'},
                    status=400,
                )

        new_is_active = target.is_active
        deactivating = False
        if 'is_active' in data:
            try:
                new_is_active = _parse_strict_bool(data.get('is_active'))
            except ValueError:
                return Response({'error': 'is_active must be a boolean.'}, status=400)
            if not new_is_active and target.pk == request.user.pk:
                return Response({'error': 'You cannot deactivate your own account.'}, status=403)
            if not new_is_active:
                deactivating = True

        with transaction.atomic():
            target.username = new_username
            target.email = new_email
            target.is_active = new_is_active
            target.save()

            if target_restaurant and (restaurant_changed or not target.groups.filter(name=f"manager_{target_restaurant.slug}").exists()):
                old_groups = list(target.groups.filter(name__startswith='manager_'))
                if old_groups:
                    target.groups.remove(*old_groups)
                grp, _ = Group.objects.get_or_create(name=f"manager_{target_restaurant.slug}")
                target.groups.add(grp)

            if clear_branch:
                ManagerProfile.objects.filter(user=target).delete()
            elif branch_provided and new_branch is not None:
                ManagerProfile.objects.update_or_create(
                    user=target,
                    defaults={
                        'restaurant': target_restaurant or new_branch.restaurant,
                        'branch': new_branch,
                        'notification_email': new_notif_email,
                    },
                )
            elif profile is not None:
                if target_restaurant:
                    profile.restaurant = target_restaurant
                if notif_provided or email_provided:
                    profile.notification_email = new_notif_email
                profile.save()

            if deactivating:
                from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
                for tok in OutstandingToken.objects.filter(user=target):
                    BlacklistedToken.objects.get_or_create(token=tok)

        refreshed = (
            User.objects.filter(pk=target.pk)
            .select_related('manager_profile', 'manager_profile__restaurant', 'manager_profile__branch')
            .prefetch_related('groups')
            .first()
        )
        payload = _serialize_manager(refreshed, restaurant=target_restaurant)
        payload['success'] = True
        return Response(payload, status=200)

    def delete(self, request, pk):
        from django.contrib.admin.models import LogEntry
        from django.db import transaction
        from django.db.models import Q
        from config.models import AdminAuditLog
        from orders.models import BranchCashRegister, CashSettlementLog, Order
        from restaurants.models import RestaurantMediaPost

        target, err = self._get_target(request, pk)
        if err:
            return err

        if target.pk == request.user.pk:
            return Response({'error': 'You cannot delete your own account.'}, status=403)

        has_protected_records = (
            CashSettlementLog.objects.filter(settled_by=target).exists()
            or BranchCashRegister.objects.filter(Q(submitted_by=target) | Q(verified_by=target)).exists()
            or Order.objects.filter(cancelled_by=target).exists()
            or AdminAuditLog.objects.filter(user=target).exists()
            or RestaurantMediaPost.objects.filter(created_by=target).exists()
            or LogEntry.objects.filter(user=target).exists()
        )
        if has_protected_records:
            return Response(
                {
                    'error': 'Manager has linked financial or audit records and cannot be deleted. Disable the account instead.',
                    'can_disable': True,
                },
                status=409,
            )

        username = target.username
        with transaction.atomic():
            from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
            for tok in OutstandingToken.objects.filter(user=target):
                BlacklistedToken.objects.get_or_create(token=tok)
            target.delete()

        return Response({'success': True, 'message': f'Manager {username} deleted.'}, status=200)


class AdminManagerChangePasswordView(APIView):
    """
    POST /api/admin/managers/<pk>/change-password/
    Change password for a restaurant manager.
    Super admin only.
    """
    permission_classes = [IsSuperUser]

    def post(self, request, pk):
        from config.jwt_auth import revoke_all_user_tokens
        try:
            user = User.objects.get(pk=pk, is_staff=True, is_superuser=False)
        except User.DoesNotExist:
            return Response({'error': 'Manager not found'}, status=404)

        new_password = request.data.get('password', '').strip()
        if not new_password:
            return Response({'error': 'Password is required.'}, status=400)

        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as e:
            return Response({'error': '; '.join(e.messages)}, status=400)

        user.set_password(new_password)
        user.must_change_password = True
        user.save()
        revoke_all_user_tokens(user)

        return Response({
            'success': True,
            'message': f"Password for {user.username} has been changed successfully!"
        })


class UserFirstPasswordChangeView(APIView):
    """
    POST /api/users/change-password/
    Authenticated manager changes their temporary password on first login.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        from config.jwt_auth import revoke_all_user_tokens
        user = request.user
        old_password = request.data.get('old_password', '').strip()
        new_password = request.data.get('new_password', '').strip()

        if not new_password or len(new_password) < 6:
            return Response({'error': 'New password must be at least 6 characters long.'}, status=400)

        if not user.check_password(old_password):
            return Response({'error': 'Incorrect current password.'}, status=400)

        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as e:
            return Response({'error': '; '.join(e.messages)}, status=400)

        user.set_password(new_password)
        user.must_change_password = False
        user.save()
        revoke_all_user_tokens(user)

        return Response({
            'success': True,
            'message': 'Password updated successfully. You may now continue using the dashboard.'
        })

