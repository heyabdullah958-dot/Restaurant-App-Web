from django.core.management.base import BaseCommand
from django.contrib.auth.models import Group, Permission
from django.contrib.contenttypes.models import ContentType
from django.contrib.auth import get_user_model
from restaurants.models import Restaurant, Branch, MenuCategory, MenuItem
from orders.models import Order, OrderItem
from users.models import ManagerProfile


class Command(BaseCommand):
    help = (
        'Creates Django Groups and staff Users for each restaurant branch manager. '
        'If a restaurant has branches seeded, creates one manager per branch '
        'with a linked ManagerProfile. Falls back to one restaurant-level manager '
        'for restaurants without branches.'
    )

    def handle(self, *args, **options):
        User = get_user_model()

        # ── 1. Gather permission objects ───────────────────────────────────
        try:
            restaurant_ct = ContentType.objects.get_for_model(Restaurant)
            category_ct   = ContentType.objects.get_for_model(MenuCategory)
            item_ct        = ContentType.objects.get_for_model(MenuItem)
            order_ct       = ContentType.objects.get_for_model(Order)
            orderitem_ct   = ContentType.objects.get_for_model(OrderItem)
        except Exception as e:
            self.stdout.write(self.style.ERROR(f"Error fetching ContentTypes: {e}"))
            return

        try:
            permissions = [
                Permission.objects.get(codename='view_restaurant',   content_type=restaurant_ct),
                Permission.objects.get(codename='change_restaurant',  content_type=restaurant_ct),
                Permission.objects.get(codename='view_menucategory',  content_type=category_ct),
                Permission.objects.get(codename='change_menucategory',content_type=category_ct),
                Permission.objects.get(codename='add_menucategory',   content_type=category_ct),
                Permission.objects.get(codename='delete_menucategory',content_type=category_ct),
                Permission.objects.get(codename='view_menuitem',      content_type=item_ct),
                Permission.objects.get(codename='change_menuitem',    content_type=item_ct),
                Permission.objects.get(codename='add_menuitem',       content_type=item_ct),
                Permission.objects.get(codename='delete_menuitem',    content_type=item_ct),
                Permission.objects.get(codename='view_order',         content_type=order_ct),
                Permission.objects.get(codename='change_order',       content_type=order_ct),
                Permission.objects.get(codename='view_orderitem',     content_type=orderitem_ct),
            ]
        except Permission.DoesNotExist as e:
            self.stdout.write(self.style.ERROR(
                f"Required permission not found: {e}. Have migrations been run?"
            ))
            return

        import os
        from django.utils.crypto import get_random_string

        initial_password_override = os.environ.get('INITIAL_MANAGER_PASSWORD', '').strip()

        # ── 2. Process each restaurant ─────────────────────────────────────
        restaurants = Restaurant.objects.prefetch_related('branches').all()
        if not restaurants.exists():
            self.stdout.write(self.style.WARNING(
                "No restaurants found. Run seed_restaurants first."
            ))
            return

        for rest in restaurants:
            # Shared group for this restaurant (all branch managers join it)
            group_name = f"manager_{rest.slug}"
            group, _ = Group.objects.get_or_create(name=group_name)
            group.permissions.set(permissions)

            branches = Branch.objects.filter(restaurant=rest, is_active=True)

            if branches.exists():
                # ── Branch-level managers ──────────────────────────────────
                for branch in branches:
                    branch_slug = branch.name.lower().replace(' ', '_')
                    username    = f"manager_{rest.slug}_{branch_slug}"
                    email       = f"manager.{rest.slug}.{branch_slug}@getfoodpk.com"

                    user, created_user = User.objects.get_or_create(
                        username=username,
                        defaults={
                            'email':     email,
                            'is_staff':  True,
                            'is_active': True,
                        }
                    )

                    # Set initial password only for newly created users (never overwrite live passwords)
                    if created_user:
                        initial_pwd = initial_password_override or get_random_string(24)
                        user.set_password(initial_pwd)
                        user.must_change_password = True

                    user.is_staff  = True
                    user.is_active = True
                    user.save()
                    user.groups.add(group)

                    # Create or update ManagerProfile linking user -> branch
                    profile, created_profile = ManagerProfile.objects.update_or_create(
                        user=user,
                        defaults={
                            'restaurant':        rest,
                            'branch':            branch,
                            'notification_email': email,
                        }
                    )

                    self.stdout.write(self.style.SUCCESS(
                        f"  {'Created' if created_user else 'Updated'} branch manager "
                        f"'{username}' -> {rest.name} / {branch.name}"
                    ))

            else:
                # ── Restaurant-level fallback (no branches seeded yet) ─────
                username   = f"manager_{rest.slug}"
                email      = f"manager.{rest.slug}@getfoodpk.com"

                user, created_user = User.objects.get_or_create(
                    username=username,
                    defaults={
                        'email':     email,
                        'is_staff':  True,
                        'is_active': True,
                    }
                )

                if created_user:
                    initial_pwd = initial_password_override or get_random_string(24)
                    user.set_password(initial_pwd)
                    user.must_change_password = True
                user.is_staff  = True
                user.is_active = True
                user.save()
                user.groups.add(group)

                self.stdout.write(self.style.SUCCESS(
                    f"  {'Created' if created_user else 'Updated'} restaurant-level manager "
                    f"'{username}' (no branches found for {rest.name})"
                ))

        self.stdout.write(self.style.SUCCESS("\ncreate_restaurant_managers completed successfully."))
