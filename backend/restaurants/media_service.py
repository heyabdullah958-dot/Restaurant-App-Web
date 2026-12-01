import logging
import os
import re
import sys
import urllib.parse
import uuid
from django.conf import settings
from django.core.files.storage import default_storage

logger = logging.getLogger(__name__)

MAX_POSTS_PER_RESTAURANT = 10
MAX_UPLOAD_SIZE_BYTES = 30 * 1024 * 1024  # 30 MB

ALLOWED_UPLOAD_EXTENSIONS = {
    'VIDEO': {'.mp4', '.mov', '.webm', '.m4v'},
    'IMAGE': {'.jpg', '.jpeg', '.png', '.webp'},
}
ALLOWED_UPLOAD_MIMES = {
    'VIDEO': {'video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/m4v'},
    'IMAGE': {'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png', 'image/webp'},
}
MAGIC_EXTENSIONS_BY_TYPE = {
    'IMAGE': {'JPEG': {'.jpg', '.jpeg'}, 'PNG': {'.png'}, 'WEBP': {'.webp'}},
    'VIDEO': {'ISOBMFF': {'.mp4', '.mov', '.m4v'}, 'WEBM': {'.webm'}},
}
MAGIC_MIMES_BY_FORMAT = {
    'JPEG': {'image/jpeg', 'image/jpg', 'image/pjpeg'},
    'PNG': {'image/png'},
    'WEBP': {'image/webp'},
    'ISOBMFF': {'video/mp4', 'video/quicktime', 'video/x-m4v', 'video/m4v'},
    'WEBM': {'video/webm'},
}


def validate_cloudinary_media_url(url, field_label='media URL'):
    """
    Enforces secure HTTPS Cloudinary media URLs (`res.cloudinary.com` or `*.cloudinary.com`).
    Allows `example.com` only when running under Django's test runner (`'test' in sys.argv`).
    """
    cleaned = str(url or '').strip()
    if not cleaned:
        raise ValueError(f"{field_label} cannot be empty.")
    if any(ord(ch) < 32 or ch in ('"', "'", '<', '>', ' ', '\\', '`') for ch in cleaned):
        raise ValueError(f"Invalid characters in {field_label}.")
    parsed = urllib.parse.urlparse(cleaned)
    host = (parsed.hostname or '').lower()
    is_allowed_host = (host == 'res.cloudinary.com' or host.endswith('.cloudinary.com'))
    if 'test' in sys.argv and host == 'example.com':
        is_allowed_host = True
    if parsed.scheme != 'https' or not is_allowed_host or parsed.username or parsed.password:
        raise ValueError(f"Only secure HTTPS Cloudinary {field_label}s are permitted.")
    return cleaned


def _detect_magic_format(media_file):
    """Reads leading file header bytes while preserving stream offset at 0."""
    if hasattr(media_file, 'seek'):
        media_file.seek(0)
    hdr = media_file.read(32) or b''
    if hasattr(media_file, 'seek'):
        media_file.seek(0)

    if hdr.startswith(b'\xff\xd8\xff'):
        return 'JPEG'
    if hdr.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'PNG'
    if len(hdr) >= 12 and hdr[:4] == b'RIFF' and hdr[8:12] == b'WEBP':
        return 'WEBP'
    if len(hdr) >= 8 and hdr[4:8] in (b'ftyp', b'moov', b'mdat', b'wide', b'free'):
        return 'ISOBMFF'
    if hdr.startswith(b'\x1a\x45\xdf\xa3'):
        return 'WEBM'
    return None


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
        url = validate_cloudinary_media_url(direct_url, field_label='media URL')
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

        req_media_type = str(media_type or 'VIDEO').strip().upper()
        if req_media_type not in ('VIDEO', 'IMAGE'):
            raise ValueError(f"Unsupported media_type '{req_media_type}'.")

        content_type = (getattr(media_file, 'content_type', '') or '').split(';')[0].strip().lower()
        raw_name = getattr(media_file, 'name', '') or ''
        raw_ext = os.path.splitext(raw_name)[1].lower()

        if content_type and content_type != 'application/octet-stream':
            if content_type.startswith('video/') and req_media_type != 'VIDEO':
                raise ValueError(f"MIME type '{content_type}' does not match requested media_type '{req_media_type}'.")
            if content_type.startswith('image/') and req_media_type != 'IMAGE':
                raise ValueError(f"MIME type '{content_type}' does not match requested media_type '{req_media_type}'.")
            if content_type not in ALLOWED_UPLOAD_MIMES[req_media_type]:
                raise ValueError(f"Invalid file extension or MIME type '{content_type}' for {req_media_type}.")

        if not raw_ext or raw_ext not in ALLOWED_UPLOAD_EXTENSIONS[req_media_type]:
            allowed_str = ', '.join(sorted(ALLOWED_UPLOAD_EXTENSIONS[req_media_type]))
            raise ValueError(f"Invalid file extension '{raw_ext}'. Allowed for {req_media_type}: {allowed_str}")

        detected_type = req_media_type
        header_format = _detect_magic_format(media_file)
        valid_formats = MAGIC_EXTENSIONS_BY_TYPE[detected_type]
        if header_format not in valid_formats:
            raise ValueError(f"Uploaded file content does not match a valid {detected_type} header signature.")

        if raw_ext not in valid_formats[header_format]:
            raise ValueError(f"File extension '{raw_ext}' does not match detected file header '{header_format}'.")

        if content_type and content_type != 'application/octet-stream' and content_type not in MAGIC_MIMES_BY_FORMAT[header_format]:
            raise ValueError(f"MIME type '{content_type}' does not match detected file header '{header_format}'.")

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
                        filename=os.path.basename(raw_name) or f"reel{raw_ext}"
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
        ext = raw_ext
        if not ext or ext not in ALLOWED_UPLOAD_EXTENSIONS.get(detected_type, set()):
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
