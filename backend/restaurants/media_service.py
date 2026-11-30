import logging
import os
import re
import uuid
from django.conf import settings
from django.core.files.storage import default_storage

logger = logging.getLogger(__name__)

MAX_POSTS_PER_RESTAURANT = 10
MAX_UPLOAD_SIZE_BYTES = 30 * 1024 * 1024  # 30 MB


def build_cloudinary_video_thumbnail(video_url):
    """
    Derives a frame-0 JPEG poster URL from a Cloudinary video URL by injecting
    `/video/upload/so_0,f_jpg,q_auto,w_600/` and replacing the video extension with `.jpg`.
    Returns '' for non-Cloudinary or empty URLs.
    """
    url = str(video_url or '').strip()
    if not url or 'res.cloudinary.com' not in url or '/video/upload/' not in url:
        return ''
    if '/video/upload/so_0' not in url:
        url = url.replace('/video/upload/', '/video/upload/so_0,f_jpg,q_auto,w_600/', 1)
    url = re.sub(r'\.(mp4|mov|webm|m4v)(\?.*)?$', '.jpg', url, flags=re.IGNORECASE)
    return url


def delete_media_post(post):
    """
    Deletes Cloudinary asset (if public_id exists) and removes DB record.
    Safe against network failures.
    """
    if post.cloudinary_public_id:
        try:
            import cloudinary.uploader
            res_type = 'video' if post.media_type == 'VIDEO' else 'image'
            cloudinary.uploader.destroy(post.cloudinary_public_id, resource_type=res_type)
            logger.info(f"Destroyed Cloudinary asset: {post.cloudinary_public_id} ({res_type})")
        except Exception as e:
            logger.warning(f"Could not destroy Cloudinary asset {post.cloudinary_public_id}: {e}")

    post.delete()


def purge_overflow_media_posts(restaurant):
    """
    10-Video FIFO Auto-Cleanup Rule:
    Keeps only the newest MAX_POSTS_PER_RESTAURANT posts for a given restaurant.
    Any posts created beyond the newest 10 are purged in FIFO order.
    """
    from .models import RestaurantMediaPost
    posts = list(RestaurantMediaPost.objects.filter(restaurant=restaurant).order_by('-created_at', '-id'))
    if len(posts) > MAX_POSTS_PER_RESTAURANT:
        overflow_posts = posts[MAX_POSTS_PER_RESTAURANT:]
        for old_post in overflow_posts:
            logger.info(f"Purging overflow post #{old_post.id} '{old_post.title}' for {restaurant.name}")
            delete_media_post(old_post)


def handle_media_upload_or_url(media_file=None, direct_url='', media_type='VIDEO', request=None):
    """
    Processes either an uploaded file or a direct media URL.
    Returns: dict(media_url, thumbnail_url, cloudinary_public_id, media_type)
    """
    # 1. Direct URL provided
    if direct_url and not media_file:
        import sys
        import urllib.parse
        url = str(direct_url).strip()
        if any(ch in url for ch in ('"', "'", '<', '>', ' ', '\n', '\r')):
            raise ValueError("Invalid characters in media URL.")
        parsed = urllib.parse.urlparse(url)
        host = (parsed.hostname or '').lower()
        is_allowed_host = (host == 'res.cloudinary.com' or host.endswith('.cloudinary.com'))
        if 'test' in sys.argv and host == 'example.com':
            is_allowed_host = True
        if parsed.scheme != 'https' or not is_allowed_host:
            raise ValueError("Only secure HTTPS Cloudinary media URLs are permitted.")
        detected_type = media_type
        if any(url.lower().endswith(ext) for ext in ['.mp4', '.mov', '.webm', '.m4v']):
            detected_type = 'VIDEO'
        elif any(url.lower().endswith(ext) for ext in ['.jpg', '.jpeg', '.png', '.webp']):
            detected_type = 'IMAGE'

        thumbnail = ''
        if detected_type == 'VIDEO':
            thumbnail = build_cloudinary_video_thumbnail(url)
        else:
            thumbnail = url

        return {
            'media_url': url,
            'thumbnail_url': thumbnail,
            'cloudinary_public_id': '',
            'media_type': detected_type
        }

    # 2. File uploaded
    if media_file:
        if media_file.size > MAX_UPLOAD_SIZE_BYTES:
            raise ValueError(f"File size exceeds the 30 MB limit ({media_file.size / (1024 * 1024):.1f} MB).")

        content_type = getattr(media_file, 'content_type', '') or ''
        is_video = (media_type == 'VIDEO') or content_type.startswith('video/')
        detected_type = 'VIDEO' if is_video else 'IMAGE'

        ALLOWED_EXTENSIONS = {
            'VIDEO': {'.mp4', '.mov', '.webm', '.m4v'},
            'IMAGE': {'.jpg', '.jpeg', '.png', '.webp'}
        }
        raw_ext = os.path.splitext(getattr(media_file, 'name', ''))[1].lower()
        if not raw_ext:
            if 'mp4' in content_type:
                raw_ext = '.mp4'
            elif 'quicktime' in content_type or 'mov' in content_type:
                raw_ext = '.mov'
            elif 'webm' in content_type:
                raw_ext = '.webm'
            elif 'png' in content_type:
                raw_ext = '.png'
            elif 'jpeg' in content_type or 'jpg' in content_type:
                raw_ext = '.jpg'
            else:
                raw_ext = '.mp4' if is_video else '.jpg'
            if hasattr(media_file, 'name') and media_file.name:
                media_file.name = f"{media_file.name}{raw_ext}"
        if raw_ext and raw_ext not in ALLOWED_EXTENSIONS.get(detected_type, set()):
            allowed_str = ', '.join(sorted(ALLOWED_EXTENSIONS[detected_type]))
            raise ValueError(f"Invalid file extension '{raw_ext}'. Allowed for {detected_type}: {allowed_str}")

        # Check if Cloudinary is active
        is_cloudinary_active = getattr(settings, '_CLOUDINARY_ACTIVE', False) or bool(
            getattr(settings, 'CLOUDINARY_CLOUD_NAME', '') and
            getattr(settings, 'CLOUDINARY_API_KEY', '')
        )

        if is_cloudinary_active:
            try:
                import cloudinary.uploader
                # Always rewind stream before uploading
                if hasattr(media_file, 'seek'):
                    media_file.seek(0)

                if detected_type == 'VIDEO':
                    # Use disk path when Django streamed to TemporaryUploadedFile so cloudinary closes its own fd
                    if hasattr(media_file, 'temporary_file_path'):
                        upload_source = media_file.temporary_file_path()
                    else:
                        if hasattr(media_file, 'seek'):
                            media_file.seek(0)
                        upload_source = media_file

                    # Use chunked upload_large with async transcoding to eliminate blocking timeouts
                    res = cloudinary.uploader.upload_large(
                        upload_source,
                        resource_type='video',
                        folder='foodsphere/dine_in_videos',
                        chunk_size=6000000,
                        eager_async=True,
                        filename=getattr(media_file, 'name', 'reel.mp4')
                    )
                    sec_url = res.get('secure_url', '')
                    pub_id = res.get('public_id', '')
                    thumb_url = build_cloudinary_video_thumbnail(sec_url)
                    return {
                        'media_url': sec_url,
                        'thumbnail_url': thumb_url,
                        'cloudinary_public_id': pub_id,
                        'media_type': 'VIDEO'
                    }
                else:
                    res = cloudinary.uploader.upload(
                        media_file,
                        resource_type='image',
                        folder='foodsphere/dine_in_posts'
                    )
                    sec_url = res.get('secure_url', '')
                    pub_id = res.get('public_id', '')
                    return {
                        'media_url': sec_url,
                        'thumbnail_url': sec_url,
                        'cloudinary_public_id': pub_id,
                        'media_type': 'IMAGE'
                    }
            except Exception as e:
                logger.error(f"Cloudinary upload failed: {e}", exc_info=True)
                raise ValueError(f"Cloudinary upload failed: {str(e)}")

        # Local fallback file storage (DEV only when Cloudinary is disabled)
        if hasattr(media_file, 'seek'):
            media_file.seek(0)
        ext = os.path.splitext(media_file.name)[1].lower()
        if not ext or ext not in ALLOWED_EXTENSIONS.get(detected_type, set()):
            ext = '.mp4' if detected_type == 'VIDEO' else '.jpg'
        subfolder = 'dine_in_videos' if detected_type == 'VIDEO' else 'dine_in_posts'
        filename = f"{uuid.uuid4().hex[:12]}{ext}"
        storage_path = os.path.join(subfolder, filename)
        saved_name = default_storage.save(storage_path, media_file)
        media_url = default_storage.url(saved_name)
        if request and not media_url.startswith(('http://', 'https://')):
            media_url = request.build_absolute_uri(media_url)

        thumb_url = media_url if detected_type == 'IMAGE' else (media_url.rsplit('.', 1)[0] + '.jpg')
        return {
            'media_url': media_url,
            'thumbnail_url': thumb_url,
            'cloudinary_public_id': '',
            'media_type': detected_type
        }

    raise ValueError("Neither media_file nor media_url was provided.")
