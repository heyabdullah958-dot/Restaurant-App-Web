from rest_framework import serializers
from django.contrib.auth import get_user_model
from .models import LoyaltyTransaction

User = get_user_model()

class UserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'username', 'name', 'email', 'phone', 'profile_photo', 'loyalty_points', 'is_guest')
        read_only_fields = ('id', 'loyalty_points', 'is_guest')

    def get_name(self, obj):
        return f"{obj.first_name} {obj.last_name}".strip() or obj.username

    def validate_email(self, value):
        cleaned = (value or '').strip().lower()
        if self.instance and getattr(self.instance, 'google_sub', None):
            current_email = (self.instance.email or '').strip().lower()
            if cleaned != current_email:
                raise serializers.ValidationError(
                    "Email cannot be changed on a Google-linked account."
                )
        if not cleaned:
            return ''
        if User.objects.filter(email__iexact=cleaned).exclude(pk=getattr(self.instance, 'pk', None)).exists():
            raise serializers.ValidationError("A user with that email already exists.")
        return cleaned

import re

class UserRegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6)
    phone = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = User
        fields = ('username', 'email', 'password', 'phone')

    def validate_username(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError("Username cannot be empty.")
        if User.objects.filter(username__iexact=cleaned).exists():
            raise serializers.ValidationError("A user with that username already exists.")
        return cleaned

    def validate_email(self, value):
        if not value:
            return ''
        cleaned = value.strip().lower()
        if not cleaned:
            return ''
        if User.objects.filter(email__iexact=cleaned).exists():
            raise serializers.ValidationError("A user with that email already exists.")
        return cleaned

    def validate_phone(self, value):
        if not value:
            return ''
        # Strip all formatting spaces, dashes, parentheses
        cleaned = re.sub(r'[\s\-\(\)]+', '', str(value).strip())
        return cleaned

    def create(self, validated_data):
        raw_username = validated_data['username'].strip()
        raw_email = (validated_data.get('email') or '').strip().lower()
        raw_phone = re.sub(r'[\s\-\(\)]+', '', (validated_data.get('phone') or '').strip())
        user = User.objects.create_user(
            username=raw_username,
            email=raw_email,
            password=validated_data['password'],
            phone=raw_phone,
            is_guest=False,
            is_active=True
        )
        return user

class LoyaltyTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltyTransaction
        fields = ('id', 'order', 'points', 'transaction_type', 'description', 'created_at')


from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        raw_identifier = attrs.get(self.username_field)
        if raw_identifier:
            clean_identifier = raw_identifier.strip()
            # 1. First try exact or case-insensitive username lookup
            user = User.objects.filter(username__iexact=clean_identifier).first()

            # 2. Try email lookup if not found (only if identifier appears to be an email address)
            if not user and '@' in clean_identifier:
                email_matches = list(User.objects.filter(email__iexact=clean_identifier)[:2])
                if len(email_matches) == 1:
                    user = email_matches[0]

            # 3. Try phone lookup if not found (only if identifier appears to be a phone number)
            if not user:
                clean_phone = re.sub(r'[\s\-\(\)]+', '', clean_identifier)
                if len(clean_phone) >= 7 and (clean_phone.isdigit() or (clean_phone.startswith('+') and clean_phone[1:].isdigit())):
                    phone_matches = list(User.objects.filter(phone=clean_phone)[:2])
                    if not phone_matches and clean_phone.startswith('0'):
                        phone_matches = list(User.objects.filter(phone='+92' + clean_phone[1:])[:2])
                    elif not phone_matches and clean_phone.startswith('+92'):
                        phone_matches = list(User.objects.filter(phone='0' + clean_phone[3:])[:2])
                    
                    if len(phone_matches) == 1:
                        user = phone_matches[0]

            if user:
                attrs[self.username_field] = user.username

        data = super().validate(attrs)
        # Include serialized user info in the token payload response for instant frontend hydration
        data['user'] = UserSerializer(self.user).data
        return data

    @classmethod
    def get_token(cls, user):
        from config.jwt_auth import stamp_token_claims
        token = super().get_token(user)
        return stamp_token_claims(token, user)


from rest_framework_simplejwt.serializers import TokenRefreshSerializer


class HardenedTokenRefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        from config.jwt_auth import validate_token_against_user_state
        refresh = self.token_class(attrs['refresh'])
        user_id = refresh.get('user_id')
        if user_id is not None:
            user = User.objects.filter(pk=user_id).first()
            if not user:
                from rest_framework_simplejwt.exceptions import InvalidToken
                raise InvalidToken('User matching refresh token no longer exists.')
            validate_token_against_user_state(refresh, user)
        return super().validate(attrs)


