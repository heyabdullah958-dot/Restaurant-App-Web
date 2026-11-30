"""URL configuration for GetFood backend."""
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from config.views import health_check, db_debug, root_view, trigger_seed, init_db
from config.admin_views import platform_analytics
from restaurants.views import PopularTagsView, PublicSearchView, RestaurantMediaPostViewSet
from promotions.views import ActiveFlashDealsView


from django.contrib.auth.views import PasswordChangeView
from django.core.exceptions import PermissionDenied

def custom_admin_password_change(request, *args, **kwargs):
    if request.user.is_authenticated and request.user.is_staff and not request.user.is_superuser:
        raise PermissionDenied("Managers are not allowed to change their own passwords.")
    return PasswordChangeView.as_view(success_url='/admin/')(request, *args, **kwargs)

from django.http import HttpResponse

def robots_txt(request):
    content = "User-agent: *\nDisallow: /api/\nDisallow: /admin/\n"
    return HttpResponse(content, content_type='text/plain')

urlpatterns = [
    path('robots.txt', robots_txt, name='robots_txt'),
    path('', root_view, name='root'),
    path('admin/password_change/', custom_admin_password_change, name='admin_password_change'),
    path('admin/analytics/', platform_analytics, name='admin_analytics'),
    path('admin/', admin.site.urls),

    path('health/', health_check, name='health_check'),
    path('api/health/', health_check, name='api_health_check'),

    # Direct search & v1 aliases (AllowAny)
    path('api/v1/search/popular-tags/', PopularTagsView.as_view(), name='v1_popular_tags'),
    path('api/v1/search/', PublicSearchView.as_view(), name='v1_public_search'),
    path('api/v1/promotions/flash-deals/', ActiveFlashDealsView.as_view(), name='v1_flash_deals'),
    path('api/v1/dine-in-posts/', RestaurantMediaPostViewSet.as_view({'get': 'list', 'post': 'create'}), name='v1_dine_in_posts'),
    path('api/v1/dine-in-posts/<int:pk>/', RestaurantMediaPostViewSet.as_view({'get': 'retrieve', 'patch': 'partial_update', 'delete': 'destroy'}), name='v1_dine_in_post_detail'),
    path('api/search/popular-tags/', PopularTagsView.as_view(), name='api_popular_tags'),
    path('api/search/', PublicSearchView.as_view(), name='api_public_search'),

    # API App Routes
    path('api/', include('users.urls')),
    path('api/', include('restaurants.urls')),
    path('api/', include('orders.urls')),
    path('api/v1/', include('orders.urls')),
    path('api/', include('payments.urls')),
    path('api/', include('promotions.urls')),
]


# BUG-17 FIX: Serve media files & dev-only diagnostic routes in DEBUG mode strictly
if settings.DEBUG:
    urlpatterns += [
        path('api/db-debug/', db_debug, name='db_debug'),
        path('api/seed/', trigger_seed, name='trigger_seed'),
        path('api/init-db/', init_db, name='init_db'),
    ]
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
