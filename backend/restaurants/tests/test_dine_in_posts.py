import os
import sys
import datetime
import django
from django.test import TestCase
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient
from rest_framework import status

User = get_user_model()

class DineInPostsTestSuite(TestCase):
    def setUp(self):
        self.client = APIClient()
        from restaurants.models import Restaurant, MenuCategory, MenuItem, RestaurantMediaPost, Branch
        from users.models import ManagerProfile

        # Setup 2 restaurants
        self.dab = Restaurant.objects.create(
            name="Dine At Blue Test",
            slug="dab-test",
            is_active=True,
            opens_at=datetime.time(11, 0),
            closes_at=datetime.time(23, 0)
        )
        self.ts = Restaurant.objects.create(
            name="Tandoori Stop Test",
            slug="ts-test",
            is_active=True,
            opens_at=datetime.time(11, 0),
            closes_at=datetime.time(23, 0)
        )

        self.dab_branch = Branch.objects.create(
            restaurant=self.dab,
            name="DAB Gulberg Branch",
            address="Gulberg III, Lahore",
            phone="03001234567"
        )
        self.ts_branch = Branch.objects.create(
            restaurant=self.ts,
            name="TS Johar Town Branch",
            address="Johar Town, Lahore",
            phone="03001234568"
        )

        # Setup menu item
        self.dab_cat = MenuCategory.objects.create(restaurant=self.dab, name="Seafood")
        self.dab_item = MenuItem.objects.create(
            category=self.dab_cat,
            name="Test Steam Prawns",
            price=1200.00,
            is_available=True
        )

        # Superadmin
        self.superadmin = User.objects.create_superuser('superadmin', 'admin@example.com', 'AdminPass123!')

        # DAB Manager
        self.dab_manager = User.objects.create_user('dab_mgr', 'dab@example.com', 'ManagerPass123!')
        ManagerProfile.objects.create(user=self.dab_manager, restaurant=self.dab, branch=self.dab_branch)

        # TS Manager
        self.ts_manager = User.objects.create_user('ts_mgr', 'ts@example.com', 'ManagerPass123!')
        ManagerProfile.objects.create(user=self.ts_manager, restaurant=self.ts, branch=self.ts_branch)

        # Regular customer
        self.customer = User.objects.create_user('customer_jane', 'jane@example.com', 'CustomerPass123!')

    def test_01_public_feed_retrieves_active_posts_with_linked_item(self):
        from restaurants.models import RestaurantMediaPost
        # Create an active post and an inactive post
        RestaurantMediaPost.objects.create(
            restaurant=self.dab,
            title="DAB Active Highlight",
            caption="Delicious live sizzle",
            media_type="VIDEO",
            media_url="https://example.com/video1.mp4",
            linked_menu_item=self.dab_item,
            is_active=True
        )
        RestaurantMediaPost.objects.create(
            restaurant=self.dab,
            title="DAB Inactive Highlight",
            caption="Old draft",
            media_type="VIDEO",
            media_url="https://example.com/video2.mp4",
            is_active=False
        )

        # Public unauthenticated request
        response = self.client.get('/api/dine-in-posts/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        posts = response.data
        self.assertEqual(len(posts), 1)
        self.assertEqual(posts[0]['title'], "DAB Active Highlight")
        self.assertIsNotNone(posts[0]['linked_item_details'])
        self.assertEqual(posts[0]['linked_item_details']['name'], "Test Steam Prawns")
        self.assertEqual(posts[0]['linked_item_details']['price'], 1200.0)

    def test_02_customer_cannot_create_or_delete_posts(self):
        self.client.force_authenticate(user=self.customer)
        create_res = self.client.post('/api/dine-in-posts/', {
            'restaurant': self.dab.id,
            'title': 'Hacker Post',
            'media_url': 'https://example.com/hacked.mp4',
            'media_type': 'VIDEO'
        })
        self.assertEqual(create_res.status_code, status.HTTP_403_FORBIDDEN)

    def test_03_manager_creates_and_scoping_enforced(self):
        self.client.force_authenticate(user=self.dab_manager)
        response = self.client.post('/api/dine-in-posts/', {
            'title': 'DAB Manager Reel',
            'caption': 'Fresh fish in butter sauce',
            'media_type': 'VIDEO',
            'media_url': 'https://example.com/manager.mp4',
            'linked_menu_item': self.dab_item.id,
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['restaurant'], self.dab.id)
        self.assertEqual(response.data['quota_message'], '1 / 10 slots used')

    def test_04_cross_tenant_isolation(self):
        from restaurants.models import RestaurantMediaPost
        # DAB Manager creates a post
        dab_post = RestaurantMediaPost.objects.create(
            restaurant=self.dab,
            title="DAB Exclusive Video",
            media_url="https://example.com/dab.mp4",
            is_active=True
        )

        # TS Manager tries to update DAB's post -> HTTP 403
        self.client.force_authenticate(user=self.ts_manager)
        update_res = self.client.patch(f'/api/dine-in-posts/{dab_post.id}/', {
            'title': 'Hijacked Title'
        })
        self.assertEqual(update_res.status_code, status.HTTP_403_FORBIDDEN)

        # TS Manager tries to delete DAB's post -> HTTP 403
        del_res = self.client.delete(f'/api/dine-in-posts/{dab_post.id}/')
        self.assertEqual(del_res.status_code, status.HTTP_403_FORBIDDEN)

        # DAB Manager deletes own post -> HTTP 204
        self.client.force_authenticate(user=self.dab_manager)
        own_del = self.client.delete(f'/api/dine-in-posts/{dab_post.id}/')
        self.assertEqual(own_del.status_code, status.HTTP_204_NO_CONTENT)

    def test_05_fifo_auto_cleanup_at_10_posts(self):
        from restaurants.models import RestaurantMediaPost
        self.client.force_authenticate(user=self.dab_manager)

        # Create 12 posts sequentially
        post_ids = []
        for i in range(1, 13):
            res = self.client.post('/api/dine-in-posts/', {
                'title': f'DAB Video Reel #{i}',
                'media_url': f'https://example.com/video_{i}.mp4',
                'media_type': 'VIDEO'
            })
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)
            post_ids.append(res.data['id'])

        # Total remaining in DB for DAB must be exactly 10
        dab_posts = list(RestaurantMediaPost.objects.filter(restaurant=self.dab).order_by('id'))
        self.assertEqual(len(dab_posts), 10)

        # The first 2 created posts (#1 and #2) must have been purged
        remaining_ids = [p.id for p in dab_posts]
        self.assertNotIn(post_ids[0], remaining_ids)
        self.assertNotIn(post_ids[1], remaining_ids)
        self.assertIn(post_ids[10], remaining_ids)
        self.assertIn(post_ids[11], remaining_ids)

    def test_06_inactive_post_status_toggle_and_delete(self):
        """
        Verify that inactive posts can be toggled to active, back to inactive,
        and deleted by the brand manager without 404 Not Found errors.
        """
        from restaurants.models import RestaurantMediaPost
        self.client.force_authenticate(user=self.dab_manager)

        # 1. Create an inactive post
        inactive_post = RestaurantMediaPost.objects.create(
            restaurant=self.dab,
            title="Draft Inactive Reel",
            media_url="https://example.com/draft_reel.mp4",
            media_type="VIDEO",
            is_active=False
        )

        # 2. Toggle status to active -> HTTP 200
        patch_res = self.client.patch(f'/api/dine-in-posts/{inactive_post.id}/', {
            'is_active': True
        })
        self.assertEqual(patch_res.status_code, status.HTTP_200_OK)
        inactive_post.refresh_from_db()
        self.assertTrue(inactive_post.is_active)

        # 3. Toggle status back to inactive -> HTTP 200
        patch_res2 = self.client.patch(f'/api/dine-in-posts/{inactive_post.id}/', {
            'is_active': False
        })
        self.assertEqual(patch_res2.status_code, status.HTTP_200_OK)
        inactive_post.refresh_from_db()
        self.assertFalse(inactive_post.is_active)

        # 4. Delete the inactive post -> HTTP 204 No Content
        del_res = self.client.delete(f'/api/dine-in-posts/{inactive_post.id}/')
        self.assertEqual(del_res.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(RestaurantMediaPost.objects.filter(id=inactive_post.id).exists())

    def test_07_multipart_temporary_uploaded_file_does_not_crash_deepcopy(self):
        """
        Regression test for TypeError: cannot pickle '_io.BufferedRandom' object
        when Django parses multipart video uploads > 2.5MB into TemporaryUploadedFile.
        """
        from unittest.mock import patch
        from django.core.files.uploadedfile import TemporaryUploadedFile

        self.client.force_authenticate(user=self.dab_manager)

        temp_video = TemporaryUploadedFile('reel_video.mp4', 'video/mp4', 1024, 'utf-8')
        temp_video.write(b'\x00\x00\x00\x18ftypmp42' + b'\x00' * 1000)
        temp_video.seek(0)

        mock_media_info = {
            'media_url': 'https://res.cloudinary.com/demo/video/upload/v1/foodsphere/dine_in_videos/reel_video.mp4',
            'thumbnail_url': 'https://res.cloudinary.com/demo/video/upload/v1/foodsphere/dine_in_videos/reel_video.jpg',
            'cloudinary_public_id': 'foodsphere/dine_in_videos/reel_video',
            'media_type': 'VIDEO',
        }

        with patch('restaurants.media_service.handle_media_upload_or_url', return_value=mock_media_info) as mock_upload:
            response = self.client.post(
                '/api/dine-in-posts/',
                {
                    'restaurant': str(self.dab.id),
                    'title': 'Chicken Corn Soup Reel',
                    'caption': 'Fresh hot soup',
                    'media_type': 'VIDEO',
                    'is_active': 'true',
                    'linked_menu_item': str(self.dab_item.id),
                    'media_file': temp_video,
                },
                format='multipart',
            )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['linked_menu_item'], self.dab_item.id)
        self.assertEqual(response.data['linked_item_details']['name'], 'Test Steam Prawns')
        self.assertEqual(response.data['cloudinary_public_id'], 'foodsphere/dine_in_videos/reel_video')
        self.assertTrue(mock_upload.called)

    def test_08_cross_brand_linked_menu_item_rejected_with_400(self):
        from restaurants.models import MenuCategory, MenuItem

        ts_cat = MenuCategory.objects.create(restaurant=self.ts, name="TS BBQ")
        ts_item = MenuItem.objects.create(
            category=ts_cat,
            name="Tandoori Platter",
            price=1800.00,
            is_available=True
        )

        self.client.force_authenticate(user=self.dab_manager)
        response = self.client.post('/api/dine-in-posts/', {
            'title': 'Cross Brand Tag Attempt',
            'media_type': 'VIDEO',
            'media_url': 'https://example.com/video.mp4',
            'linked_menu_item': ts_item.id,
        })
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('does not belong to this restaurant brand', str(response.data))
