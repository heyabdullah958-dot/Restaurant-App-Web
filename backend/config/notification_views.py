"""
Notification API View — FoodSphere
Sends Firebase Cloud Messaging (FCM) push notifications to all users or
users of a specific restaurant.

Requires FCM_SERVER_KEY in environment variables.
"""
import json
import os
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
    brand_name = order.restaurant.name if order.restaurant else "FoodSphere"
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
    brand_name = order.restaurant.name if order.restaurant else "FoodSphere"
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

    def post(self, request):
        title = request.data.get('title', '').strip()
        body = request.data.get('body', '').strip()
        target = request.data.get('target', 'all')

        if not title or not body:
            return Response({'error': 'title and body are required'}, status=400)

        # Enforce authorization before checking external service availability
        if target == 'all':
            if not request.user.is_superuser:
                return Response({'error': 'Only super administrators can broadcast notifications to all users.'}, status=403)
            topic = 'all_users'
        else:
            try:
                restaurant_id = int(target)
                if not request.user.is_superuser:
                    from config.admin_utils import get_managed_restaurant
                    managed_restaurant = get_managed_restaurant(request.user)
                    if not managed_restaurant or managed_restaurant.id != restaurant_id:
                        return Response({'error': 'You do not have permission to send notifications for this restaurant.'}, status=403)
                topic = f'restaurant_{restaurant_id}'
            except (ValueError, TypeError):
                return Response({'error': 'target must be "all" or a restaurant ID integer'}, status=400)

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
                changes={'title': title, 'body': body, 'target': str(target), 'topic': topic, 'message_id': ''},
                ip_address=request.META.get('REMOTE_ADDR'),
            )
        except Exception as audit_err:
            logger.error(f"Failed to log notification creation: {audit_err}")

        app = get_firebase_app()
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
                'title': title,
                'delivery_mode': 'in_app_feed',
                'message_id': msg_id,
                'warning': str(e),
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
            .order_by('-timestamp')[:10]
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
    Simple implementation using AdminAuditLog model.
    """
    permission_classes = [IsAdminUser]

    def get(self, request):
        from config.models import AdminAuditLog
        limit = min(int(request.query_params.get('limit', 50)), 200)
        offset = int(request.query_params.get('offset', 0))
        
        logs_qs = AdminAuditLog.objects.filter(
            action='create',
            model_name='Notification'
        ).select_related('user').order_by('-timestamp')
        
        total = logs_qs.count()
        logs = logs_qs[offset:offset + limit]

        return Response({
            'total': total,
            'limit': limit,
            'offset': offset,
            'results': [{
                'id': log.id,
                'timestamp': log.timestamp,
                'user': str(log.user) if log.user else 'Unknown',
                'title': log.changes.get('title', ''),
                'body': log.changes.get('body', ''),
                'target': log.changes.get('target', ''),
                'message_id': log.changes.get('message_id', ''),
            } for log in logs]
        })
