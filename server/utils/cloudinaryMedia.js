import cloudinary from '../config/cloudinary.js';
import Product from '../models/Product.js';

const PUBLIC_ID_REGEX = /^[a-zA-Z0-9_][a-zA-Z0-9_\-/]*$/;
const VIDEO_EXT_REGEX = /\.(mp4|webm|mov|ogg|mkv)$/i;

/**
 * Validates and normalizes a Cloudinary public_id, rejecting path traversal or malformed strings.
 */
export const normalizePublicId = (raw) => {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200 || trimmed.includes('..')) {
    return '';
  }
  return PUBLIC_ID_REGEX.test(trimmed) ? trimmed : '';
};

/**
 * Checks whether a URL is served from Cloudinary CDN.
 */
export const isCloudinaryUrl = (url) => {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'res.cloudinary.com';
  } catch {
    return false;
  }
};

/**
 * Detects whether a media URL points to a video asset.
 */
export const isVideoMediaUrl = (url) => {
  if (typeof url !== 'string' || !url.trim()) return false;
  const clean = url.toLowerCase().split('?')[0];
  return VIDEO_EXT_REGEX.test(clean) || clean.includes('/video/upload/') || clean.includes('/videos/');
};

/**
 * Infers Cloudinary resource_type ('image' | 'video') for a media record.
 */
export const inferResourceType = (media) => {
  if (!media) return 'image';
  if (typeof media === 'string') {
    return isVideoMediaUrl(media) ? 'video' : 'image';
  }
  if (media.resource_type === 'video' || isVideoMediaUrl(media.url)) {
    return 'video';
  }
  return 'image';
};

/**
 * Extracts a Cloudinary public_id from a delivery URL when explicit public_id metadata is absent.
 */
export const extractCloudinaryPublicId = (url) => {
  if (!isCloudinaryUrl(url)) return '';
  try {
    const parsed = new URL(url.trim());
    const marker = '/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return '';

    const remainder = parsed.pathname.slice(idx + marker.length);
    const segments = remainder.split('/').filter(Boolean);
    if (segments.length === 0) return '';

    const versionIdx = segments.findIndex((seg) => /^v\d+$/.test(seg));
    let idSegments = versionIdx >= 0 ? segments.slice(versionIdx + 1) : [...segments];

    // Strip any leading Cloudinary transformation segments if URL lacked version prefix
    while (
      versionIdx === -1 &&
      idSegments.length > 1 &&
      (idSegments[0].includes(',') || /^[a-z]{1,3}_[a-z0-9.:-]+$/i.test(idSegments[0]))
    ) {
      idSegments.shift();
    }

    if (idSegments.length === 0) return '';
    const joined = decodeURIComponent(idSegments.join('/')).replace(/\.[a-z0-9]+$/i, '');
    return normalizePublicId(joined);
  } catch {
    return '';
  }
};

/**
 * Destroys a single Cloudinary asset with explicit resource_type and CDN cache invalidation.
 */
export const destroyCloudinaryAsset = async (publicId, resourceType = 'image') => {
  const cleanId = normalizePublicId(publicId);
  if (!cleanId) {
    return { skipped: true, reason: 'invalid_public_id' };
  }

  const normalizedType = resourceType === 'video' ? 'video' : 'image';
  return cloudinary.uploader.destroy(cleanId, {
    resource_type: normalizedType,
    invalidate: true
  });
};

/**
 * Collects unique Cloudinary assets from media records and deletes any that are no longer
 * referenced by another Product document (protecting shared dual sale/rental assets and seeded placeholders).
 */
export const cleanupOrphanedProductMedia = async (mediaItems, { excludeProductId = null } = {}) => {
  if (!Array.isArray(mediaItems) || mediaItems.length === 0) {
    return { destroyed: [], skipped: [] };
  }

  const candidates = new Map();
  for (const item of mediaItems) {
    const url = typeof item === 'string' ? item : item?.url;
    if (!isCloudinaryUrl(url)) continue;

    const publicId =
      normalizePublicId(typeof item === 'object' ? item?.public_id : '') ||
      extractCloudinaryPublicId(url);

    if (!publicId) continue;

    const resourceType = inferResourceType(item);
    candidates.set(`${resourceType}:${publicId}`, { publicId, resourceType });
  }

  if (candidates.size === 0) {
    return { destroyed: [], skipped: [] };
  }

  const destroyed = [];
  const skipped = [];

  await Promise.allSettled(
    Array.from(candidates.values()).map(async ({ publicId, resourceType }) => {
      try {
        const refQuery = { 'images.public_id': publicId };
        if (excludeProductId) {
          refQuery._id = { $ne: excludeProductId };
        }
        const stillInUse = await Product.exists(refQuery);
        if (stillInUse) {
          skipped.push({ publicId, resourceType, reason: 'still_referenced' });
          return;
        }

        const result = await destroyCloudinaryAsset(publicId, resourceType);
        destroyed.push({ publicId, resourceType, result: result?.result || 'ok' });
      } catch (err) {
        console.error('[Cloudinary Cleanup Notice]', publicId, err?.message || err);
        skipped.push({ publicId, resourceType, reason: err?.message || 'destroy_error' });
      }
    })
  );

  return { destroyed, skipped };
};
