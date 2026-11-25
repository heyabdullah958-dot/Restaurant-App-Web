import re
from django.core.management.base import BaseCommand
from restaurants.models import Restaurant, Branch, MenuItem, RestaurantMediaPost


JOHAR_TOWN_KEYWORDS = [
    "johar town", "johar", "jt", "johar twn",
    "wafaqi colony", "wafaqi", "wafaqicolony", "wafaqi-colony",
    "faisal town", "township", "model town", "pia road", "hakim chowk",
    "khayaban-e-firdousi", "khayaban e firdousi", "khayaban-e-jinnah", "khayaban e jinnah",
    "g1", "g-1", "g2", "g-2", "g3", "g-3", "g4", "g-4",
    "h1", "h-1", "h2", "h-2", "h3", "h-3",
    "j1", "j-1", "j2", "j-2", "j3", "j-3",
    "r1", "r-1", "r2", "r-2", "f1", "f-1", "f2", "f-2", "e1", "e-1", "e2", "e-2",
    "doctors hospital", "emporium", "emporium mall", "uet", "umt", "central park",
    "wapda town", "valencia", "tarogill", "thokar", "thokar niaz baig", "canal bank", "canal road",
    "expo center", "shaukat khanum", "allama iqbal town", "iqbal town", "mustafa town",
    "pcsir", "tech society", "engineers town", "nisaar colony", "green town", "kot lakhpat",
]

BRAND_LOGO_URLS = {
    'jushhpk': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/jushh_logo.jpg',
    'tandooristoppk': 'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/tandooristop/logo.png',
    'getafomo': 'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/getafomo/logo.png',
    'dineatblue': 'https://res.cloudinary.com/qodsfm34/image/upload/f_auto,q_auto,w_800/foodsphere/dineatblue/logo.png',
}

EXACT_ITEM_PHOTO_URLS = {
    'jushhpk': {
        'turkish doner': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/chicken_turkish_doner.jpg',
        'dubai shawaya': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/half_dubai_shawaya.jpg',
    },
    'tandooristoppk': {
        'peri peri chicken sajji': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/ts_1300_IMG_7587.JPG_iyvbn9',
        'traditional chicken sajji': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/ts_1297_IMG_7587.JPG_s9a0wa',
        'malai boti (per kg)': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/ts_1309_IMG_7584.JPG_sxoyyb',
        'seekh kabab (per kg)': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/ts_1313_IMG_7578.JPG_cilvdf',
        'tikka boti (per kg)': 'https://res.cloudinary.com/qodsfm34/image/upload/v1/menu_items/ts_1311_IMG_7583.JPG_khkxj9',
    },
}


class Command(BaseCommand):
    help = (
        "Phase 30 master data & asset alignment: fix Lahore cities/phones on active brands, "
        "rename Tandoori Stop Mozang Chungi -> Johar Town, convert Unsplash reel thumbnails "
        "to Cloudinary video frame-0 posters, and bind missing MenuItem images."
    )

    def handle(self, *args, **options):
        # 1. Align Brand Master Metadata
        brand_updates = {
            'dineatblue': {
                'city': 'Lahore',
                'address': 'Gulberg III, Lahore',
                'phone': '0321-8484111',
            },
            'getafomo': {
                'name': 'Fomo',
                'city': 'Lahore',
                'address': '65, Block D1, Gulberg III, Lahore',
                'phone': '0321-2784841',
            },
            'jushhpk': {
                'city': 'Lahore',
                'address': 'Sector H, DHA Phase 1, Lahore',
                'phone': '0325-7217221',
            },
            'tandooristoppk': {
                'city': 'Lahore',
                'address': 'PIA Road, Hakim Chowk, Johar Town, Lahore',
                'phone': '0327-4945947',
            },
        }

        updated_brands = 0
        for slug, fields in brand_updates.items():
            rest = Restaurant.objects.filter(slug__iexact=slug).first()
            if not rest:
                continue
            for attr, val in fields.items():
                setattr(rest, attr, val)
            rest.save(update_fields=list(fields.keys()))
            updated_brands += 1
            self.stdout.write(f"Updated brand '{rest.name}' ({slug}) -> {fields}")

        # 2. Rename Tandoori Stop 'Mozang Chungi' -> 'Johar Town' (deduplicating cleanly if both exist)
        ts = Restaurant.objects.filter(slug__iexact='tandooristoppk').first()
        renamed_branches = 0
        if ts:
            jt_branch = Branch.objects.filter(restaurant=ts, name__iexact='Johar Town').first()
            mozang_branches = list(Branch.objects.filter(restaurant=ts, name__icontains='Mozang'))

            if not jt_branch and mozang_branches:
                br = mozang_branches[0]
                br.name = 'Johar Town'
                br.address = 'PIA Road, Hakim Chowk, Johar Town, Lahore'
                br.phone = '0327-4945947'
                br.latitude = 31.4690
                br.longitude = 74.2917
                br.area_keywords = JOHAR_TOWN_KEYWORDS
                br.is_active = True
                br.save()
                jt_branch = br
                mozang_branches = mozang_branches[1:]
                renamed_branches += 1
                self.stdout.write(f"Renamed branch #{br.id} -> 'Johar Town'")

            # Re-point any leftover duplicate Mozang Chungi records into Johar Town cleanly
            if jt_branch and mozang_branches:
                from orders.models import Order, CashSettlementLog
                from restaurants.models import BranchRider, BranchMenuItemAvailability
                from users.models import ManagerProfile
                from promotions.models import Coupon, FlashDeal

                for dup in mozang_branches:
                    Order.objects.filter(branch=dup).update(branch=jt_branch)
                    CashSettlementLog.objects.filter(branch=dup).update(branch=jt_branch)
                    ManagerProfile.objects.filter(branch=dup).update(branch=jt_branch)
                    Coupon.objects.filter(branch=dup).update(branch=jt_branch)
                    FlashDeal.objects.filter(branch=dup).update(branch=jt_branch)
                    for r in BranchRider.objects.filter(branch=dup):
                        if not BranchRider.objects.filter(branch=jt_branch, phone=r.phone).exists():
                            r.branch = jt_branch
                            r.save(update_fields=['branch'])
                    BranchMenuItemAvailability.objects.filter(branch=dup).delete()
                    dup_id = dup.id
                    dup.delete()
                    self.stdout.write(f"Merged and removed duplicate Mozang Chungi branch #{dup_id} into #{jt_branch.id}")

        # 3. Convert missing or external Unsplash reel thumbnails to Cloudinary frame-0 JPEGs
        updated_reels = 0
        for post in RestaurantMediaPost.objects.filter(media_type='VIDEO'):
            media_url = post.media_url or ''
            thumb_url = post.thumbnail_url or ''
            needs_poster = (
                'res.cloudinary.com' in media_url
                and '/video/upload/' in media_url
                and (not thumb_url or 'unsplash.com' in thumb_url)
            )
            if needs_poster:
                poster_url = media_url.replace('/video/upload/', '/video/upload/so_0,f_jpg,q_auto,w_600/')
                poster_url = re.sub(r'\.(mp4|mov|webm|m4v)(\?.*)?$', '.jpg', poster_url, flags=re.IGNORECASE)
                post.thumbnail_url = poster_url
                post.save(update_fields=['thumbnail_url'])
                updated_reels += 1
                self.stdout.write(f"Updated reel #{post.id} thumbnail -> {poster_url}")

        # 4. Bind missing MenuItem images with verified qodsfm34 assets
        updated_items = 0
        for slug, logo_url in BRAND_LOGO_URLS.items():
            brand_exact = EXACT_ITEM_PHOTO_URLS.get(slug, {})
            qs = MenuItem.objects.filter(category__restaurant__slug__iexact=slug)
            for item in qs:
                current_img = str(item.image or '').strip()
                if current_img:
                    continue
                target_url = brand_exact.get((item.name or '').strip().lower(), logo_url)
                item.image = target_url
                item.save(update_fields=['image'])
                updated_items += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Phase 30 sync complete: brands={updated_brands}, renamed_branches={renamed_branches}, "
                f"reels={updated_reels}, items={updated_items}."
            )
        )
