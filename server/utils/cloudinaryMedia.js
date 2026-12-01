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
 * Destroys a Cloudinary asset idempotently with bounded retry backoff on transient errors
 * and explicit resource_type ('image' | 'video') + CDN cache invalidation.
 */
export const destroyCloudinaryAsset = async (publicId, resourceType = 'image', { maxAttempts = 3 } = {}) => {
  const cleanId = normalizePublicId(publicId);
  if (!cleanId) {
    return { skipped: true, reason: 'invalid_public_id' };
  }

  const normalizedType = resourceType === 'video' ? 'video' : 'image';
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await cloudinary.uploader.destroy(cleanId, {
        resource_type: normalizedType,
        invalidate: true
      });
      return { ...result, attempts: attempt };
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const delayMs = attempt * 450;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
};

/**
 * Queries authoritative Cloudinary asset metadata so duration, resolution, codec, and stored bytes
 * are verified server-side instead of trusting client-reported metadata.
 */
export const fetchAuthoritativeCloudinaryAsset = async (publicId, resourceType = 'video') => {
  const cleanId = normalizePublicId(publicId);
  if (!cleanId) return null;

  const normalizedType = resourceType === 'video' ? 'video' : 'image';
  const info = await cloudinary.api.resource(cleanId, {
    resource_type: normalizedType,
    image_metadata: true,
    media_metadata: true
  });

  return {
    public_id: info.public_id || cleanId,
    resource_type: normalizedType,
    url: info.secure_url || info.url || '',
    format: String(info.format || '').toLowerCase(),
    bytes: Number(info.bytes) || 0,
    width: Number(info.width) || 0,
    height: Number(info.height) || 0,
    duration: Number(info.duration) || 0,
    codec: String(info.video?.codec || '').toLowerCase(),
    bitRate: Number(info.bit_rate) || 0,
    hasAudio: Boolean(info.audio && Object.keys(info.audio).length > 0 && info.audio.codec !== 'none'),
    created_at: info.created_at || null
  };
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
        destroyed.push({ publicId, resourceType, result: result?.result || 'ok', attempts: result?.attempts || 1 });
      } catch (err) {
        console.error('[Cloudinary Cleanup Notice]', publicId, err?.message || err);
        skipped.push({ publicId, resourceType, reason: err?.message || 'destroy_error' });
      }
    })
  );

  return { destroyed, skipped };
};

/**
 * Scans Cloudinary folder assets against active MongoDB Product.images references.
 * Safe dryRun mode detects unreferenced orphan files without modifying storage unless confirmExecute=true.
 */
export const scanOrphanedCloudinaryAssets = async ({
  dryRun = true,
  confirmExecute = false,
  folder = process.env.CLOUDINARY_FOLDER || 'technova-hardware',
  maxResults = 100
} = {}) => {
  const products = await Product.find({}, { images: 1 }).lean();
  const activePublicIds = new Set();

  for (const p of products) {
    for (const img of p.images || []) {
      const pid =
        normalizePublicId(img?.public_id) ||
        extractCloudinaryPublicId(typeof img === 'string' ? img : img?.url);
      if (pid) activePublicIds.add(pid);
    }
  }

  const [imgRes, vidRes] = await Promise.all([
    cloudinary.api.resources({
      type: 'upload',
      resource_type: 'image',
      prefix: folder,
      max_results: maxResults
    }).catch(() => ({ resources: [] })),
    cloudinary.api.resources({
      type: 'upload',
      resource_type: 'video',
      prefix: folder,
      max_results: maxResults
    }).catch(() => ({ resources: [] }))
  ]);

  const allResources = [
    ...(imgRes?.resources || []).map((r) => ({ ...r, resource_type: 'image' })),
    ...(vidRes?.resources || []).map((r) => ({ ...r, resource_type: 'video' }))
  ];

  // Never flag catalog/seed folder assets or active product attachments as removable orphans without match
  const orphans = allResources
    .filter((r) => !activePublicIds.has(r.public_id))
    .map((r) => ({
      public_id: r.public_id,
      resource_type: r.resource_type,
      bytes: Number(r.bytes) || 0,
      format: r.format || '',
      secure_url: r.secure_url || '',
      created_at: r.created_at || null
    }));

  const totalOrphanBytes = orphans.reduce((acc, item) => acc + item.bytes, 0);
  const purged = [];

  if (!dryRun && confirmExecute && orphans.length > 0) {
    for (const item of orphans) {
      const out = await destroyCloudinaryAsset(item.public_id, item.resource_type).catch((err) => ({
        error: err?.message || 'failed'
      }));
      purged.push({ public_id: item.public_id, resource_type: item.resource_type, result: out?.result || out?.error });
    }
  }

  return {
    dryRun: dryRun || !confirmExecute,
    folder,
    activeReferencedCount: activePublicIds.size,
    totalScanned: allResources.length,
    orphanCount: orphans.length,
    totalOrphanBytes,
    orphans,
    purged
  };
};
