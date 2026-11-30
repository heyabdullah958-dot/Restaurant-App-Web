import os
from django.conf import settings
from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model
from django.utils.crypto import get_random_string


class Command(BaseCommand):
    help = 'Creates or ensures an active superuser without overwriting existing passwords.'

    def handle(self, *args, **kwargs):
        User = get_user_model()
        username = os.environ.get('DJANGO_SUPERUSER_USERNAME', 'admin').strip()
        password = os.environ.get('DJANGO_SUPERUSER_PASSWORD', '').strip()
        email = os.environ.get('DJANGO_SUPERUSER_EMAIL', 'admin@getfoodpk.com').strip()
        force_reset = os.environ.get('FORCE_RESET_SUPERUSER_PASSWORD', '').strip().lower() == 'true'

        existing = User.objects.filter(username=username).first()
        if existing:
            changed_fields = []
            if not existing.is_superuser:
                existing.is_superuser = True
                changed_fields.append('is_superuser')
            if not existing.is_staff:
                existing.is_staff = True
                changed_fields.append('is_staff')
            if not existing.is_active:
                existing.is_active = True
                changed_fields.append('is_active')
            if force_reset and password:
                existing.set_password(password)
                changed_fields.append('password')
            if changed_fields:
                existing.save(update_fields=changed_fields)
            self.stdout.write(self.style.SUCCESS(f'Superuser "{username}" verified without resetting live credentials.'))
            return

        if not password:
            if not settings.DEBUG:
                self.stdout.write(self.style.WARNING(
                    f'Skipping creation of superuser "{username}": DJANGO_SUPERUSER_PASSWORD is not configured.'
                ))
                return
            password = get_random_string(24)

        User.objects.create_superuser(
            username=username,
            email=email,
            password=password,
        )
        self.stdout.write(self.style.SUCCESS(f'Superuser "{username}" created successfully.'))
