/**
 * Universal Image & Video Helper for Enterprise Hardware Platform
 * Authoritative Single Source of Truth: MongoDB Database & Cloudinary CDN
 */

export const CLOUDINARY_CATEGORY_FALLBACKS = {
  laptops: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-commercial-elite.webp',
  desktops: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119455/technova-hardware/catalog/seed-optiplex-pc.webp',
  monitors: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119453/technova-hardware/catalog/seed-dell-display.webp',
  ram: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119454/technova-hardware/catalog/seed-enterprise-ram.webp',
  gpu: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119456/technova-hardware/catalog/seed-rtx-3060-gpu.webp',
  cpu: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119454/technova-hardware/catalog/seed-enterprise-ram.webp',
  other: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-commercial-elite.webp'
};

export const DEFAULT_HARDWARE_PLACEHOLDER = CLOUDINARY_CATEGORY_FALLBACKS.laptops;

const SAFE_GOOGLE_MAPS_HOSTS = new Set(['www.google.com', 'maps.google.com', 'google.com']);

/**
 * Validates HTTP/HTTPS or single-slash relative URLs to prevent javascript: or active data: URI injection.
 */
export const sanitizeSafeUrl = (url, { allowRelative = true, fallback = '' } = {}) => {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;

  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    // Ignore malformed URLs
  }
  return fallback;
};

/**
 * Validates Google Maps iframe embed URLs strictly against HTTPS Google Maps hosts.
 */
export const sanitizeMapsEmbedUrl = (url, fallback = '') => {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      SAFE_GOOGLE_MAPS_HOSTS.has(parsed.hostname.toLowerCase()) &&
      parsed.pathname.startsWith('/maps')
    ) {
      return trimmed;
    }
  } catch {
    // Fall through to safe default
  }
  return fallback;
};

/**
 * Detects if a URL points to a video asset (Cloudinary video, mp4, webm, mov, etc.)
 */
export const isVideoUrl = (url) => {
  if (!url || typeof url !== 'string') return false;
  const clean = url.toLowerCase().split('?')[0];
  return (
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.mkv') ||
    url.includes('/video/upload/') ||
    url.includes('/videos/')
  );
};

/**
 * Injects Cloudinary automatic format/quality/width optimizations on raw Cloudinary delivery URLs.
 * Leaves non-Cloudinary or pre-transformed URLs untouched.
 */
export const optimizeCloudinaryUrl = (url, { width = 0, resourceType = 'image' } = {}) => {
  if (!url || typeof url !== 'string') return url || '';
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return trimmed;

    const uploadMarker = resourceType === 'video' ? '/video/upload/' : '/image/upload/';
    const markerIdx = parsed.pathname.indexOf(uploadMarker);
    if (markerIdx === -1) return trimmed;

    const remainder = parsed.pathname.slice(markerIdx + uploadMarker.length);
    const firstSegment = remainder.split('/')[0] || '';
    // Only inject transforms directly before version segment (/upload/v12345/...) to avoid double transforms
    if (!/^v\d+$/.test(firstSegment)) return trimmed;

    const transforms =
      resourceType === 'video'
        ? ['f_auto', 'q_auto:good', 'vc_auto', `w_${width || 1280}`, 'c_limit'].join(',')
        : ['f_auto', 'q_auto', ...(width > 0 ? [`w_${width}`, 'c_limit'] : [])].join(',');

    const prefix = parsed.pathname.slice(0, markerIdx + uploadMarker.length);
    parsed.pathname = `${prefix}${transforms}/${remainder}`;
    return parsed.toString();
  } catch {
    return trimmed;
  }
};

/**
 * Derives a fast WebP first-frame poster thumbnail for Cloudinary product videos.
 */
export const getVideoPosterUrl = (url, width = 800) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return '';
    const videoMarker = '/video/upload/';
    const idx = parsed.pathname.indexOf(videoMarker);
    if (idx === -1) return '';

    const remainder = parsed.pathname.slice(idx + videoMarker.length);
    const segments = remainder.split('/').filter(Boolean);
    const versionIdx = segments.findIndex((seg) => /^v\d+$/.test(seg));
    const tailSegments = versionIdx >= 0 ? segments.slice(versionIdx) : segments;
    if (tailSegments.length === 0) return '';

    const tail = tailSegments.join('/').replace(/\.[a-z0-9]+$/i, '.webp');
    const prefix = parsed.pathname.slice(0, idx + videoMarker.length);
    parsed.pathname = `${prefix}so_0,f_webp,q_auto,w_${width},c_limit/${tail}`;
    return parsed.toString();
  } catch {
    return '';
  }
};

/**
 * Returns the product's #1 Cover media descriptor ({ type: 'video' | 'image', url, poster })
 * strictly respecting Position #1 set in AdminProductForm.
 */
export const getPrimaryCoverMedia = (product, { width = 600 } = {}) => {
  const defaultPhoto = optimizeCloudinaryUrl(DEFAULT_HARDWARE_PLACEHOLDER, { width, resourceType: 'image' });
  if (!product) return { type: 'image', url: defaultPhoto, poster: '' };

  if (Array.isArray(product.images) && product.images.length > 0) {
    const normalized = product.images
      .map((item) => {
        const safeUrl = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
        if (!safeUrl) return null;
        const isVid = (item && item.resource_type === 'video') || isVideoUrl(safeUrl);
        return { safeUrl, isVid };
      })
      .filter(Boolean);

    const cover = normalized[0];
    if (cover) {
      if (cover.isVid) {
        const fallbackPhoto = normalized.find((m) => !m.isVid)?.safeUrl || '';
        const poster =
          getVideoPosterUrl(cover.safeUrl, width) ||
          (fallbackPhoto ? optimizeCloudinaryUrl(fallbackPhoto, { width, resourceType: 'image' }) : '');
        return {
          type: 'video',
          url: optimizeCloudinaryUrl(cover.safeUrl, { width: Math.min(width, 720), resourceType: 'video' }),
          poster
        };
      }
      return {
        type: 'image',
        url: optimizeCloudinaryUrl(cover.safeUrl, { width, resourceType: 'image' }),
        poster: ''
      };
    }
  }

  const singleUrl = sanitizeSafeUrl(product.image) || sanitizeSafeUrl(product.imageUrl);
  if (singleUrl) {
    if (isVideoUrl(singleUrl)) {
      return {
        type: 'video',
        url: optimizeCloudinaryUrl(singleUrl, { width: Math.min(width, 720), resourceType: 'video' }),
        poster: getVideoPosterUrl(singleUrl, width)
      };
    }
    return {
      type: 'image',
      url: optimizeCloudinaryUrl(singleUrl, { width, resourceType: 'image' }),
      poster: ''
    };
  }

  return { type: 'image', url: defaultPhoto, poster: '' };
};

/**
 * Returns an optimized still thumbnail URL for <img> tags while respecting #1 Cover selection:
 * if Cover #1 is a Cloudinary video, derives its fast WebP poster frame first.
 */
export const getSafeImageUrl = (product, indexOrOptions = 0) => {
  const options =
    typeof indexOrOptions === 'object' && indexOrOptions !== null
      ? { index: indexOrOptions.index || 0, width: indexOrOptions.width || 600 }
      : { index: Number(indexOrOptions) || 0, width: 600 };

  const formatOut = (rawUrl) => {
    if (isVideoUrl(rawUrl)) {
      const poster = getVideoPosterUrl(rawUrl, options.width);
      return poster || optimizeCloudinaryUrl(DEFAULT_HARDWARE_PLACEHOLDER, { width: options.width });
    }
    return optimizeCloudinaryUrl(rawUrl, { width: options.width, resourceType: 'image' });
  };

  if (!product) return formatOut(DEFAULT_HARDWARE_PLACEHOLDER);

  if (Array.isArray(product.images) && product.images.length > 0) {
    const normalized = product.images
      .map((item) => {
        const safeUrl = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
        if (!safeUrl) return null;
        const isVid = (item && item.resource_type === 'video') || isVideoUrl(safeUrl);
        return { safeUrl, isVid };
      })
      .filter(Boolean);

    const requested = normalized[options.index];
    if (requested) {
      if (!requested.isVid) {
        return formatOut(requested.safeUrl);
      }
      // If #1 Cover is a video, prefer its WebP poster frame so Cover #1 selection is respected
      const videoPoster = getVideoPosterUrl(requested.safeUrl, options.width);
      if (videoPoster) {
        return videoPoster;
      }
    }

    const firstPhoto = normalized.find((m) => !m.isVid);
    if (firstPhoto) {
      return formatOut(firstPhoto.safeUrl);
    }

    if (normalized[0]) {
      return formatOut(normalized[0].safeUrl);
    }
  }

  const imgUrl = sanitizeSafeUrl(product.image);
  if (imgUrl) return formatOut(imgUrl);

  const altImgUrl = sanitizeSafeUrl(product.imageUrl);
  if (altImgUrl) return formatOut(altImgUrl);

  return formatOut(DEFAULT_HARDWARE_PLACEHOLDER);
};

/**
 * Returns an array of all Cloudinary image URLs for a product gallery.
 */
export const getGalleryUrls = (product) => {
  if (!product) return [DEFAULT_HARDWARE_PLACEHOLDER];

  if (Array.isArray(product.images) && product.images.length > 0) {
    const urls = product.images
      .map((item) => sanitizeSafeUrl(typeof item === 'string' ? item : item?.url))
      .filter(Boolean);

    if (urls.length > 0) return urls;
  }

  const fallbackImg = sanitizeSafeUrl(product.image);
  if (fallbackImg) {
    return [fallbackImg];
  }

  return [DEFAULT_HARDWARE_PLACEHOLDER];
};

/**
 * Returns structured media items (optimized images and videos with WebP posters) for gallery viewers.
 */
export const getGalleryMedia = (product) => {
  if (!product) {
    return [{ url: optimizeCloudinaryUrl(DEFAULT_HARDWARE_PLACEHOLDER, { width: 1200 }), type: 'image', poster: '' }];
  }

  if (Array.isArray(product.images) && product.images.length > 0) {
    const media = product.images
      .map((item) => {
        const safeUrl = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
        if (!safeUrl) return null;
        const isVid = (item && item.resource_type === 'video') || isVideoUrl(safeUrl);
        return {
          url: optimizeCloudinaryUrl(safeUrl, {
            width: isVid ? 1280 : 1200,
            resourceType: isVid ? 'video' : 'image'
          }),
          rawUrl: safeUrl,
          poster: isVid ? getVideoPosterUrl(safeUrl, 1000) : '',
          type: isVid ? 'video' : 'image',
          public_id: item?.public_id || ''
        };
      })
      .filter(Boolean);

    if (media.length > 0) return media;
  }

  const singleImg = sanitizeSafeUrl(product.image);
  if (singleImg) {
    const isVid = isVideoUrl(singleImg);
    return [
      {
        url: optimizeCloudinaryUrl(singleImg, { width: 1200, resourceType: isVid ? 'video' : 'image' }),
        poster: isVid ? getVideoPosterUrl(singleImg, 1000) : '',
        type: isVid ? 'video' : 'image'
      }
    ];
  }

  return [{ url: optimizeCloudinaryUrl(DEFAULT_HARDWARE_PLACEHOLDER, { width: 1200 }), type: 'image', poster: '' }];
};

export default getSafeImageUrl;
