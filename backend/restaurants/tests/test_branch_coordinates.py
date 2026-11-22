from datetime import time

from django.core.management import call_command
from django.test import TestCase

from restaurants.models import Branch, Restaurant


class SeedBranchCoordinatesTests(TestCase):
    def setUp(self):
        brands = [
            ('tandooristoppk', 'Tandoori Stop', 'Desi BBQ'),
            ('jushhpk', 'Jushh PK', 'Burgers & Doner'),
            ('getafomo', 'Get A Fomo', 'Cafe'),
            ('dineatblue', 'Blue', 'Seafood'),
        ]
        for slug, name, cuisine in brands:
            Restaurant.objects.create(
                slug=slug,
                name=name,
                cuisine_type=cuisine,
                address='Lahore, Pakistan',
                city='Lahore',
                phone='03001234567',
                is_active=True,
                opens_at=time(10, 0),
                closes_at=time(23, 59),
            )

        # Simulate pre-existing legacy branch rows that had null coordinates
        jushh = Restaurant.objects.get(slug='jushhpk')
        Branch.objects.create(
            restaurant=jushh,
            name='DHA Phase 1',
            address='Legacy address',
            latitude=None,
            longitude=None,
            is_active=True,
        )

    def test_seed_branches_populates_all_active_branch_coordinates(self):
        call_command('seed_branches')

        expected_counts = {
            'tandooristoppk': 3,
            'jushhpk': 3,
            'getafomo': 1,
            'dineatblue': 1,
        }

        total_branches = 0
        for slug, expected_count in expected_counts.items():
            branches = Branch.objects.filter(restaurant__slug=slug, is_active=True)
            self.assertEqual(branches.count(), expected_count, f"Branch count mismatch for {slug}")
            for branch in branches:
                total_branches += 1
                self.assertIsNotNone(branch.latitude, f"Missing latitude for {slug} - {branch.name}")
                self.assertIsNotNone(branch.longitude, f"Missing longitude for {slug} - {branch.name}")
                lat = float(branch.latitude)
                lng = float(branch.longitude)
                self.assertTrue(31.0 < lat < 32.0, f"Invalid latitude {lat} for {slug} - {branch.name}")
                self.assertTrue(74.0 < lng < 75.0, f"Invalid longitude {lng} for {slug} - {branch.name}")

        self.assertEqual(total_branches, 8)
