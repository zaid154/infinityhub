/**
 * Universal Image Helper for Enterprise Hardware Platform
 * Authoritative Single Source of Truth: MongoDB Database & Cloudinary CDN
 */

export const DEFAULT_HARDWARE_PLACEHOLDER = '/products/real-thinkpad-t14-transparent.png';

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
 * Returns the primary or indexed image URL for a product directly from MongoDB / Cloudinary.
 * Never overrides valid Cloudinary URLs with local paths.
 *
 * @param {Object} product - Product document from MongoDB
 * @param {number} index - Index in images array (default 0)
 * @returns {string} Cloudinary URL or safe fallback
 */
export const getSafeImageUrl = (product, index = 0) => {
  if (!product) return DEFAULT_HARDWARE_PLACEHOLDER;

  // 1. Direct MongoDB Cloudinary images array: [{ url, public_id }]
  if (Array.isArray(product.images) && product.images.length > index) {
    const item = product.images[index];
    const url = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
    if (url) return url;
  }

  // 2. First image fallback if specified index out of bounds
  if (Array.isArray(product.images) && product.images.length > 0) {
    const item = product.images[0];
    const url = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
    if (url) return url;
  }

  // 3. String property image or imageUrl (e.g., in Cart items or legacy payloads)
  const imgUrl = sanitizeSafeUrl(product.image);
  if (imgUrl) return imgUrl;

  const altImgUrl = sanitizeSafeUrl(product.imageUrl);
  if (altImgUrl) return altImgUrl;

  // 4. Default clean fallback only if literally zero valid images exist
  return DEFAULT_HARDWARE_PLACEHOLDER;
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
 * Returns an array of all Cloudinary image URLs for a product gallery.
 *
 * @param {Object} product - Product document from MongoDB
 * @returns {string[]} Array of image URLs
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
 * Returns structured media items (images and videos) for gallery viewers.
 *
 * @param {Object} product - Product document from MongoDB
 * @returns {{ url: string, type: 'image' | 'video', public_id?: string }[]} Array of media objects
 */
export const getGalleryMedia = (product) => {
  if (!product) return [{ url: DEFAULT_HARDWARE_PLACEHOLDER, type: 'image' }];

  if (Array.isArray(product.images) && product.images.length > 0) {
    const media = product.images
      .map((item) => {
        const safeUrl = sanitizeSafeUrl(typeof item === 'string' ? item : item?.url);
        if (!safeUrl) return null;
        const isVid = (item && item.resource_type === 'video') || isVideoUrl(safeUrl);
        return {
          url: safeUrl,
          type: isVid ? 'video' : 'image',
          public_id: item?.public_id || ''
        };
      })
      .filter(Boolean);

    if (media.length > 0) return media;
  }

  const singleImg = sanitizeSafeUrl(product.image);
  if (singleImg) {
    return [{ url: singleImg, type: isVideoUrl(singleImg) ? 'video' : 'image' }];
  }

  return [{ url: DEFAULT_HARDWARE_PLACEHOLDER, type: 'image' }];
};

export default getSafeImageUrl;
