import multer from 'multer';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB max per image (Cloudinary Free tier ceiling)
export const MAX_VIDEO_BYTES = Math.min(100, Math.max(5, Number(process.env.VIDEO_MAX_SIZE_MB || 100))) * 1024 * 1024; // Default 100MB

// Use memory storage for validated WebP images / direct-stream fallback
const storage = multer.memoryStorage();

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/ogg',
  'video/x-matroska'
]);

const fileFilter = (req, file, cb) => {
  const mime = typeof file?.mimetype === 'string' ? file.mimetype.toLowerCase().trim() : '';
  if (ALLOWED_MIME_TYPES.has(mime)) {
    return cb(null, true);
  }
  return cb(
    new Error('Invalid file type. Only JPEG, PNG, WebP, GIF images and MP4, WebM, MOV, OGG, MKV videos are permitted.'),
    false
  );
};

/**
 * Inspects file header magic bytes to confirm actual media format and reject disguised HTML/SVG/executables.
 */
export const detectMediaSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return { valid: false, reason: 'Empty or truncated file buffer' };
  }

  // Reject XML/HTML/SVG active content signatures upfront
  const headAscii = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<script')
  ) {
    return { valid: false, reason: 'Active markup/SVG payloads are not permitted' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, kind: 'image', format: 'jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, kind: 'image', format: 'png' };
  }

  // GIF87a / GIF89a
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
    return { valid: true, kind: 'image', format: 'gif' };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, kind: 'image', format: 'webp' };
  }

  // MP4 / QuickTime MOV: ISO Base Media File Format ('ftyp' at offset 4)
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { valid: true, kind: 'video', format: 'mp4_or_mov' };
  }

  // WebM / Matroska MKV: EBML header (1A 45 DF A3)
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { valid: true, kind: 'video', format: 'webm_or_mkv' };
  }

  // Ogg container ('OggS')
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return { valid: true, kind: 'video', format: 'ogg' };
  }

  return { valid: false, reason: 'Unrecognized or mismatched file magic bytes' };
};

export const upload = multer({
  storage,
  limits: {
    fileSize: MAX_VIDEO_BYTES,
    files: 10
  },
  fileFilter
});
