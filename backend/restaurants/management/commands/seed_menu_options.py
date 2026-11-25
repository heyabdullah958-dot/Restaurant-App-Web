import logging
from django.core.management.base import BaseCommand
from restaurants.models import Restaurant, MenuItem

logger = logging.getLogger(__name__)


def _has_any(text: str, keywords) -> bool:
    return any(kw in text for kw in keywords)


class Command(BaseCommand):
    help = 'Populates authentic halal, category-aware add-on options for Jushh PK, Tandoori Stop, Blue, and Fomo menu items'

    def handle(self, *args, **options):
        self.stdout.write('Seeding category-aware halal menu item options & add-on modifiers...')

        # 1. Jushh PK add-on libraries (100% halal Turkish doner, shawarma, desserts & fries)
        JUSHH_SAVORY_ADDONS = [
            {"name": "Extra Garlic Toum Sauce", "price_modifier": 60.0},
            {"name": "Spicy Harissa Sauce", "price_modifier": 60.0},
            {"name": "Cheddar Cheese Slice", "price_modifier": 90.0},
            {"name": "Extra Chicken Doner", "price_modifier": 180.0},
            {"name": "Pickled Jalapeño Rings", "price_modifier": 50.0},
        ]

        JUSHH_FRIES_ADDONS = [
            {"name": "Melted Cheddar Cheese Drizzle", "price_modifier": 120.0},
            {"name": "Extra Garlic Toum Sauce", "price_modifier": 60.0},
            {"name": "Spicy Harissa Sauce", "price_modifier": 60.0},
            {"name": "Pickled Jalapeño Rings", "price_modifier": 50.0},
        ]

        JUSHH_DESSERT_ADDONS = [
            {"name": "Extra Whipped Cream", "price_modifier": 70.0},
            {"name": "Belgian Chocolate Drizzle", "price_modifier": 90.0},
            {"name": "Crushed Pistachio Topping", "price_modifier": 100.0},
            {"name": "Vanilla Gelato Scoop", "price_modifier": 150.0},
        ]

        # 2. Tandoori Stop add-on libraries
        TANDOORI_BBQ_ADDONS = [
            {"name": "Garlic Butter Naan", "price_modifier": 80.0},
            {"name": "Roghni Sesame Naan", "price_modifier": 90.0},
            {"name": "Fresh Mint & Coriander Raita", "price_modifier": 50.0},
            {"name": "Special Tangy Imli Plum Chutney", "price_modifier": 60.0},
            {"name": "Extra BBQ Chicken Seekh Kebab (1 pc)", "price_modifier": 220.0},
            {"name": "Pure Desi Ghee Tadka", "price_modifier": 150.0},
        ]

        TANDOORI_DESSERT_ADDONS = [
            {"name": "Crushed Pistachio & Almond Garnish", "price_modifier": 80.0},
            {"name": "Hot Caramel Drizzle", "price_modifier": 70.0},
        ]

        # 3. Blue Seafood add-on libraries
        BLUE_SEAFOOD_ADDONS = [
            {"name": "Garlic Herb Butter Glaze", "price_modifier": 120.0},
            {"name": "Extra Jumbo Grilled Prawn (1 pc)", "price_modifier": 380.0},
            {"name": "House Spicy Tartar Dip", "price_modifier": 70.0},
            {"name": "Lemon Caper Butter Cream Sauce", "price_modifier": 110.0},
            {"name": "Truffle Parmesan Fries Upgrade", "price_modifier": 160.0},
        ]

        BLUE_SOUP_ADDONS = [
            {"name": "Crispy Prawn Crackers", "price_modifier": 80.0},
            {"name": "Chili Garlic Oil Side", "price_modifier": 50.0},
        ]

        BLUE_DESSERT_ADDONS = [
            {"name": "Vanilla Bean Gelato Scoop", "price_modifier": 180.0},
            {"name": "Warm Chocolate Ganache", "price_modifier": 100.0},
        ]

        # 4. Fomo (getafomo) Cafe & Bakery add-on libraries
        FOMO_CAFE_ADDONS = [
            {"name": "Double Shot Espresso Boost", "price_modifier": 120.0},
            {"name": "Organic Oat Milk Alternative", "price_modifier": 150.0},
            {"name": "French Madagascar Vanilla Syrup", "price_modifier": 80.0},
            {"name": "Salted Caramel Drizzle & Whipped Cream", "price_modifier": 90.0},
            {"name": "Scoop of Artisanal Vanilla Gelato", "price_modifier": 180.0},
        ]

        FOMO_BAKERY_ADDONS = [
            {"name": "Warm Caramel Drizzle", "price_modifier": 80.0},
            {"name": "Belgian Chocolate Dip", "price_modifier": 90.0},
            {"name": "Extra Whipped Cream", "price_modifier": 70.0},
            {"name": "Scoop of Artisanal Vanilla Gelato", "price_modifier": 180.0},
        ]

        DRINK_KEYWORDS = (
            'drink', 'beverage', 'cola', 'pepsi', '7up', 'sprite', 'coke',
            'water', 'soda', 'mojito', 'margarita', 'juice', 'lemonade',
            'fresh lime', 'mocktail', 'cooler', 'lassi',
        )
        DESSERT_KEYWORDS = (
            'dessert', 'sweet', 'sundae', 'cake', 'brownie', 'kunafa',
            'baklava', 'waffle', 'ice cream', 'gelato', 'shake', 'milkshake',
            'pudding', 'tres leches', 'tiramisu', 'cheesecake', 'kheer',
            'gulab', 'halwa', 'firni', 'lotus can', 'red velvet', 'nutella can',
        )

        updated_count = 0

        # 1. Jushh PK
        jushh = Restaurant.objects.filter(slug='jushhpk').first()
        if jushh:
            items = MenuItem.objects.filter(category__restaurant=jushh).select_related('category')
            for item in items:
                name_lower = (item.name or '').lower()
                cat_lower = (item.category.name or '').lower()
                if _has_any(cat_lower, DRINK_KEYWORDS) or _has_any(name_lower, DRINK_KEYWORDS):
                    item.options = []
                elif _has_any(cat_lower, DESSERT_KEYWORDS) or _has_any(name_lower, DESSERT_KEYWORDS):
                    item.options = JUSHH_DESSERT_ADDONS
                elif 'add on' in cat_lower or 'add-on' in cat_lower or 'addons' in cat_lower:
                    if 'fries' in name_lower:
                        item.options = JUSHH_FRIES_ADDONS
                    else:
                        item.options = []
                elif 'fries' in name_lower:
                    item.options = JUSHH_FRIES_ADDONS
                else:
                    item.options = JUSHH_SAVORY_ADDONS
                item.save(update_fields=['options'])
                updated_count += 1
            self.stdout.write(self.style.SUCCESS(f'Updated {items.count()} items for Jushh PK.'))

        # 2. Tandoori Stop
        tandoori = Restaurant.objects.filter(slug='tandooristoppk').first()
        if tandoori:
            items = MenuItem.objects.filter(category__restaurant=tandoori).select_related('category')
            TANDOORI_SIDES_CAT = ('add on', 'add-on', 'drink', 'beverage', 'mojito')
            TANDOORI_SIMPLE_ITEMS = ('naan', 'roti', 'paratha', 'raita', 'salad', 'chutney', 'rice')
            for item in items:
                name_lower = (item.name or '').lower()
                cat_lower = (item.category.name or '').lower()
                if _has_any(cat_lower, DRINK_KEYWORDS) or _has_any(name_lower, DRINK_KEYWORDS):
                    item.options = []
                elif _has_any(cat_lower, DESSERT_KEYWORDS) or _has_any(name_lower, DESSERT_KEYWORDS):
                    item.options = TANDOORI_DESSERT_ADDONS
                elif _has_any(cat_lower, TANDOORI_SIDES_CAT) or name_lower.strip() in TANDOORI_SIMPLE_ITEMS or (
                    'puri paratha' == name_lower.strip()
                ):
                    item.options = []
                else:
                    item.options = TANDOORI_BBQ_ADDONS
                item.save(update_fields=['options'])
                updated_count += 1
            self.stdout.write(self.style.SUCCESS(f'Updated {items.count()} items for Tandoori Stop.'))

        # 3. Blue
        blue = Restaurant.objects.filter(slug='dineatblue').first()
        if blue:
            items = MenuItem.objects.filter(category__restaurant=blue).select_related('category')
            for item in items:
                name_lower = (item.name or '').lower()
                cat_lower = (item.category.name or '').lower()
                if _has_any(name_lower, DRINK_KEYWORDS) or 'tea' in name_lower or 'coffee' in name_lower or (
                    'drink' in cat_lower and not _has_any(name_lower, ('rice', 'fries'))
                ):
                    item.options = []
                elif _has_any(cat_lower, DESSERT_KEYWORDS) or _has_any(name_lower, DESSERT_KEYWORDS):
                    item.options = BLUE_DESSERT_ADDONS
                elif 'soup' in name_lower:
                    item.options = BLUE_SOUP_ADDONS
                elif name_lower.strip() in ('mineral water (small)', 'pepsi / 7up (tin)'):
                    item.options = []
                else:
                    item.options = BLUE_SEAFOOD_ADDONS
                item.save(update_fields=['options'])
                updated_count += 1
            self.stdout.write(self.style.SUCCESS(f'Updated {items.count()} items for Blue.'))

        # 4. Fomo (getafomo)
        fomo = Restaurant.objects.filter(slug='getafomo').first()
        if fomo:
            items = MenuItem.objects.filter(category__restaurant=fomo).select_related('category')
            BAKERY_KEYWORDS = ('bakery', 'pastry', 'croissant', 'cake', 'fudge', 'brownie', 'muffin', 'cookie', 'dessert')
            for item in items:
                name_lower = (item.name or '').lower()
                cat_lower = (item.category.name or '').lower()
                if _has_any(cat_lower, BAKERY_KEYWORDS) or _has_any(name_lower, BAKERY_KEYWORDS):
                    item.options = FOMO_BAKERY_ADDONS
                else:
                    item.options = FOMO_CAFE_ADDONS
                item.save(update_fields=['options'])
                updated_count += 1
            self.stdout.write(self.style.SUCCESS(f'Updated {items.count()} items for Fomo.'))

        # Fallback for any remaining active items that still have invalid/empty options
        for item in MenuItem.objects.filter(category__restaurant__is_active=True, options=[]).select_related('category'):
            name_lower = (item.name or '').lower()
            cat_lower = (item.category.name or '').lower()
            if _has_any(cat_lower, DRINK_KEYWORDS) or _has_any(name_lower, DRINK_KEYWORDS):
                continue

        self.stdout.write(self.style.SUCCESS(f'Successfully populated category-aware add-on options for {updated_count} menu items.'))
