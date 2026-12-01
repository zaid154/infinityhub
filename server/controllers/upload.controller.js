import cloudinary from '../config/cloudinary.js';
import Product from '../models/Product.js';
import { getVideoPolicy, selectVideoCompressionPlan } from '../config/videoPolicy.js';
import { detectMediaSignature, MAX_IMAGE_BYTES } from '../middleware/upload.js';
import {
  destroyCloudinaryAsset,
  fetchAuthoritativeCloudinaryAsset,
  normalizePublicId
} from '../utils/cloudinaryMedia.js';
import {
  compressVideoBufferWithFfmpeg,
  isFfmpegAvailable,
  probeVideoBuffer
} from '../utils/ffmpegOptimizer.js';
import { logMediaUpload } from '../utils/auditLogger.js';

const ALLOWED_VIDEO_FORMATS = 'mp4,webm,mov,ogg,mkv';
const ALLOWED_IMAGE_FORMATS = 'jpg,jpeg,png,webp,gif';
const IMAGE_INCOMING_TRANSFORM = [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto:good', flags: 'strip_profile' }];

const resolveUploadFolder = () => process.env.CLOUDINARY_FOLDER || 'technova-hardware';

const hasCloudinaryConfig = () =>
  Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

const inferExtension = (file, formatHint = '') => {
  if (formatHint === 'webm_or_mkv') return 'webm';
  if (formatHint === 'ogg') return 'ogg';
  const extMatch = typeof file?.originalname === 'string' ? file.originalname.match(/\.([a-z0-9]{2,5})$/i) : null;
  return extMatch ? extMatch[1].toLowerCase() : 'mp4';
};

/**
 * Streams a validated image or video buffer into Cloudinary using WebP conversion for images
 * and resolution-aware MP4 optimization for video clips.
 */
const streamBufferToCloudinary = (buffer, uploadOptions) =>
  new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      resolve(result);
    });
    uploadStream.end(buffer);
  });

const uploadSingleMediaWithOptimization = async ({ file, kind, format }, policy, req) => {
  const startedAt = Date.now();
  const folder = resolveUploadFolder();

  if (kind !== 'video') {
    const originalBytes = file.buffer.length;
    const result = await streamBufferToCloudinary(file.buffer, {
      folder,
      resource_type: 'image',
      format: 'webp',
      transformation: IMAGE_INCOMING_TRANSFORM
    });

    const outBytes = Number(result.bytes) || originalBytes;
    const savedPct = originalBytes > 0 ? Math.max(0, Math.round(((originalBytes - outBytes) / originalBytes) * 1000) / 10) : 0;

    await logMediaUpload(req, {
      media_kind: 'image',
      public_id: result.public_id,
      url: result.secure_url,
      status: 'success',
      strategy: format === 'webp' ? 'client_webp' : 'cloudinary_incoming',
      original_bytes: originalBytes,
      optimized_bytes: outBytes,
      output_width: result.width,
      output_height: result.height,
      format: result.format || 'webp',
      processing_ms: Date.now() - startedAt
    });

    return {
      url: result.secure_url,
      public_id: result.public_id,
      resource_type: 'image',
      format: result.format || 'webp',
      width: Number(result.width) || 0,
      height: Number(result.height) || 0,
      original_bytes: originalBytes,
      optimized_bytes: outBytes,
      compression_ratio_pct: savedPct
    };
  }

  // Video path: probe if ffprobe is available, enforce duration, compress via FFmpeg (if enabled) or Cloudinary
  const originalBytes = file.buffer.length;
  const ext = inferExtension(file, format);
  const ffmpegReady = await isFfmpegAvailable(policy.ffmpegMode);
  let probeMeta = { width: 0, height: 0, duration: 0, bitRate: 0, hasAudio: true, codec: '' };

  if (ffmpegReady) {
    const probed = await probeVideoBuffer(file.buffer, ext);
    if (!probed.valid) {
      const err = new Error(probed.reason || 'Uploaded video stream is corrupted or unreadable.');
      err.statusCode = 400;
      throw err;
    }
    if (probed.duration > policy.maxDurationSec) {
      const err = new Error(
        `Video duration (${Math.round(probed.duration)}s) exceeds the ${policy.maxDurationSec}s maximum limit.`
      );
      err.statusCode = 400;
      throw err;
    }
    probeMeta = probed;
  }

  const plan = selectVideoCompressionPlan({ ...probeMeta, fileSize: originalBytes }, policy);
  let bufferToUpload = file.buffer;
  let strategy = 'cloudinary_incoming';
  let outputWidth = probeMeta.width;
  let outputHeight = probeMeta.height;
  let outputCodec = probeMeta.codec;

  if (ffmpegReady) {
    try {
      const compressed = await compressVideoBufferWithFfmpeg(file.buffer, plan, { ext });
      bufferToUpload = compressed.buffer;
      strategy = compressed.usedCompressed ? 'ffmpeg_local' : 'cloudinary_incoming';
      if (compressed.outputMeta) {
        outputWidth = compressed.outputMeta.width || outputWidth;
        outputHeight = compressed.outputMeta.height || outputHeight;
        outputCodec = compressed.outputMeta.codec || policy.preferredCodec;
      }
    } catch (ffErr) {
      console.warn('[FFmpeg Fallback -> Cloudinary Incoming]', ffErr?.message || ffErr);
      bufferToUpload = file.buffer;
      strategy = 'cloudinary_incoming';
    }
  }

  const uploadOptions = {
    folder,
    resource_type: 'video',
    format: policy.preferredFormat
  };

  if (strategy === 'ffmpeg_local') {
    if (policy.stripMetadata) {
      uploadOptions.flags = 'strip_profile';
    }
  } else if (bufferToUpload.length <= policy.syncCloudinaryTransformMaxBytes) {
    uploadOptions.transformation = [plan.cloudinaryTransformObj];
  } else {
    strategy = 'cloudinary_eager';
    uploadOptions.eager = [plan.cloudinaryTransformObj];
    uploadOptions.eager_async = true;
  }

  const result = await streamBufferToCloudinary(bufferToUpload, uploadOptions);
  const storedBytes = Number(result.bytes) || bufferToUpload.length;
  const finalWidth = Number(result.width) || outputWidth || 0;
  const finalHeight = Number(result.height) || outputHeight || 0;
  const durationSec = Number(result.duration) || probeMeta.duration || 0;
  const finalCodec = result.video?.codec || outputCodec || policy.preferredCodec;
  const finalHasAudio = Boolean(result.audio?.codec ? result.audio.codec !== 'none' : probeMeta.hasAudio);
  const savedPct = originalBytes > 0 ? Math.max(0, Math.round(((originalBytes - storedBytes) / originalBytes) * 1000) / 10) : 0;

  // Authoritative server-side duration check even when ffprobe was absent
  if (durationSec > policy.maxDurationSec) {
    await destroyCloudinaryAsset(result.public_id, 'video').catch(() => {});
    await logMediaUpload(req, {
      media_kind: 'video',
      public_id: result.public_id,
      status: 'rejected',
      strategy,
      source_tier: plan.sourceTier,
      orientation: plan.orientation,
      original_bytes: originalBytes,
      optimized_bytes: storedBytes,
      duration_sec: durationSec,
      error_message: `Rejected video exceeding ${policy.maxDurationSec}s duration cap`
    });
    const err = new Error(`Video duration (${Math.round(durationSec)}s) exceeds the ${policy.maxDurationSec}s limit.`);
    err.statusCode = 400;
    throw err;
  }

  await logMediaUpload(req, {
    media_kind: 'video',
    public_id: result.public_id,
    url: result.secure_url,
    status: 'success',
    strategy,
    source_tier: plan.sourceTier,
    orientation: plan.orientation,
    original_bytes: originalBytes,
    optimized_bytes: storedBytes,
    duration_sec: durationSec,
    source_width: probeMeta.width,
    source_height: probeMeta.height,
    output_width: finalWidth,
    output_height: finalHeight,
    codec: finalCodec,
    format: result.format || policy.preferredFormat,
    has_audio: finalHasAudio,
    processing_ms: Date.now() - startedAt
  });

  return {
    url: result.secure_url,
    public_id: result.public_id,
    resource_type: 'video',
    format: result.format || policy.preferredFormat,
    width: finalWidth,
    height: finalHeight,
    duration_sec: durationSec,
    codec: finalCodec,
    has_audio: finalHasAudio,
    original_bytes: originalBytes,
    optimized_bytes: storedBytes,
    compression_ratio_pct: savedPct,
    strategy
  };
};

// @desc    Upload multiple product images (stored as compressed WebP) & videos to Cloudinary
// @route   POST /api/upload/images (and /api/upload/media)
// @access  Admin only
export const uploadImages = async (req, res, next) => {
  const uploadedForRollback = [];
  try {
    const files = req.files
      ? Array.isArray(req.files)
        ? req.files
        : [...(req.files.images || []), ...(req.files.media || [])]
      : [];

    if (!files || files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No media files uploaded.'
      });
    }

    if (!hasCloudinaryConfig()) {
      return res.status(503).json({
        success: false,
        message: 'Cloudinary storage credentials are not configured on the server.'
      });
    }

    const policy = getVideoPolicy();
    const verifiedFiles = [];

    for (const file of files) {
      const check = detectMediaSignature(file.buffer);
      if (!check.valid) {
        return res.status(400).json({
          success: false,
          message: `File "${file.originalname}" rejected: ${check.reason}.`
        });
      }
      const declaredIsVideo = typeof file.mimetype === 'string' && file.mimetype.toLowerCase().startsWith('video/');
      if (declaredIsVideo && check.kind !== 'video') {
        return res.status(400).json({
          success: false,
          message: `File "${file.originalname}" content does not match declared video MIME type.`
        });
      }
      if (!declaredIsVideo && check.kind !== 'image') {
        return res.status(400).json({
          success: false,
          message: `File "${file.originalname}" content does not match declared image MIME type.`
        });
      }
      if (check.kind === 'image' && file.buffer.length > MAX_IMAGE_BYTES) {
        return res.status(400).json({
          success: false,
          message: `Image "${file.originalname}" exceeds the 10 MB Cloudinary upload limit.`
        });
      }
      if (check.kind === 'video' && file.buffer.length > policy.maxFileSizeBytes) {
        return res.status(400).json({
          success: false,
          message: `Video "${file.originalname}" exceeds the ${policy.maxFileSizeMb} MB upload limit.`
        });
      }
      verifiedFiles.push({ file, kind: check.kind, format: check.format });
    }

    const settled = await Promise.allSettled(
      verifiedFiles.map((entry) => uploadSingleMediaWithOptimization(entry, policy, req))
    );

    const uploadedResults = [];
    let firstFailure = null;
    for (const outcome of settled) {
      if (outcome.status === 'fulfilled') {
        uploadedResults.push(outcome.value);
        uploadedForRollback.push(outcome.value);
      } else if (!firstFailure) {
        firstFailure = outcome.reason;
      }
    }

    if (firstFailure) {
      // Clean up any partial batch uploads so failed multi-file uploads leave zero orphans
      await Promise.allSettled(
        uploadedForRollback.map((item) => destroyCloudinaryAsset(item.public_id, item.resource_type))
      );
      await logMediaUpload(req, {
        media_kind: verifiedFiles.some((v) => v.kind === 'video') ? 'video' : 'image',
        status: 'failed',
        error_message: firstFailure?.message || 'Batch upload failed'
      });
      if (firstFailure.statusCode) {
        return res.status(firstFailure.statusCode).json({ success: false, message: firstFailure.message });
      }
      throw firstFailure;
    }

    res.status(200).json({
      success: true,
      message: `${uploadedResults.length} media file(s) optimized and uploaded to Cloudinary.`,
      images: uploadedResults,
      media: uploadedResults
    });
  } catch (error) {
    console.error('[Cloudinary Upload Error]', error?.message || error);
    next(error);
  }
};

// @desc    Issue resolution-aware signed parameters for direct browser-to-Cloudinary video/image upload
// @route   POST /api/upload/signature
// @access  Admin only
export const getUploadSignature = async (req, res, next) => {
  try {
    if (!hasCloudinaryConfig()) {
      return res.status(503).json({
        success: false,
        message: 'Cloudinary storage credentials are not configured on the server.'
      });
    }

    const policy = getVideoPolicy();
    const requestedType = req.body?.resource_type === 'image' ? 'image' : 'video';
    const rawSize = Math.max(0, Number(req.body?.fileSize || 0));
    const width = Math.max(0, Number(req.body?.width || 0));
    const height = Math.max(0, Number(req.body?.height || 0));
    const duration = Math.max(0, Number(req.body?.duration || 0));

    if (requestedType === 'video') {
      if (rawSize > policy.maxFileSizeBytes) {
        return res.status(400).json({
          success: false,
          message: `Video clip exceeds the ${policy.maxFileSizeMb} MB upload limit.`
        });
      }
      if (duration > policy.maxDurationSec) {
        return res.status(400).json({
          success: false,
          message: `Video duration (${Math.round(duration)}s) exceeds the ${policy.maxDurationSec}s policy limit.`
        });
      }
    } else if (rawSize > MAX_IMAGE_BYTES) {
      return res.status(400).json({
        success: false,
        message: 'Image exceeds the 10 MB upload limit.'
      });
    }

    const timestamp = Math.round(Date.now() / 1000);
    const folder = resolveUploadFolder();
    const paramsToSign = {
      folder,
      timestamp,
      allowed_formats: requestedType === 'video' ? ALLOWED_VIDEO_FORMATS : ALLOWED_IMAGE_FORMATS
    };

    let compressionPlan = null;
    let strategy = 'cloudinary_incoming';

    if (requestedType === 'video') {
      compressionPlan = selectVideoCompressionPlan({ width, height, duration, fileSize: rawSize }, policy);
      paramsToSign.format = policy.preferredFormat;

      if (rawSize > policy.syncCloudinaryTransformMaxBytes) {
        paramsToSign.eager = compressionPlan.cloudinaryTransformStr;
        paramsToSign.eager_async = 'true';
        strategy = 'cloudinary_eager';
      } else {
        paramsToSign.transformation = compressionPlan.cloudinaryTransformStr;
        strategy = 'cloudinary_incoming';
      }
    } else {
      paramsToSign.format = 'webp';
      paramsToSign.transformation = 'c_limit,fl_strip_profile,h_1400,q_auto:good,w_1400';
    }

    const signature = cloudinary.utils.api_sign_request(paramsToSign, process.env.CLOUDINARY_API_SECRET);

    res.status(200).json({
      success: true,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      resource_type: requestedType,
      strategy,
      policy: {
        maxFileSizeMb: policy.maxFileSizeMb,
        maxDurationSec: policy.maxDurationSec,
        maxResolution: policy.maxResolution
      },
      compressionPlan,
      signature,
      uploadParams: paramsToSign
    });
  } catch (error) {
    console.error('[Cloudinary Signature Error]', error?.message || error);
    next(error);
  }
};

// @desc    Server-verify directly uploaded Cloudinary video metadata, enforce duration/size policy, and record savings telemetry
// @route   POST /api/upload/verify-video
// @access  Admin only
export const verifyUploadedVideo = async (req, res, next) => {
  try {
    const cleanId = normalizePublicId(req.body?.public_id);
    if (!cleanId) {
      return res.status(400).json({ success: false, message: 'A valid Cloudinary public_id is required.' });
    }

    if (!hasCloudinaryConfig()) {
      return res.status(503).json({ success: false, message: 'Cloudinary storage credentials are missing.' });
    }

    const policy = getVideoPolicy();
    const originalBytesHint = Math.max(0, Number(req.body?.original_bytes || 0));
    const sourceWidthHint = Math.max(0, Number(req.body?.source_width || 0));
    const sourceHeightHint = Math.max(0, Number(req.body?.source_height || 0));
    const requestedStrategy = req.body?.strategy === 'cloudinary_eager' ? 'cloudinary_eager' : 'cloudinary_incoming';

    const authAsset = await fetchAuthoritativeCloudinaryAsset(cleanId, 'video');
    if (!authAsset || !authAsset.url) {
      return res.status(404).json({ success: false, message: 'Uploaded video could not be verified on Cloudinary.' });
    }

    if (authAsset.duration > policy.maxDurationSec) {
      await destroyCloudinaryAsset(cleanId, 'video').catch(() => {});
      await logMediaUpload(req, {
        media_kind: 'video',
        public_id: cleanId,
        status: 'rejected',
        strategy: requestedStrategy,
        original_bytes: originalBytesHint || authAsset.bytes,
        optimized_bytes: authAsset.bytes,
        duration_sec: authAsset.duration,
        source_width: sourceWidthHint || authAsset.width,
        source_height: sourceHeightHint || authAsset.height,
        error_message: `Rejected video (${Math.round(authAsset.duration)}s > ${policy.maxDurationSec}s)`
      });
      return res.status(400).json({
        success: false,
        message: `Uploaded video (${Math.round(authAsset.duration)}s) exceeded the ${policy.maxDurationSec}s policy limit and was purged.`
      });
    }

    if (authAsset.bytes > policy.maxFileSizeBytes) {
      await destroyCloudinaryAsset(cleanId, 'video').catch(() => {});
      await logMediaUpload(req, {
        media_kind: 'video',
        public_id: cleanId,
        status: 'rejected',
        strategy: requestedStrategy,
        original_bytes: originalBytesHint || authAsset.bytes,
        optimized_bytes: authAsset.bytes,
        error_message: `Rejected video exceeding ${policy.maxFileSizeMb} MB`
      });
      return res.status(400).json({
        success: false,
        message: `Uploaded video exceeds the ${policy.maxFileSizeMb} MB storage cap and was purged.`
      });
    }

    const baselineOriginal = originalBytesHint > 0 ? originalBytesHint : authAsset.bytes;
    const savedBytes = baselineOriginal > authAsset.bytes ? baselineOriginal - authAsset.bytes : 0;
    const savedPct = baselineOriginal > 0 ? Math.round((savedBytes / baselineOriginal) * 1000) / 10 : 0;
    const plan = selectVideoCompressionPlan(
      {
        width: sourceWidthHint || authAsset.width,
        height: sourceHeightHint || authAsset.height,
        duration: authAsset.duration,
        fileSize: baselineOriginal
      },
      policy
    );

    await logMediaUpload(req, {
      media_kind: 'video',
      public_id: cleanId,
      url: authAsset.url,
      status: 'success',
      strategy: requestedStrategy,
      source_tier: plan.sourceTier,
      orientation: plan.orientation,
      original_bytes: baselineOriginal,
      optimized_bytes: authAsset.bytes,
      duration_sec: authAsset.duration,
      source_width: sourceWidthHint || authAsset.width,
      source_height: sourceHeightHint || authAsset.height,
      output_width: authAsset.width,
      output_height: authAsset.height,
      codec: authAsset.codec || policy.preferredCodec,
      format: authAsset.format || policy.preferredFormat,
      has_audio: authAsset.hasAudio
    });

    res.status(200).json({
      success: true,
      media: {
        url: authAsset.url,
        public_id: authAsset.public_id,
        resource_type: 'video',
        format: authAsset.format || policy.preferredFormat,
        width: authAsset.width,
        height: authAsset.height,
        duration_sec: authAsset.duration,
        codec: authAsset.codec || policy.preferredCodec,
        has_audio: authAsset.hasAudio,
        original_bytes: baselineOriginal,
        optimized_bytes: authAsset.bytes,
        compression_ratio_pct: savedPct
      }
    });
  } catch (error) {
    console.error('[Verify Uploaded Video Error]', error?.message || error);
    next(error);
  }
};

// @desc    Delete image or video from Cloudinary cleanly (preserving assets referenced by saved products)
// @route   DELETE /api/upload/images (and /api/upload/media)
// @access  Admin only
export const deleteImage = async (req, res, next) => {
  try {
    const cleanId = normalizePublicId(req.body?.public_id);
    if (!cleanId) {
      return res.status(400).json({ success: false, message: 'A valid Cloudinary public_id is required' });
    }

    const resourceType = req.body?.resource_type === 'video' ? 'video' : 'image';

    const stillReferenced = await Product.exists({ 'images.public_id': cleanId });
    if (stillReferenced) {
      return res.status(200).json({
        success: true,
        skipped: true,
        message: 'Cloudinary deletion deferred until product update or delete because asset is still attached.'
      });
    }

    const result = await destroyCloudinaryAsset(cleanId, resourceType);
    res.status(200).json({
      success: true,
      result
    });
  } catch (error) {
    next(error);
  }
};
