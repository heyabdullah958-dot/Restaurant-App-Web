from django.urls import path
from .views import UserRegisterView, GuestAuthView, GoogleAuthView, UserProfileView, LoyaltyHistoryView, CustomTokenObtainPairView, CustomTokenRefreshView, LogoutView, ChangeOwnPasswordView, ForgotPasswordView, ResetPasswordConfirmView
from .admin_views import (
    AdminCustomerListView,
    AdminCustomerLoyaltyView,
    AdminCustomerDetailView,
    AdminManagerListView,
    AdminManagerDetailView,
    AdminManagerChangePasswordView,
    AdminManagerCreateView,
    UserFirstPasswordChangeView,
)
from config.analytics_views import PlatformAnalyticsView, RestaurantAnalyticsView
from config.notification_views import SendNotificationView, NotificationHistoryView, PublicBroadcastListView

urlpatterns = [
    # Auth endpoints
    path('auth/register/', UserRegisterView.as_view(), name='auth_register'),
    path('auth/login/', CustomTokenObtainPairView.as_view(), name='auth_login'),
    path('auth/google/', GoogleAuthView.as_view(), name='auth_google'),
    path('auth/guest/', GuestAuthView.as_view(), name='auth_guest'),
    path('auth/refresh/', CustomTokenRefreshView.as_view(), name='auth_refresh'),

    path('auth/logout/', LogoutView.as_view(), name='auth_logout'),
    path('auth/forgot-password/', ForgotPasswordView.as_view(), name='auth_forgot_password'),
    path('auth/reset-password-confirm/', ResetPasswordConfirmView.as_view(), name='auth_reset_password_confirm'),


    # User profile & loyalty
    path('users/profile/', UserProfileView.as_view(), name='user_profile'),
    path('users/loyalty/', LoyaltyHistoryView.as_view(), name='user_loyalty'),
    path('users/change-password/', UserFirstPasswordChangeView.as_view(), name='user_change_password'),


    # ── Admin Customer Management ──────────────────────────
    path('admin/customers/', AdminCustomerListView.as_view(), name='admin_customer_list'),
    path('admin/customers/<int:pk>/', AdminCustomerDetailView.as_view(), name='admin_customer_detail'),
    path('admin/customers/<int:pk>/loyalty/', AdminCustomerLoyaltyView.as_view(), name='admin_customer_loyalty'),

    # ── Admin Manager Management ───────────────────────────
    path('managers/', AdminManagerListView.as_view(), name='manager_list'),
    path('admin/managers/', AdminManagerListView.as_view(), name='admin_manager_list'),
    path('admin/managers/create/', AdminManagerCreateView.as_view(), name='admin_manager_create'),
    path('admin/managers/<int:pk>/', AdminManagerDetailView.as_view(), name='admin_manager_detail'),
    path('admin/managers/<int:pk>/change-password/', AdminManagerChangePasswordView.as_view(), name='admin_manager_change_password'),


    # ── Analytics API ──────────────────────────────────────
    path('analytics/platform/', PlatformAnalyticsView.as_view(), name='analytics_platform'),
    path('analytics/restaurant/<int:restaurant_id>/', RestaurantAnalyticsView.as_view(), name='analytics_restaurant'),

    # ── Notifications ──────────────────────────────────────
    path('admin/notifications/send/', SendNotificationView.as_view(), name='admin_notify_send'),
    path('admin/notifications/history/', NotificationHistoryView.as_view(), name='admin_notify_history'),
    path('notifications/broadcasts/', PublicBroadcastListView.as_view(), name='public_notify_broadcasts'),
]
