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

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Sanitizes untrusted plain key/value objects (e.g. specs, settings sub-records):
 * drops prototype-pollution and MongoDB operator/dot keys and clamps depth, key count, and lengths.
 */
export const sanitizePlainRecord = (
  source,
  { maxKeys = 25, maxKeyLength = 60, maxValueLength = 300, maxDepth = 1, _depth = 0 } = {}
) => {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return {};
  }

  const result = {};
  let count = 0;

  for (const [rawKey, rawVal] of Object.entries(source)) {
    if (count >= maxKeys) break;
    if (typeof rawKey !== 'string') continue;

    const cleanKey = sanitizeString(rawKey, maxKeyLength);
    if (!cleanKey || DANGEROUS_KEYS.has(cleanKey) || cleanKey.startsWith('$') || cleanKey.includes('.')) {
      continue;
    }

    if (typeof rawVal === 'string') {
      result[cleanKey] = sanitizeString(rawVal, maxValueLength);
      count++;
    } else if (typeof rawVal === 'number') {
      if (Number.isFinite(rawVal)) {
        result[cleanKey] = rawVal;
        count++;
      }
    } else if (typeof rawVal === 'boolean') {
      result[cleanKey] = rawVal;
      count++;
    } else if (Array.isArray(rawVal)) {
      result[cleanKey] = rawVal
        .slice(0, 20)
        .filter((item) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
        .map((item) => (typeof item === 'string' ? sanitizeString(item, maxValueLength) : item));
      count++;
    } else if (rawVal && typeof rawVal === 'object' && _depth < maxDepth) {
      result[cleanKey] = sanitizePlainRecord(rawVal, {
        maxKeys: Math.min(maxKeys, 12),
        maxKeyLength,
        maxValueLength,
        maxDepth,
        _depth: _depth + 1
      });
      count++;
    }
  }

  return result;
};
