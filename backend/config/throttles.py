from rest_framework.throttling import AnonRateThrottle, UserRateThrottle


def trusted_client_ip(request) -> str:
    """
    Extract the trusted client IP behind a single reverse proxy (Heroku Router).
    Heroku appends the connecting client IP to the rightmost position of
    X-Forwarded-For, whereas leftmost entries are trivially client-spoofable.
    """
    xff = (request.META.get('HTTP_X_FORWARDED_FOR') or '').strip()
    if xff:
        parts = [part.strip() for part in xff.split(',') if part.strip()]
        if parts:
            return parts[-1]
    return (request.META.get('REMOTE_ADDR') or '').strip()


class GuestAuthThrottle(AnonRateThrottle):
    """
    Relaxed throttle for guest account creation to support mobile app usage and testing.
    Limits to 300 guest accounts per IP per hour.
    """
    scope = 'guest_auth'
    rate = '300/hour'


class OrderCreateThrottle(UserRateThrottle):
    """
    Strict throttle class for limiting order creation requests.
    Uses 'order_create' scope defined in settings.py.
    """
    scope = 'order_create'


class OrderTrackingThrottle(AnonRateThrottle):
    """
    Throttles unauthenticated or guest order tracking lookups to prevent brute-force order scraping.
    Allows up to 120 requests/minute per IP (supports polling while blocking bots).
    """
    scope = 'order_tracking'
    rate = '120/minute'


class RegistrationRateThrottle(AnonRateThrottle):
    """
    Prevents scripted bot registration and welcome bonus point farming.
    Limits to 30 registrations per IP per hour.
    """
    scope = 'registration'
    rate = '30/hour'


class PasswordResetRateThrottle(AnonRateThrottle):
    """
    Prevents automated password reset email bombing and SMTP resource exhaustion.
    Limits to 10 password reset requests per IP per hour.
    """
    scope = 'password_reset'
    rate = '10/hour'


class PasswordResetConfirmThrottle(AnonRateThrottle):
    """
    Protects password reset confirmation against automated token guessing.
    """
    scope = 'password_reset_confirm'
    rate = '10/hour'


class LoginRateThrottle(AnonRateThrottle):
    """
    Protects credential login against automated password brute-forcing and credential stuffing.
    """
    scope = 'auth_login'
    rate = '10/minute'


class GoogleAuthThrottle(AnonRateThrottle):
    """
    Protects server-side Google ID token verification against automated spam.
    Limits to 60 requests per IP per hour.
    """
    scope = 'google_auth'
    rate = '60/hour'


class FCMBroadcastThrottle(UserRateThrottle):
    """
    Limits push notification broadcast dispatches to prevent spam or quota exhaustion.
    """
    scope = 'fcm_broadcast'
    rate = '15/hour'
