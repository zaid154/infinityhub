import mongoose from 'mongoose';

const SAFE_GOOGLE_MAPS_HOSTS = new Set([
  'www.google.com',
  'maps.google.com',
  'google.com'
]);

/**
 * Escapes special regular-expression metacharacters in untrusted search strings (ReDoS safe).
 */
export const escapeRegex = (value) => {
  if (typeof value !== 'string') return '';
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

/**
 * Strict 24-hex ObjectId check preventing arbitrary string coercion.
 */
export const isValidObjectId = (id) => {
  if (typeof id !== 'string') return false;
  return /^[0-9a-fA-F]{24}$/.test(id) && mongoose.Types.ObjectId.isValid(id);
};

/**
 * Parses bounded integer pagination parameters so callers cannot trigger huge scans.
 */
export const parsePagination = (query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  const skip = (page - 1) * limit;

  return { page, limit, skip };
};

/**
 * Copies only explicitly allowlisted own properties from a payload (prevents mass assignment).
 */
export const pickAllowedFields = (source, allowedFields) => {
  const result = {};
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return result;
  }
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(source, field) && source[field] !== undefined) {
      result[field] = source[field];
    }
  }
  return result;
};

/**
 * Validates URLs before persistence or rendering to prevent javascript:/data: injection.
 */
export const isSafeHttpUrl = (value, { allowEmpty = true, allowRelative = false } = {}) => {
  if (value === undefined || value === null || value === '') return allowEmpty;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty;

  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Validates Google Maps embed URLs stored in site settings.
 */
export const isSafeMapsEmbedUrl = (value) => {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!SAFE_GOOGLE_MAPS_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return parsed.pathname.startsWith('/maps');
  } catch {
    return false;
  }
};

/**
 * Escapes HTML special characters before interpolating user data into transactional email markup.
 */
export const escapeHtml = (value) => {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Trims string, strips NUL characters, and clamps maximum length.
 */
export const sanitizeString = (value, maxLength = 500) => {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLength);
};

/**
 * Rejects non-string or overlong text values explicitly when strict type checks are required.
 */
export const isNonEmptyString = (value, maxLength = 500) => {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
};
