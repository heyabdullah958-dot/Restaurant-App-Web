"""
Analytics API Views — FoodSphere
REST endpoints consumed by the React admin dashboard.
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
from restaurants.models import Restaurant, Branch, BranchRider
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
        if not request.user.is_superuser:
            from config.admin_utils import get_managed_restaurant
            managed_restaurant = get_managed_restaurant(request.user)
            if not managed_restaurant or str(managed_restaurant.id) != str(restaurant_id):
                return Response({'error': 'You do not have permission to view this restaurant\'s analytics.'}, status=403)
        today = timezone.now().date()
        last_7 = today - timedelta(days=7)
        last_30 = today - timedelta(days=30)

        try:
            restaurant = Restaurant.objects.get(pk=restaurant_id)
        except Restaurant.DoesNotExist:
            return Response({'error': 'Restaurant not found'}, status=404)

        orders_30d = Order.objects.filter(restaurant=restaurant, created_at__date__gte=last_30)

        # Daily breakdown (efficient single-query approach, delivered revenue)
        restaurant_orders_7d = Order.objects.filter(
            restaurant=restaurant,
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

        brand_revenue_30d = float(orders_30d.filter(status='delivered').aggregate(Sum('total'))['total__sum'] or 0)
        from config.admin_utils import get_managed_branch
        managed_branch = get_managed_branch(request.user) if not request.user.is_superuser else None
        if managed_branch and managed_branch.restaurant_id == restaurant.id:
            branches = Branch.objects.filter(id=managed_branch.id)
        else:
            branches = Branch.objects.filter(restaurant=restaurant)
        branch_stats = []

        for b in branches:
            b_orders_30d = Order.objects.filter(branch=b, created_at__date__gte=last_30)
            b_rev = float(b_orders_30d.filter(status='delivered').aggregate(Sum('total'))['total__sum'] or 0)
            b_orders_count = b_orders_30d.count()
            manager = ManagerProfile.objects.filter(branch=b).first()
            active_riders = BranchRider.objects.filter(branch=b, is_active=True).count()
            rev_share = round((b_rev / brand_revenue_30d * 100), 1) if brand_revenue_30d > 0 else 0.0

            branch_stats.append({
                'id': b.id,
                'name': b.name,
                'address': b.address or '',
                'phone': b.phone or '',
                'is_active': b.is_active,
                'orders_30d': b_orders_count,
                'revenue_30d': b_rev,
                'revenue_share_pct': rev_share,
                'manager_username': manager.user.username if manager and manager.user else 'Unassigned',
                'active_riders_count': active_riders,
            })

        return Response({
            'restaurant': {'id': restaurant.id, 'name': restaurant.name, 'slug': restaurant.slug},
            'summary': {
                'orders_today': Order.objects.filter(restaurant=restaurant, created_at__date=today).count(),
                'orders_7d': Order.objects.filter(restaurant=restaurant, created_at__date__gte=last_7).count(),
                'orders_30d': orders_30d.count(),
                'revenue_30d': brand_revenue_30d,
                'avg_order': float(orders_30d.filter(status='delivered').aggregate(Avg('total'))['total__avg'] or 0),
            },
            'daily_trend': daily_trend,
            'branches': branch_stats,
        })

