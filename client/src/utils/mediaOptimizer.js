/**
 * Client-side media optimizer for WebP image conversion and direct Cloudinary video streaming.
 */

export const formatFileSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const loadImageSource = async (file) => {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      cleanup: () => bitmap.close()
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl)
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
};

/**
 * Converts raster images (JPEG, PNG, AVIF, large WebP) to compact WebP on an alpha-preserving canvas
 * before upload so Cloudinary storage and Render bandwidth stay minimal.
 */
export const convertImageToWebP = async (file, { maxDimension = 1400, quality = 0.85 } = {}) => {
  const mime = typeof file?.type === 'string' ? file.type.toLowerCase() : '';
  if (!mime.startsWith('image/') || mime === 'image/gif' || mime === 'image/svg+xml') {
    return { file, originalSize: file.size, optimizedSize: file.size };
  }

  let source = null;
  try {
    source = await loadImageSource(file);
    const { width, height } = source;
    if (!width || !height) {
      return { file, originalSize: file.size, optimizedSize: file.size };
    }

    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    // If already WebP within target bounds and under 250 KB, skip redundant recompression
    if (mime === 'image/webp' && scale === 1 && file.size <= 250 * 1024) {
      return { file, originalSize: file.size, optimizedSize: file.size };
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { file, originalSize: file.size, optimizedSize: file.size };
    }

    ctx.clearRect(0, 0, targetW, targetH);
    source.draw(ctx, targetW, targetH);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob || blob.size === 0) {
      return { file, originalSize: file.size, optimizedSize: file.size };
    }

    // Keep smaller WebP file if user already picked a compact WebP within dimension bounds
    if (mime === 'image/webp' && scale === 1 && blob.size >= file.size) {
      return { file, originalSize: file.size, optimizedSize: file.size };
    }

    const baseName = (file.name || 'hardware').replace(/\.[^.]+$/, '');
    const webpFile = new File([blob], `${baseName}.webp`, {
      type: 'image/webp',
      lastModified: Date.now()
    });

    return {
      file: webpFile,
      originalSize: file.size,
      optimizedSize: webpFile.size
    };
  } catch {
    // Fallback cleanly to original file (server Cloudinary transform also converts to WebP)
    return { file, originalSize: file.size, optimizedSize: file.size };
  } finally {
    if (source?.cleanup) source.cleanup();
  }
};

/**
 * Inspects local video dimensions and duration using HTMLVideoElement metadata
 * before uploading bytes over the network. Always revokes temporary Object URLs.
 */
export const inspectVideoMetadata = (file) =>
  new Promise((resolve) => {
    if (!file || typeof URL === 'undefined' || typeof document === 'undefined') {
      resolve({ valid: true, width: 0, height: 0, duration: 0 });
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const videoEl = document.createElement('video');
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      videoEl.removeAttribute('src');
      videoEl.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ valid: true, width: 0, height: 0, duration: 0 });
    }, 8000);

    videoEl.preload = 'metadata';
    videoEl.muted = true;
    videoEl.onloadedmetadata = () => {
      finish({
        valid: true,
        width: Number(videoEl.videoWidth) || 0,
        height: Number(videoEl.videoHeight) || 0,
        duration: Number.isFinite(videoEl.duration) ? videoEl.duration : 0
      });
    };
    videoEl.onerror = () => {
      finish({ valid: false, width: 0, height: 0, duration: 0, reason: 'Unreadable or corrupted video file' });
    };
    videoEl.src = objectUrl;
  });

/**
 * Streams a product video directly from Admin browser to Cloudinary using a server-issued
 * short-lived HMAC signature, avoiding Render Free 512MB RAM and proxy timeouts.
 */
export const uploadVideoDirectToCloudinary = (file, signaturePayload, onProgress) =>
  new Promise((resolve, reject) => {
    const { cloudName, apiKey, signature, uploadParams } = signaturePayload || {};
    if (!cloudName || !apiKey || !signature || !uploadParams) {
      reject(new Error('Missing Cloudinary upload signature payload.'));
      return;
    }

    const formData = new FormData();
    Object.entries(uploadParams).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        formData.append(key, String(value));
      }
    });
    formData.append('api_key', apiKey);
    formData.append('signature', signature);
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloudName}/video/upload`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
          resolve({
            url: parsed.secure_url,
            public_id: parsed.public_id || '',
            resource_type: 'video',
            format: parsed.format || 'mp4',
            bytes: Number(parsed.bytes) || file.size,
            width: Number(parsed.width) || 0,
            height: Number(parsed.height) || 0,
            duration: Number(parsed.duration) || 0
          });
          return;
        }
        reject(new Error(parsed?.error?.message || `Cloudinary video upload failed (${xhr.status})`));
      } catch {
        reject(new Error(`Invalid response from Cloudinary (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading video to Cloudinary.'));
    xhr.send(formData);
  });
