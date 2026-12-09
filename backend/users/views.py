import logging
import re
import uuid
import secrets

logger = logging.getLogger(__name__)
from django.db import IntegrityError, transaction
from django.db.models import F
from rest_framework import status, permissions
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth import get_user_model
from rest_framework_simplejwt.views import TokenObtainPairView
from .serializers import (
    UserSerializer,
    UserRegisterSerializer,
    LoyaltyTransactionSerializer,
    CustomTokenObtainPairSerializer,
    HardenedTokenRefreshSerializer,
)
from .models import LoyaltyTransaction
from config.throttles import (
    GuestAuthThrottle,
    RegistrationRateThrottle,
    PasswordResetRateThrottle,
    PasswordResetConfirmThrottle,
    LoginRateThrottle,
    GoogleAuthThrottle,
)
from config.jwt_auth import issue_jwt_pair_for_user, revoke_all_user_tokens
from django.contrib.auth.tokens import default_token_generator
from django.utils import timezone
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from django.utils.encoding import force_bytes
from django.core.mail import send_mail
from django.conf import settings

User = get_user_model()

def get_tokens_for_user(user):
    return issue_jwt_pair_for_user(user)

class CustomTokenObtainPairView(TokenObtainPairView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [LoginRateThrottle]
    serializer_class = CustomTokenObtainPairSerializer

from rest_framework_simplejwt.views import TokenRefreshView

class CustomTokenRefreshView(TokenRefreshView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    serializer_class = HardenedTokenRefreshSerializer


def _award_welcome_bonus(user):
    """Award platform welcome bonus loyalty points to a newly registered customer."""
    try:
        from restaurants.models import PlatformSettings
        ps = PlatformSettings.get_settings()
        if ps.welcome_bonus_points > 0:
            User.objects.filter(pk=user.pk).update(
                loyalty_points=F('loyalty_points') + ps.welcome_bonus_points
            )
            user.refresh_from_db()
            LoyaltyTransaction.objects.create(
                user=user,
                points=ps.welcome_bonus_points,
                transaction_type='earned',
                description=f'Welcome Bonus for registering on GetFood ({ps.welcome_bonus_points} pts)'
            )
    except Exception as e:
        logger.error(f"Failed to award welcome bonus: {e}")


class UserRegisterView(APIView):
    throttle_classes = [RegistrationRateThrottle]
    authentication_classes = []
    permission_classes = [permissions.AllowAny]


    def post(self, request):
        serializer = UserRegisterSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            # Security Fix (GF-HIGH-02): Do NOT auto-claim unverified historical guest orders by phone number on signup.
            _award_welcome_bonus(user)

            tokens = get_tokens_for_user(user)
            return Response({
                'success': True,
                'message': 'User registered successfully',
                'data': {
                    'user': UserSerializer(user).data,
                    'tokens': tokens
                }
            }, status=status.HTTP_201_CREATED)
        # Format validation errors cleanly into standard response contract
        err_msgs = []
        for field, err_list in serializer.errors.items():
            if isinstance(err_list, list):
                err_msgs.append(f"{field}: {', '.join(str(e) for e in err_list)}")
            else:
                err_msgs.append(f"{field}: {str(err_list)}")
        return Response({
            'success': False,
            'message': '; '.join(err_msgs) if err_msgs else 'Registration failed',
            'errors': serializer.errors
        }, status=status.HTTP_400_BAD_REQUEST)

class GuestAuthView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [GuestAuthThrottle]


    def post(self, request):
        # Create a unique guest user
        guest_uuid = uuid.uuid4().hex[:12]
        username = f"guest_{guest_uuid}"
        user = User.objects.create_user(
            username=username,
            password=secrets.token_urlsafe(16),
            is_guest=True
        )

        tokens = get_tokens_for_user(user)
        return Response({
            'success': True,
            'message': 'Guest access generated',
            'data': {
                'user': UserSerializer(user).data,
                'tokens': tokens
            }
        }, status=status.HTTP_201_CREATED)

class UserProfileView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        serializer = UserSerializer(request.user)
        return Response({
            'success': True,
            'data': serializer.data
        })

    def put(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response({
                'success': True,
                'message': 'Profile updated successfully',
                'data': serializer.data
            })
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    patch = put

    def delete(self, request):
        user = request.user
        if user.is_staff or user.is_superuser:
            return Response({
                'success': False,
                'message': 'Staff and manager accounts cannot be deleted from the customer app.'
            }, status=status.HTTP_403_FORBIDDEN)

        if user.is_guest:
            return Response({
                'success': False,
                'message': 'Guest sessions cannot be deleted.'
            }, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            from orders.models import Order
            Order.objects.filter(user=user).update(
                user=None,
                guest_name='Deleted User',
                guest_phone='',
                delivery_address='[Deleted]',
                delivery_lat=None,
                delivery_lng=None,
                special_instructions='',
            )

            try:
                from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
                for outstanding in OutstandingToken.objects.filter(user=user):
                    BlacklistedToken.objects.get_or_create(token=outstanding)
            except Exception as e:
                logger.warning(f"Failed to blacklist tokens during account deletion for user_id={user.pk}: {e}")

            user.delete()

        return Response({
            'success': True,
            'message': 'Your account has been permanently deleted.'
        }, status=status.HTTP_200_OK)

class LoyaltyHistoryView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        transactions = LoyaltyTransaction.objects.filter(user=request.user).order_by('-created_at')
        serializer = LoyaltyTransactionSerializer(transactions, many=True)
        return Response({
            'success': True,
            'data': {
                'loyalty_points': request.user.loyalty_points,
                'transactions': serializer.data
            }
        })

from rest_framework_simplejwt.exceptions import TokenError

class LogoutView(APIView):
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):

        try:
            refresh_token = request.data.get('refresh')
            if not refresh_token:
                return Response({
                    'success': False,
                    'message': 'Refresh token is required'
                }, status=status.HTTP_400_BAD_REQUEST)
                
            token = RefreshToken(refresh_token)
            token.blacklist()
            return Response({
                'success': True,
                'message': 'Successfully logged out'
            }, status=status.HTTP_200_OK)
        except TokenError:
            # Token is already invalid, expired, or blacklisted.
            # Return success anyway to ensure logout idempotency.
            return Response({
                'success': True,
                'message': 'Token is already invalid or blacklisted, logged out successfully'
            }, status=status.HTTP_200_OK)


class ChangeOwnPasswordView(APIView):
    """
    POST /api/users/change-password/
    Change password for the currently logged in user.
    Requires authentication (IsAuthenticated).
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        new_password = request.data.get('password', '').strip()
        if not new_password:
            return Response({'error': 'Password is required.'}, status=400)

        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError

        try:
            validate_password(new_password, request.user)
        except DjangoValidationError as e:
            return Response({'error': '; '.join(e.messages)}, status=400)

        user = request.user
        if user.is_staff and not user.is_superuser:
            return Response({'error': 'Managers are not allowed to change their own passwords.'}, status=403)

        user.set_password(new_password)
        user.save()
        revoke_all_user_tokens(user)

        return Response({
            'success': True,
            'message': 'Your password has been changed successfully!'
        })


class ForgotPasswordView(APIView):
    throttle_classes = [PasswordResetRateThrottle]
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):

        email = (request.data.get('email') or '').strip()
        if not email:
            return Response({'error': 'Email address is required.'}, status=400)
            
        User = get_user_model()
        user = User.objects.filter(
            email__iexact=email,
            is_active=True,
            is_guest=False,
        ).order_by('id').first()
        if not user:
            return Response({
                'success': True,
                'message': 'If this email is registered, a password reset link has been sent to it!'
            })

        # Security Fix (GF-HIGH-06): Staff/superuser accounts cannot reset passwords via public email flow.
        if user.is_staff or user.is_superuser:
            logger.warning(f"Blocked public ForgotPassword attempt for staff/superuser account id={user.pk}")
            return Response({
                'success': True,
                'message': 'If this email is registered, a password reset link has been sent to it!'
            })
            
        token = default_token_generator.make_token(user)
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        
        redirect_url = request.data.get('redirect_url')
        client_type = request.data.get('client_type')
        origin = request.headers.get('Origin') or request.headers.get('Referer')

        ALLOWED_RESET_HOSTS = {
            'admin.getfoodpk.com',
            'getfoodpk.com',
            'www.getfoodpk.com',
        }
        if settings.DEBUG:
            ALLOWED_RESET_HOSTS.update({'localhost', '127.0.0.1'})

        safe_base_url = None
        if redirect_url:
            from urllib.parse import urlparse
            try:
                parsed = urlparse(str(redirect_url).strip())
                if parsed.scheme == 'foodsphere' and (parsed.netloc == 'reset-password' or parsed.path == '/reset-password'):
                    safe_base_url = redirect_url
                elif parsed.scheme in ('http', 'https'):
                    hostname = (parsed.hostname or '').lower()
                    if hostname in ALLOWED_RESET_HOSTS:
                        safe_base_url = f"{parsed.scheme}://{parsed.netloc}{parsed.path}"
            except Exception:
                safe_base_url = None
        elif client_type == 'mobile':
            safe_base_url = 'foodsphere://reset-password'
        elif origin:
            from urllib.parse import urlparse
            try:
                parsed_orig = urlparse(origin)
                hostname_orig = (parsed_orig.hostname or '').lower()
                if hostname_orig in ALLOWED_RESET_HOSTS:
                    safe_base_url = f"{parsed_orig.scheme}://{parsed_orig.netloc}/reset-password"
            except Exception:
                safe_base_url = None

        if safe_base_url:
            sep = '&' if '?' in safe_base_url else '?'
            reset_link = f"{safe_base_url}{sep}uid={uid}&token={token}"
        else:
            reset_link = f"https://admin.getfoodpk.com/reset-password?uid={uid}&token={token}"
        
        subject = "Reset Your GetFood Password"
        message = f"""Hi {user.username},

We received a request to reset the password for your GetFood account.
Please click the link below to set a new password:

{reset_link}

If you did not request this, you can safely ignore this email.

Best regards,
The GetFood Team
"""
        
        try:
            send_mail(
                subject,
                message,
                settings.DEFAULT_FROM_EMAIL or 'support@getfoodpk.com',
                [email],
                fail_silently=False,
            )
            email_sent = True
        except Exception as e:
            logger.error(f"SMTP Failed, could not send email to {email}: {e}")
            email_sent = False

        response_data = {
            'success': True,
            'message': 'If this email is registered, a password reset link has been sent to it!',
        }

        if settings.DEBUG and not email_sent:
            response_data['debug_reset_link'] = reset_link
            response_data['email_sent'] = email_sent

        return Response(response_data)


class ResetPasswordConfirmView(APIView):
    throttle_classes = [PasswordResetConfirmThrottle]
    authentication_classes = []
    permission_classes = [permissions.AllowAny]

    def post(self, request):

        uidb64 = request.data.get('uid')
        token = request.data.get('token')
        new_password = request.data.get('password')
        
        if not uidb64 or not token or not new_password:
            return Response({'error': 'All fields (uid, token, password) are required.'}, status=400)

        cleaned_password = str(new_password).strip()
        if len(cleaned_password) < 6:
            return Response({'error': 'Password must be at least 6 characters long.'}, status=400)
            
        User = get_user_model()
        try:
            uid = urlsafe_base64_decode(uidb64).decode()
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            return Response({'error': 'Invalid reset link or user does not exist.'}, status=400)

        if user.is_staff or user.is_superuser:
            return Response({'error': 'Staff and administrator passwords cannot be reset via public reset links.'}, status=403)
            
        if not default_token_generator.check_token(user, token):
            return Response({'error': 'The reset link is invalid or has expired.'}, status=400)

        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError
        try:
            validate_password(cleaned_password, user=user)
        except DjangoValidationError as e:
            return Response({'error': '; '.join(e.messages)}, status=400)
            
        user.set_password(cleaned_password)
        user.save()
        revoke_all_user_tokens(user)
        
        return Response({
            'success': True,
            'message': 'Your password has been reset successfully! You can now log in.'
        })


def _get_allowed_google_client_ids():
    """Return configured Google OAuth Client IDs at request time for runtime/test overrides."""
    web_cid = str(getattr(settings, 'GOOGLE_WEB_CLIENT_ID', '') or '').strip()
    configured = list(getattr(settings, 'GOOGLE_ALLOWED_CLIENT_IDS', []) or [])
    merged = ([web_cid] if web_cid else []) + [str(c).strip() for c in configured if str(c).strip()]
    return list(dict.fromkeys(merged))


def _generate_unique_google_username(email):
    """Build a collision-safe username derived from the verified Google email local part."""
    local_part = (email.split('@')[0] if '@' in email else email) or 'customer'
    cleaned = re.sub(r'[^a-zA-Z0-9_]', '_', local_part).strip('_')[:20]
    base = cleaned or 'customer'
    candidate = base
    while User.objects.filter(username__iexact=candidate).exists():
        candidate = f"{base[:16]}_{secrets.token_hex(3)}"
    return candidate


def _extract_google_names(idinfo):
    """Extract first and last names cleanly from verified Google ID token claims."""
    given_name = str(idinfo.get('given_name') or '').strip()[:150]
    family_name = str(idinfo.get('family_name') or '').strip()[:150]
    if not given_name and not family_name:
        full_name = str(idinfo.get('name') or '').strip()
        if full_name:
            parts = full_name.split(None, 1)
            given_name = parts[0][:150]
            if len(parts) > 1:
                family_name = parts[1][:150]
    return given_name, family_name


def _validate_customer_google_account(user):
    """Ensure staff/superusers and disabled accounts cannot authenticate via customer Google Sign-In."""
    if user.is_staff or user.is_superuser:
        return Response({
            'success': False,
            'message': 'Staff and manager accounts cannot sign in with Google here. Please use the GetFood Partner portal.'
        }, status=status.HTTP_403_FORBIDDEN)
    if not user.is_active:
        return Response({
            'success': False,
            'message': 'This account is inactive. Please contact support.'
        }, status=status.HTTP_403_FORBIDDEN)
    return None


class GoogleAuthView(APIView):
    """
    POST /api/auth/google/
    Verify a native Google Sign-In ID token server-side and authenticate/register a customer.
    """
    authentication_classes = []
    permission_classes = [permissions.AllowAny]
    throttle_classes = [GoogleAuthThrottle]

    def post(self, request):
        allowed_client_ids = _get_allowed_google_client_ids()
        if not allowed_client_ids:
            return Response({
                'success': False,
                'message': 'Google Sign-In is not configured on the server yet.'
            }, status=status.HTTP_503_SERVICE_UNAVAILABLE)

        raw_token = request.data.get('id_token')
        if not isinstance(raw_token, str) or not raw_token.strip():
            return Response({
                'success': False,
                'message': 'Google id_token is required.'
            }, status=status.HTTP_400_BAD_REQUEST)

        from google.oauth2 import id_token as google_id_token
        from google.auth.transport import requests as google_requests

        audience = allowed_client_ids[0] if len(allowed_client_ids) == 1 else None
        try:
            idinfo = google_id_token.verify_oauth2_token(
                raw_token.strip(),
                google_requests.Request(),
                audience=audience,
            )
        except ValueError as e:
            logger.warning(f"Google ID token verification rejected: {e}")
            return Response({
                'success': False,
                'message': 'Invalid or expired Google sign-in token.'
            }, status=status.HTTP_401_UNAUTHORIZED)
        except Exception as e:
            logger.error(f"Unexpected error verifying Google ID token: {e}")
            return Response({
                'success': False,
                'message': 'Unable to verify Google sign-in token. Please try again.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        if not isinstance(idinfo, dict):
            return Response({
                'success': False,
                'message': 'Invalid Google sign-in token payload.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        aud = str(idinfo.get('aud') or '').strip()
        if aud not in allowed_client_ids:
            logger.warning("Google ID token rejected: audience mismatch.")
            return Response({
                'success': False,
                'message': 'Invalid or expired Google sign-in token.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        iss = str(idinfo.get('iss') or '').strip()
        if iss not in ('accounts.google.com', 'https://accounts.google.com'):
            logger.warning("Google ID token rejected: invalid issuer.")
            return Response({
                'success': False,
                'message': 'Invalid or expired Google sign-in token.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        if idinfo.get('email_verified') is not True:
            return Response({
                'success': False,
                'message': 'Google account email must be verified.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        google_sub = str(idinfo.get('sub') or '').strip()
        email = str(idinfo.get('email') or '').strip().lower()
        if not google_sub or not email:
            return Response({
                'success': False,
                'message': 'Google account did not return required email identity claims.'
            }, status=status.HTTP_401_UNAUTHORIZED)

        given_name, family_name = _extract_google_names(idinfo)
        is_new_user = False

        with transaction.atomic():
            user = User.objects.filter(google_sub=google_sub).first()

            if user is None:
                email_matches = list(User.objects.filter(email__iexact=email)[:2])
                if len(email_matches) > 1:
                    return Response({
                        'success': False,
                        'message': 'Multiple accounts use this email. Please sign in with username or contact support.'
                    }, status=status.HTTP_409_CONFLICT)

                if len(email_matches) == 1:
                    existing = email_matches[0]
                    blocked_resp = _validate_customer_google_account(existing)
                    if blocked_resp is not None:
                        return blocked_resp

                    if existing.google_sub and existing.google_sub != google_sub:
                        return Response({
                            'success': False,
                            'message': 'This email is already linked to another Google account.'
                        }, status=status.HTTP_409_CONFLICT)

                    was_unlinked = not existing.google_sub
                    update_fields = ['google_sub', 'is_guest']
                    existing.google_sub = google_sub
                    existing.is_guest = False
                    if was_unlinked:
                        existing.password_changed_at = timezone.now()
                        update_fields.append('password_changed_at')
                    if not existing.first_name and given_name:
                        existing.first_name = given_name
                        update_fields.append('first_name')
                    if not existing.last_name and family_name:
                        existing.last_name = family_name
                        update_fields.append('last_name')
                    existing.save(update_fields=update_fields)
                    if was_unlinked:
                        revoke_all_user_tokens(existing)
                    user = existing
                else:
                    try:
                        with transaction.atomic():
                            new_user = User(
                                username=_generate_unique_google_username(email),
                                email=email,
                                first_name=given_name,
                                last_name=family_name,
                                google_sub=google_sub,
                                is_guest=False,
                                is_active=True,
                            )
                            new_user.set_unusable_password()
                            new_user.save()
                        user = new_user
                        is_new_user = True
                    except IntegrityError:
                        user = User.objects.filter(google_sub=google_sub).first()
                        if user is None:
                            user = User.objects.filter(email__iexact=email).first()
                        if user is None:
                            return Response({
                                'success': False,
                                'message': 'Could not complete Google Sign-In. Please try again.'
                            }, status=status.HTTP_409_CONFLICT)

            blocked_resp = _validate_customer_google_account(user)
            if blocked_resp is not None:
                return blocked_resp

            if is_new_user:
                _award_welcome_bonus(user)

        tokens = get_tokens_for_user(user)
        return Response({
            'success': True,
            'message': 'Signed in with Google successfully',
            'data': {
                'user': UserSerializer(user).data,
                'tokens': tokens,
                'is_new_user': is_new_user,
            }
        }, status=status.HTTP_201_CREATED if is_new_user else status.HTTP_200_OK)


