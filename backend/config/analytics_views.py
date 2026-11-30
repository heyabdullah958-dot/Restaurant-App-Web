"""
Analytics API Views — GetFood Partner
REST endpoints consumed by the React admin dashboard and Partner app.
Requires IsAdminUser (is_staff=True) permission.
"""
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAdminUser
from django.db.models import Sum, Avg, Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from datetime import timedelta
from orders.models import Order
from restaurants.models import Restaurant, Branch, BranchRider, RestaurantReview
from users.models import User, ManagerProfile


class PlatformAnalyticsView(APIView):
    """
    GET /api/analytics/platform/
    Returns platform-wide summary stats, daily trend, and per-restaurant breakdown.
    Admin/staff access only.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        if not request.user.is_superuser:
            return Response({'error': 'You do not have permission to view platform-wide analytics.'}, status=403)
        today = timezone.now().date()
        last_7 = today - timedelta(days=7)
        last_30 = today - timedelta(days=30)

        # Daily trend — last 7 days (efficient single-query approach, active restaurants only, delivered revenue)
        orders_7d_stats = Order.objects.filter(
            restaurant__is_active=True,
            created_at__date__gte=today - timedelta(days=6)
        ).annotate(
            date_only=TruncDate('created_at')
        ).values('date_only').annotate(
            order_count=Count('id'),
            revenue_sum=Sum('total', filter=Q(status='delivered'))
        )
        stats_map = {stat['date_only']: stat for stat in orders_7d_stats}

        daily_trend = []
        for i in range(6, -1, -1):
            day = today - timedelta(days=i)
            stat = stats_map.get(day)
            daily_trend.append({
                'date': day.strftime('%a'),
                'orders': stat['order_count'] if stat else 0,
                'revenue': float(stat['revenue_sum'] or 0) if stat else 0.0,
            })

        # Per-restaurant breakdown (active restaurants only, last 30 days & all-time, delivered revenue)
        restaurant_stats = Restaurant.objects.filter(is_active=True).annotate(
            orders_30d=Count(
                'orders',
                filter=Q(orders__created_at__date__gte=last_30),
                distinct=True
            ),
            revenue_30d=Sum(
                'orders__total',
                filter=Q(orders__created_at__date__gte=last_30, orders__status='delivered')
            ),
            orders_all_time=Count('orders', distinct=True),
            revenue_all_time=Sum('orders__total', filter=Q(orders__status='delivered')),
            avg_order=Avg('orders__total', filter=Q(orders__status='delivered')),
        ).values(
            'id', 'name', 'slug',
            'orders_30d', 'revenue_30d',
            'orders_all_time', 'revenue_all_time', 'avg_order'
        )

        restaurant_breakdown = [{
            'id': r['id'],
            'name': r['name'],
            'slug': r['slug'],
            'orders_30d': r['orders_30d'] or 0,
            'revenue_30d': float(r['revenue_30d'] or 0),
            'orders_all_time': r['orders_all_time'] or 0,
            'revenue_all_time': float(r['revenue_all_time'] or 0),
            'avg_order': float(r['avg_order'] or 0),
        } for r in restaurant_stats]

        restaurant_breakdown.sort(
            key=lambda r: (-r['revenue_30d'], -r['orders_30d'], -r['revenue_all_time'], (r['name'] or '').lower())
        )

        # Order status breakdown (active restaurants only)
        status_counts = Order.objects.filter(restaurant__is_active=True).values('status').annotate(count=Count('id'))
        status_map_db = {item['status']: item['count'] for item in status_counts}
        status_breakdown = {status_choice[0]: status_map_db.get(status_choice[0], 0) for status_choice in Order.STATUS_CHOICES}

        return Response({
            'summary': {
                'orders_today': Order.objects.filter(restaurant__is_active=True, created_at__date=today).count(),
                'revenue_today': float(
                    Order.objects.filter(restaurant__is_active=True, created_at__date=today, status='delivered')
                    .aggregate(Sum('total'))['total__sum'] or 0
                ),
                'orders_7d': Order.objects.filter(restaurant__is_active=True, created_at__date__gte=last_7).count(),
                'revenue_7d': float(
                    Order.objects.filter(restaurant__is_active=True, created_at__date__gte=last_7, status='delivered')
                    .aggregate(Sum('total'))['total__sum'] or 0
                ),
                'orders_30d': Order.objects.filter(restaurant__is_active=True, created_at__date__gte=last_30).count(),
                'revenue_30d': float(
                    Order.objects.filter(restaurant__is_active=True, created_at__date__gte=last_30, status='delivered')
                    .aggregate(Sum('total'))['total__sum'] or 0
                ),
                'orders_all_time': Order.objects.filter(restaurant__is_active=True).count(),
                'revenue_all_time': float(
                    Order.objects.filter(restaurant__is_active=True, status='delivered')
                    .aggregate(Sum('total'))['total__sum'] or 0
                ),
                'total_customers': User.objects.filter(is_guest=False, is_staff=False).count(),
                'total_guests': User.objects.filter(is_guest=True).count(),
                'total_loyalty_points': int(
                    User.objects.aggregate(Sum('loyalty_points'))['loyalty_points__sum'] or 0
                ),
                'total_restaurants': Restaurant.objects.filter(is_active=True).count(),
            },
            'daily_trend': daily_trend,
            'restaurant_breakdown': restaurant_breakdown,
            'status_breakdown': status_breakdown,
        })


class RestaurantAnalyticsView(APIView):
    """
    GET /api/analytics/restaurant/<restaurant_id>/
    Returns per-restaurant stats for the last 30 days.
    Admin/staff access only.
    """
    permission_classes = [IsAdminUser]

    def get(self, request, restaurant_id):
        from config.admin_utils import get_managed_restaurant, get_managed_branch
        managed_branch = None
        if not request.user.is_superuser:
            managed_branch = get_managed_branch(request.user)
            managed_restaurant = get_managed_restaurant(request.user)
            if not managed_restaurant and managed_branch:
                managed_restaurant = managed_branch.restaurant
            if not managed_restaurant or str(managed_restaurant.id) != str(restaurant_id):
                return Response({'error': 'You do not have permission to view this restaurant\'s analytics.'}, status=403)
        today = timezone.now().date()
        last_7 = today - timedelta(days=7)
        last_30 = today - timedelta(days=30)

        try:
            restaurant = Restaurant.objects.get(pk=restaurant_id)
        except Restaurant.DoesNotExist:
            return Response({'error': 'Restaurant not found'}, status=404)

        # Single-branch managers are strictly scoped to their assigned branch so sister-branch revenue never leaks
        base_orders_qs = Order.objects.filter(restaurant=restaurant)
        is_branch_scoped = bool(not request.user.is_superuser and managed_branch and managed_branch.restaurant_id == restaurant.id)
        if is_branch_scoped:
            base_orders_qs = base_orders_qs.filter(branch=managed_branch)

        summary_agg = base_orders_qs.aggregate(
            orders_today=Count('id', filter=Q(created_at__date=today)),
            orders_7d=Count('id', filter=Q(created_at__date__gte=last_7)),
            orders_30d=Count('id', filter=Q(created_at__date__gte=last_30)),
            revenue_30d=Sum('total', filter=Q(created_at__date__gte=last_30, status='delivered')),
            avg_order=Avg('total', filter=Q(created_at__date__gte=last_30, status='delivered')),
        )

        # Daily breakdown (efficient single-query approach, delivered revenue)
        restaurant_orders_7d = base_orders_qs.filter(
            created_at__date__gte=today - timedelta(days=6)
        ).annotate(
            date_only=TruncDate('created_at')
        ).values('date_only').annotate(
            order_count=Count('id'),
            revenue_sum=Sum('total', filter=Q(status='delivered'))
        )
        stats_map = {stat['date_only']: stat for stat in restaurant_orders_7d}

        daily_trend = []
        for i in range(6, -1, -1):
            day = today - timedelta(days=i)
            stat = stats_map.get(day)
            daily_trend.append({
                'date': day.strftime('%a'),
                'orders': stat['order_count'] if stat else 0,
                'revenue': float(stat['revenue_sum'] or 0) if stat else 0.0,
            })

        brand_revenue_30d = float(summary_agg['revenue_30d'] or 0)
        if is_branch_scoped:
            branches_list = list(Branch.objects.filter(id=managed_branch.id))
        else:
            branches_list = list(Branch.objects.filter(restaurant=restaurant))

        branch_ids = [b.id for b in branches_list]
        branch_30d_map = {}
        branch_manager_map = {}
        branch_riders_map = {}
        if branch_ids:
            branch_30d_rows = (
                Order.objects.filter(branch_id__in=branch_ids, created_at__date__gte=last_30)
                .values('branch_id')
                .annotate(
                    orders_count=Count('id'),
                    rev_sum=Sum('total', filter=Q(status='delivered')),
                )
            )
            branch_30d_map = {row['branch_id']: row for row in branch_30d_rows}

            for mp in (
                ManagerProfile.objects.filter(branch_id__in=branch_ids)
                .select_related('user')
                .order_by('id')
            ):
                if mp.branch_id not in branch_manager_map:
                    branch_manager_map[mp.branch_id] = mp.user.username if mp.user else 'Unassigned'

            rider_rows = (
                BranchRider.objects.filter(branch_id__in=branch_ids, is_active=True)
                .values('branch_id')
                .annotate(cnt=Count('id'))
            )
            branch_riders_map = {row['branch_id']: row['cnt'] for row in rider_rows}

        delivery_qs = Order.objects.filter(
            restaurant=restaurant,
            order_type='DELIVERY',
            status='delivered',
            delivered_at__isnull=False,
        )
        if managed_branch and managed_branch.restaurant_id == restaurant.id:
            delivery_qs = delivery_qs.filter(branch=managed_branch)

        durations = []
        branch_durations_map = {}
        for b_id, created, deliv in delivery_qs.values_list('branch_id', 'created_at', 'delivered_at'):
            if created and deliv:
                dur = max(0.0, (deliv - created).total_seconds() / 60.0)
                durations.append(dur)
                if b_id is not None:
                    branch_durations_map.setdefault(b_id, []).append(dur)

        branch_stats = []
        for b in branches_list:
            b_agg = branch_30d_map.get(b.id) or {}
            b_rev = float(b_agg.get('rev_sum') or 0)
            b_orders_count = int(b_agg.get('orders_count') or 0)
            active_riders = int(branch_riders_map.get(b.id) or 0)
            rev_share = round((b_rev / brand_revenue_30d * 100), 1) if brand_revenue_30d > 0 else 0.0
            b_deliv_durations = branch_durations_map.get(b.id, [])
            b_avg_delivery = round(sum(b_deliv_durations) / len(b_deliv_durations), 1) if b_deliv_durations else None

            branch_stats.append({
                'id': b.id,
                'name': b.name,
                'address': b.address or '',
                'phone': b.phone or '',
                'is_active': b.is_active,
                'orders_30d': b_orders_count,
                'revenue_30d': b_rev,
                'revenue_share_pct': rev_share,
                'manager_username': branch_manager_map.get(b.id, 'Unassigned'),
                'active_riders_count': active_riders,
                'avg_delivery_minutes': b_avg_delivery,
                'delivered_delivery_count': len(b_deliv_durations),
            })

        review_agg = RestaurantReview.objects.filter(restaurant=restaurant).aggregate(
            avg_rating=Avg('rating'),
            review_count=Count('id'),
        )
        verified_reviews_count = int(review_agg['review_count'] or 0)
        verified_rating = (
            round(float(review_agg['avg_rating']), 2)
            if verified_reviews_count > 0 and review_agg['avg_rating'] is not None
            else None
        )

        delivered_delivery_count = len(durations)
        avg_delivery_minutes = (
            round(sum(durations) / delivered_delivery_count, 1)
            if delivered_delivery_count > 0
            else None
        )

        return Response({
            'restaurant': {'id': restaurant.id, 'name': restaurant.name, 'slug': restaurant.slug},
            'summary': {
                'orders_today': int(summary_agg['orders_today'] or 0),
                'orders_7d': int(summary_agg['orders_7d'] or 0),
                'orders_30d': int(summary_agg['orders_30d'] or 0),
                'revenue_30d': brand_revenue_30d,
                'avg_order': float(summary_agg['avg_order'] or 0),
                'verified_rating': verified_rating,
                'verified_reviews_count': verified_reviews_count,
                'avg_delivery_minutes': avg_delivery_minutes,
                'delivered_delivery_count': delivered_delivery_count,
            },
            'daily_trend': daily_trend,
            'branches': branch_stats,
        })

