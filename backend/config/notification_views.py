"""
Notification API View — GetFood Partner
Sends Firebase Cloud Messaging (FCM) push notifications to all users or
users of a specific restaurant.

Requires FCM_SERVER_KEY in environment variables.
"""
import json
import os
import re
from collections.abc import Mapping
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAdminUser
import logging

logger = logging.getLogger(__name__)

def get_firebase_app():
    """Initialize Firebase Admin SDK."""
    try:
        import firebase_admin
        from firebase_admin import credentials
        
        service_account_json = os.environ.get('FCM_SERVICE_ACCOUNT_JSON', '')
        if not service_account_json:
            return None
        
        # If already initialized, return existing app instance
        try:
            return firebase_admin.get_app()
        except ValueError:
            pass
        
        cred_dict = json.loads(service_account_json)
        cred = credentials.Certificate(cred_dict)
        return firebase_admin.initialize_app(cred)
    except Exception as e:
        logger.error(f"Firebase initialization failed: {e}")
        return None


def send_post_delivery_push_notification(order):
    """
    Automated Push Notification Trigger when order status transitions to DELIVERED (or Picked Up / Served).
    Adapts title, body, and notification type based on order_type (PICKUP/TAKEAWAY vs DINE_IN vs DELIVERY).
    Data: Deep-linking payload for /order-details/{order_id}?rate=true
    """
    brand_name = order.restaurant.name if order.restaurant else "GetFood"
    disp_id = getattr(order, 'display_order_id', None) or f"#{order.id}"
    order_type = (getattr(order, 'order_type', None) or 'DELIVERY').upper()
    is_pickup = order_type in ('PICKUP', 'TAKEAWAY')

    if is_pickup:
        title = "🛍️ Order Picked Up!"
        body = f"Order {disp_id} from {brand_name} has been collected. Enjoy your meal! ⭐"
        notif_type = 'ORDER_PICKED_UP'
        audit_repr = f"Post-Pickup Push: Order {disp_id}"
        log_prefix = "Post-Pickup Push"
    elif order_type == 'DINE_IN':
        title = "🍽️ Order Served — Bon Appétit!"
        body = f"Order {disp_id} from {brand_name} has been served. Enjoy your meal! ⭐"
        notif_type = 'ORDER_SERVED'
        audit_repr = f"Post-DineIn Push: Order {disp_id}"
        log_prefix = "Post-DineIn Push"
    else:
        title = "Bon Appétit! 🍕 How was your meal?"
        body = f"Your order from {brand_name} was just delivered! Tell us how everything tasted so we can keep making your experience better. ⭐"
        notif_type = 'ORDER_DELIVERED'
        audit_repr = f"Post-Delivery Push: Order #{order.id}"
        log_prefix = "Post-Delivery Push"

    payload_data = {
        'type': notif_type,
        'order_id': str(order.id),
        'order_type': str(order_type),
        'screen': 'OrderTracking',
        'rate': 'true',
        'restaurant_name': str(brand_name)
    }

    # Log to AdminAuditLog for notification history tracking
    try:
        from config.models import AdminAuditLog
        AdminAuditLog.objects.create(
            user=getattr(order, 'user', None),
            action='create',
            model_name='Notification',
            object_id=order.id or 0,
            object_repr=audit_repr,
            changes={
                'title': title,
                'body': body,
                'target': f"order_{order.id}",
                'payload': payload_data
            },
        )
    except Exception as audit_err:
        logger.error(f"Audit log recording failed for post-delivery notification: {audit_err}")

    app = get_firebase_app()
    if not app:
        logger.info(f"[FCM Mock/Prepared] {log_prefix} for Order #{order.id}: {title} | {body}")
        return False

    try:
        from firebase_admin import messaging
        topic = f"order_{order.id}"
        message = messaging.Message(
            notification=messaging.Notification(title=title, body=body),
            data=payload_data,
            topic=topic,
        )
        response = messaging.send(message)
        logger.info(f"FCM post-completion push sent for Order #{order.id}: {response}")
        return True
    except Exception as e:
        logger.error(f"FCM post-completion push send failed for Order #{order.id}: {e}")
        return False


def send_out_for_delivery_push_notification(order):
    """
    Automated Real-time Push Notification Trigger when order status transitions to Stage 3 (OUT_FOR_DELIVERY / READY_FOR_PICKUP).
    Adapts title, body, and notification type based on order_type (PICKUP/TAKEAWAY vs DELIVERY).
    Data: Deep-linking payload for /order-tracking/{order_id}
    """
    brand_name = order.restaurant.name if order.restaurant else "GetFood"
    disp_id = getattr(order, 'display_order_id', None) or f"#{order.id}"
    order_type = (getattr(order, 'order_type', None) or 'DELIVERY').upper()
    is_pickup = order_type in ('PICKUP', 'TAKEAWAY')

    rider_name = order.rider.name if getattr(order, 'rider', None) else ""
    rider_phone = order.rider.phone if getattr(order, 'rider', None) else ""

    if is_pickup:
        title = "🛍️ Order Ready for Pickup!"
        body = f"Order {disp_id} from {brand_name} is packed and waiting at the counter."
        notif_type = 'READY_FOR_PICKUP'
        audit_repr = f"Ready For Pickup Push: Order {disp_id}"
        log_prefix = "Ready For Pickup Push"
    else:
        title = "🛵 Your Order is On Its Way!"
        body = f"Great news! Your meal from {brand_name} has been handed over to our delivery partner. Tap to open the app to track your live order or contact your rider directly! 📞"
        notif_type = 'OUT_FOR_DELIVERY'
        audit_repr = f"Out For Delivery Push: Order #{order.id}"
        log_prefix = "Out For Delivery Push"

    payload_data = {
        'type': notif_type,
        'order_id': str(order.id),
        'order_type': str(order_type),
        'screen': 'OrderTracking',
        'restaurant_name': str(brand_name),
        'rider_name': str(rider_name) if not is_pickup else "",
        'rider_phone': str(rider_phone) if not is_pickup else "",
    }

    # Log to AdminAuditLog for notification history tracking
    try:
        from config.models import AdminAuditLog
        AdminAuditLog.objects.create(
            user=getattr(order, 'user', None),
            action='create',
            model_name='Notification',
            object_id=order.id or 0,
            object_repr=audit_repr,
            changes={
                'title': title,
                'body': body,
                'target': f"order_{order.id}",
                'payload': payload_data
            },
        )
    except Exception as audit_err:
        logger.error(f"Audit log recording failed for out for delivery notification: {audit_err}")

    app = get_firebase_app()
    if not app:
        logger.info(f"[FCM Mock/Prepared] {log_prefix} for Order #{order.id}: {title} | {body}")
        return False

    try:
        from firebase_admin import messaging
        topic = f"order_{order.id}"
        message = messaging.Message(
            notification=messaging.Notification(title=title, body=body),
            data=payload_data,
            topic=topic,
        )
        response = messaging.send(message)
        logger.info(f"FCM stage-3 push sent for Order #{order.id}: {response}")
        return True
    except Exception as e:
        logger.error(f"FCM stage-3 push send failed for Order #{order.id}: {e}")
        return False




class SendNotificationView(APIView):
    permission_classes = [IsAdminUser]

    def get_throttles(self):
        from config.throttles import FCMBroadcastThrottle
        return [FCMBroadcastThrottle()]

    def post(self, request):
        from django.conf import settings as dj_settings
        from config.throttles import trusted_client_ip
        from restaurants.models import Restaurant
        from users.models import User

        if not isinstance(request.data, Mapping):
            return Response({'error': 'Invalid payload; expected a JSON object.'}, status=400)

        raw_title = request.data.get('title')
        raw_body = request.data.get('body')
        if not isinstance(raw_title, str) or not isinstance(raw_body, str):
            return Response({'error': 'title and body must be non-empty strings'}, status=400)

        title = raw_title.strip()
        body = raw_body.strip()
        target = request.data.get('target', 'all')

        if not title or not body:
            return Response({'error': 'title and body are required'}, status=400)

        # Enforce authorization and validate target before checking external service availability
        if target == 'all':
            if not request.user.is_superuser:
                return Response({'error': 'Only super administrators can broadcast notifications to all users.'}, status=403)
            topic = 'all_users'
            target_label = 'All Platform Users'
            recipient_count = User.objects.filter(
                is_active=True,
                is_guest=False,
                is_staff=False,
            ).count()
        else:
            if isinstance(target, bool):
                return Response({'error': 'target must be "all" or a positive restaurant ID integer'}, status=400)
            if isinstance(target, int):
                if target <= 0:
                    return Response({'error': 'target must be "all" or a positive restaurant ID integer'}, status=400)
                restaurant_id = target
            elif isinstance(target, str):
                t_stripped = target.strip()
                if not re.fullmatch(r'[0-9]+', t_stripped):
                    return Response({'error': 'target must be "all" or a positive restaurant ID integer'}, status=400)
                restaurant_id = int(t_stripped)
                if restaurant_id <= 0:
                    return Response({'error': 'target must be "all" or a positive restaurant ID integer'}, status=400)
            else:
                return Response({'error': 'target must be "all" or a positive restaurant ID integer'}, status=400)

            if not request.user.is_superuser:
                from config.admin_utils import get_managed_restaurant
                managed_restaurant = get_managed_restaurant(request.user)
                if not managed_restaurant or managed_restaurant.id != restaurant_id:
                    return Response({'error': 'You do not have permission to send notifications for this restaurant.'}, status=403)

            restaurant = Restaurant.objects.filter(pk=restaurant_id).first()
            if not restaurant:
                return Response({'error': 'Restaurant not found'}, status=404)

            topic = f'restaurant_{restaurant_id}'
            target_label = restaurant.name
            recipient_count = (
                User.objects.filter(
                    is_active=True,
                    is_guest=False,
                    is_staff=False,
                    orders__restaurant_id=restaurant_id,
                )
                .distinct()
                .count()
            )

        app = get_firebase_app()
        fcm_configured = bool(app)

        # Always persist broadcast to AdminAuditLog so dispatch history & live Customer App in-app feed work
        audit_log = None
        try:
            from config.models import AdminAuditLog
            audit_log = AdminAuditLog.objects.create(
                user=request.user,
                action='create',
                model_name='Notification',
                object_id=0,
                object_repr=f"Notification: {title}",
                changes={
                    'title': title,
                    'body': body,
                    'target': str(target),
                    'target_label': target_label,
                    'topic': topic,
                    'recipient_count': recipient_count,
                    'fcm_configured': fcm_configured,
                    'message_id': '',
                },
                ip_address=trusted_client_ip(request) or None,
            )
        except Exception as audit_err:
            logger.error(f"Failed to log notification creation: {audit_err}")

        if not app:
            msg_id = f"in_app_{audit_log.id if audit_log else 'queued'}"
            if audit_log:
                audit_log.changes['message_id'] = msg_id
                audit_log.changes['delivery_mode'] = 'in_app_feed'
                audit_log.save(update_fields=['changes'])
            logger.info(f"[FCM In-App Fallback] Broadcast recorded for topic '{topic}': {title}")
            return Response({
                'success': True,
                'topic': topic,
                'target_label': target_label,
                'recipient_count': recipient_count,
                'fcm_configured': fcm_configured,
                'title': title,
                'delivery_mode': 'in_app_feed',
                'message': 'Broadcast published to live in-app notification feed (FCM credentials optional).',
                'message_id': msg_id,
            })

        try:
            from firebase_admin import messaging
            message = messaging.Message(
                notification=messaging.Notification(title=title, body=body),
                data={
                    'click_action': 'FLUTTER_NOTIFICATION_CLICK',
                    'sent_by': str(request.user.username),
                    'target': str(target),
                },
                topic=topic,
            )
            response = messaging.send(message)
            if audit_log:
                audit_log.changes['message_id'] = response
                audit_log.changes['delivery_mode'] = 'fcm_and_in_app'
                audit_log.save(update_fields=['changes'])

            return Response({
                'success': True,
                'topic': topic,
                'target_label': target_label,
                'recipient_count': recipient_count,
                'fcm_configured': fcm_configured,
                'title': title,
                'delivery_mode': 'fcm_and_in_app',
                'message_id': response,
            })
        except Exception as e:
            logger.error(f"FCM send failed, falling back to in-app feed: {e}")
            msg_id = f"in_app_{audit_log.id if audit_log else 'queued'}"
            if audit_log:
                audit_log.changes['message_id'] = msg_id
                audit_log.changes['delivery_mode'] = 'in_app_feed'
                audit_log.save(update_fields=['changes'])
            return Response({
                'success': True,
                'topic': topic,
                'target_label': target_label,
                'recipient_count': recipient_count,
                'fcm_configured': fcm_configured,
                'title': title,
                'message': 'Broadcast published to live in-app notification feed.',
                'message_id': msg_id,
                **({'warning': str(e)} if dj_settings.DEBUG else {}),
            })


class PublicBroadcastListView(APIView):
    """
    GET /api/notifications/broadcasts/
    Public read-only feed of recent admin marketing broadcasts for Customer App in-app notifications.
    Excludes per-order notifications (object_id > 0).
    """
    permission_classes = []

    def get(self, request):
        from config.models import AdminAuditLog
        logs = (
            AdminAuditLog.objects.filter(
                action='create',
                model_name='Notification',
                object_id=0,
            )
            .order_by('-timestamp', '-id')[:10]
        )
        return Response({
            'success': True,
            'results': [
                {
                    'id': f"broadcast_{log.id}",
                    'title': (log.changes or {}).get('title', ''),
                    'body': (log.changes or {}).get('body', ''),
                    'target': (log.changes or {}).get('target', 'all'),
                    'created_at': log.timestamp.isoformat() if log.timestamp else None,
                }
                for log in logs
                if (log.changes or {}).get('title') and (log.changes or {}).get('body')
            ],
        })


class NotificationHistoryView(APIView):
    """
    GET /api/admin/notifications/history/
    Returns the last N notification sends stored in the audit log.
    Supports ?broadcasts_only=true (default) or ?broadcasts_only=false.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        from django.db.models import Q
        from config.models import AdminAuditLog
        from restaurants.models import Restaurant

        try:
            limit = max(1, min(int(request.query_params.get('limit', 50)), 200))
        except (ValueError, TypeError):
            limit = 50
        try:
            offset = max(0, int(request.query_params.get('offset', 0)))
        except (ValueError, TypeError):
            offset = 0

        broadcasts_only_raw = str(request.query_params.get('broadcasts_only', 'true')).strip().lower()
        broadcasts_only = broadcasts_only_raw not in ('false', '0', 'no')

        logs_qs = AdminAuditLog.objects.filter(
            action='create',
            model_name='Notification'
        ).select_related('user').order_by('-timestamp', '-id')

        if broadcasts_only:
            logs_qs = logs_qs.filter(
                Q(object_id='0') | Q(object_id=0) | Q(object_id__isnull=True)
            ).filter(
                Q(changes__target__isnull=True) | ~Q(changes__target__startswith='order_')
            )

        # Strict tenant/branch scoping for non-superuser managers
        if not request.user.is_superuser:
            from config.admin_utils import get_managed_branch, get_managed_restaurant
            from orders.models import Order
            managed_branch = get_managed_branch(request.user)
            managed_restaurant = get_managed_restaurant(request.user) or (managed_branch.restaurant if managed_branch else None)
            if not managed_restaurant:
                return Response({'error': 'You do not have permission to view notification logs.'}, status=403)

            tenant_q = (
                Q(changes__target=str(managed_restaurant.id))
                | Q(changes__topic=f"restaurant_{managed_restaurant.id}")
            )
            if not broadcasts_only:
                allowed_orders = Order.objects.filter(branch=managed_branch) if managed_branch else Order.objects.filter(restaurant=managed_restaurant)
                allowed_ids = list(allowed_orders.order_by('-id').values_list('id', flat=True)[:500])
                allowed_str_ids = [str(oid) for oid in allowed_ids]
                allowed_order_targets = [f"order_{oid}" for oid in allowed_ids]
                if allowed_str_ids:
                    tenant_q = tenant_q | Q(object_id__in=allowed_str_ids) | Q(changes__target__in=allowed_order_targets)

            logs_qs = logs_qs.filter(tenant_q)

        total = logs_qs.count()
        logs = list(logs_qs[offset:offset + limit])

        missing_rest_ids = set()
        for log in logs:
            changes = log.changes or {}
            if not changes.get('target_label'):
                t_val = str(changes.get('target', '')).strip()
                if t_val.isascii() and t_val.isdigit():
                    missing_rest_ids.add(int(t_val))

        restaurants_bulk = Restaurant.objects.in_bulk(missing_rest_ids) if missing_rest_ids else {}

        results = []
        for log in logs:
            changes = log.changes or {}
            target_val = str(changes.get('target', ''))
            target_label = changes.get('target_label')
            if not target_label:
                if target_val == 'all':
                    target_label = 'All Platform Users'
                elif target_val.isascii() and target_val.isdigit():
                    rest_obj = restaurants_bulk.get(int(target_val))
                    target_label = rest_obj.name if rest_obj else f"Restaurant #{target_val}"
                else:
                    target_label = target_val

            results.append({
                'id': log.id,
                'timestamp': log.timestamp,
                'user': str(log.user) if log.user else 'Unknown',
                'title': changes.get('title', ''),
                'body': changes.get('body', ''),
                'target': target_val,
                'target_label': target_label,
                'delivery_mode': changes.get('delivery_mode', ''),
                'recipient_count': changes.get('recipient_count'),
                'fcm_configured': changes.get('fcm_configured'),
                'message_id': changes.get('message_id', ''),
            })

        return Response({
            'total': total,
            'limit': limit,
            'offset': offset,
            'results': results,
        })
