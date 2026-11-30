"""
Hardened JWT Authentication & Session Revocation Utilities for GetFood.

Enforces:
  1. Disabled accounts (`is_active=False`) are immediately rejected on every API call.
  2. Tokens minted prior to `user.password_changed_at` (via microsecond `pwd_ts` claim
     or `iat` fallback) are immediately rejected even before 30-minute access expiry.
  3. Refresh token rotation + server-side `OutstandingToken` blacklisting on password
     reset/change or manager deactivation.
"""
import logging
from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken
from rest_framework_simplejwt.tokens import RefreshToken

logger = logging.getLogger(__name__)


def get_user_pwd_ts(user) -> int:
    """Return microsecond Unix timestamp of user.password_changed_at, or 0 if unset."""
    pwd_changed = getattr(user, 'password_changed_at', None)
    if pwd_changed is None:
        return 0
    return int(pwd_changed.timestamp() * 1_000_000)


def stamp_token_claims(refresh_token: RefreshToken, user) -> RefreshToken:
    """Stamp role, tenant, and password-generation claims onto a RefreshToken."""
    refresh_token['username'] = user.username
    refresh_token['is_staff'] = bool(user.is_staff)
    refresh_token['is_superuser'] = bool(user.is_superuser)
    refresh_token['must_change_password'] = bool(getattr(user, 'must_change_password', False))
    refresh_token['pwd_ts'] = get_user_pwd_ts(user)

    if user.is_staff and not user.is_superuser:
        try:
            from config.admin_utils import get_managed_restaurant, get_managed_branch
            managed_rest = get_managed_restaurant(user)
            managed_branch = get_managed_branch(user)
            refresh_token['restaurant_id'] = managed_rest.id if managed_rest else None
            refresh_token['branch_id'] = managed_branch.id if managed_branch else None
        except Exception:
            refresh_token['restaurant_id'] = None
            refresh_token['branch_id'] = None
    else:
        refresh_token['restaurant_id'] = None
        refresh_token['branch_id'] = None
    return refresh_token


def issue_jwt_pair_for_user(user) -> dict:
    """Mint an access/refresh JWT pair containing `pwd_ts` and tenant claims."""
    refresh = RefreshToken.for_user(user)
    stamp_token_claims(refresh, user)
    return {
        'refresh': str(refresh),
        'access': str(refresh.access_token),
    }


def revoke_all_user_tokens(user, *, save_timestamp: bool = True) -> None:
    """
    Invalidate all active access & refresh tokens for `user`.
    Advances `password_changed_at` (rejecting in-flight access tokens immediately)
    and blacklists all outstanding refresh tokens.
    """
    if save_timestamp:
        user.password_changed_at = timezone.now()
        user.save(update_fields=['password_changed_at'])

    try:
        from rest_framework_simplejwt.token_blacklist.models import OutstandingToken, BlacklistedToken
        for tok in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=tok)
    except Exception as exc:
        logger.warning(f"Failed to blacklist OutstandingTokens for user_id={user.pk}: {exc}")


def validate_token_against_user_state(validated_token, user) -> None:
    """Raise AuthenticationFailed if user is inactive or token predates password change."""
    if not getattr(user, 'is_active', False):
        raise AuthenticationFailed('User account is disabled.', code='user_inactive')

    pwd_changed = getattr(user, 'password_changed_at', None)
    if pwd_changed is not None:
        expected_pwd_ts = get_user_pwd_ts(user)
        if 'pwd_ts' in validated_token:
            try:
                token_pwd_ts = int(validated_token['pwd_ts'])
            except (TypeError, ValueError):
                raise AuthenticationFailed('Invalid session state.', code='password_changed')
            if token_pwd_ts != expected_pwd_ts:
                raise AuthenticationFailed(
                    'Session invalidated due to password change. Please sign in again.',
                    code='password_changed',
                )
        else:
            try:
                token_iat = int(validated_token.get('iat') or 0)
            except (TypeError, ValueError):
                token_iat = 0
            if token_iat <= int(pwd_changed.timestamp()):
                raise AuthenticationFailed(
                    'Session invalidated due to password change. Please sign in again.',
                    code='password_changed',
                )


class HardenedJWTAuthentication(JWTAuthentication):
    """JWT authentication enforcing active account status and password-change revocation."""

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        validate_token_against_user_state(validated_token, user)
        return user


class OptionalHardenedJWTAuthentication(HardenedJWTAuthentication):
    """
    Optional JWT auth for mixed guest/authenticated endpoints (e.g. OrderTrackView).
    Treats missing/malformed/revoked tokens as anonymous rather than blocking guest tracking,
    while never authenticating a disabled or password-revoked user.
    """

    def authenticate(self, request):
        if self.get_header(request) is None:
            return None
        try:
            return super().authenticate(request)
        except (InvalidToken, AuthenticationFailed):
            return None
