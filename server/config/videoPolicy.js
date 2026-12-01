/**
 * Configurable Enterprise Video Optimization Policy & Intelligent Resolution Selector
 * Supports 4K -> 1080p downscaling, 1080p preservation/720p optimization, 720p/480p passthrough
 * without upscaling, and landscape / portrait / square orientation preservation.
 */

const clampNumber = (val, fallback, min, max) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

export const getVideoPolicy = () => {
  const maxSizeMb = clampNumber(process.env.VIDEO_MAX_SIZE_MB, 100, 5, 100);
  const maxDurationSec = clampNumber(process.env.VIDEO_MAX_DURATION_SEC, 120, 10, 600);
  const rawMaxRes = Number(process.env.VIDEO_MAX_RESOLUTION);
  const maxResolution = rawMaxRes === 720 ? 720 : 1080;

  return {
    maxFileSizeMb: maxSizeMb,
    maxFileSizeBytes: maxSizeMb * 1024 * 1024,
    maxDurationSec,
    maxResolution,
    optimize1080pTo720p: process.env.VIDEO_OPTIMIZE_1080P_TO_720P === 'true',
    preferredCodec: (process.env.VIDEO_PREFERRED_CODEC || 'h264').trim().toLowerCase(),
    preferredFormat: (process.env.VIDEO_PREFERRED_FORMAT || 'mp4').trim().toLowerCase(),
    qualityPreset: (process.env.VIDEO_QUALITY_PRESET || 'auto:good').trim(),
    ffmpegCrf: clampNumber(process.env.VIDEO_FFMPEG_CRF, 26, 18, 32),
    stripMetadata: process.env.VIDEO_STRIP_METADATA !== 'false',
    ffmpegMode: (process.env.VIDEO_FFMPEG_ENABLED || 'auto').trim().toLowerCase(),
    syncCloudinaryTransformMaxBytes: 35 * 1024 * 1024
  };
};

/**
 * Classifies source video dimensions & bitrate and returns exact resize/codec targets
 * without ever upscaling lower-resolution clips.
 */
export const selectVideoCompressionPlan = (metadata = {}, policy = getVideoPolicy()) => {
  const width = Math.max(0, Number(metadata.width) || 0);
  const height = Math.max(0, Number(metadata.height) || 0);
  const duration = Math.max(0, Number(metadata.duration) || 0);
  const fileSize = Math.max(0, Number(metadata.fileSize) || 0);
  const hasAudio = metadata.hasAudio !== false;

  const orientation =
    width > 0 && height > 0
      ? height > width
        ? 'portrait'
        : width === height
        ? 'square'
        : 'landscape'
      : 'unknown';

  const longEdge = Math.max(width, height);
  const shortEdge = width > 0 && height > 0 ? Math.min(width, height) : 0;

  let sourceTier = 'unknown';
  let targetShortEdge = Math.min(policy.maxResolution, 1080);
  let targetLongEdge = targetShortEdge <= 720 ? 1280 : 1920;
  let targetBitrate = targetShortEdge <= 720 ? '1500k' : '2400k';
  let crf = policy.ffmpegCrf;
  let shouldResize = true;

  if (longEdge > 1920 || shortEdge > 1080) {
    sourceTier = '4k_uhd';
    targetShortEdge = Math.min(policy.maxResolution, 1080);
    targetLongEdge = targetShortEdge <= 720 ? 1280 : 1920;
    targetBitrate = targetShortEdge <= 720 ? '1600k' : '2600k';
    crf = Math.min(30, policy.ffmpegCrf);
    shouldResize = true;
  } else if (shortEdge > 720 || longEdge > 1280) {
    sourceTier = '1080p';
    if (policy.optimize1080pTo720p || policy.maxResolution <= 720) {
      targetShortEdge = 720;
      targetLongEdge = 1280;
      targetBitrate = '1500k';
      shouldResize = true;
    } else {
      targetShortEdge = 1080;
      targetLongEdge = 1920;
      targetBitrate = '2200k';
      shouldResize = false; // Preserve crisp 1080p, compress via codec/bitrate/CRF
    }
  } else if (shortEdge > 480) {
    sourceTier = '720p';
    targetShortEdge = 720;
    targetLongEdge = 1280;
    targetBitrate = '1200k';
    crf = Math.max(22, policy.ffmpegCrf - 1);
    shouldResize = false; // Never upscale 720p
  } else if (shortEdge > 0) {
    sourceTier = '480p_or_lower';
    targetShortEdge = shortEdge;
    targetLongEdge = longEdge;
    targetBitrate = '800k';
    crf = Math.max(21, policy.ffmpegCrf - 2);
    shouldResize = false; // Never upscale low-res source
  }

  let limitW = 1920;
  let limitH = 1920;
  if (orientation === 'portrait') {
    limitW = targetShortEdge;
    limitH = targetLongEdge;
  } else if (orientation === 'landscape') {
    limitW = targetLongEdge;
    limitH = targetShortEdge;
  } else if (orientation === 'square') {
    limitW = targetShortEdge;
    limitH = targetShortEdge;
  } else {
    // Unknown aspect ratio: symmetric bounding box preserves portrait OR landscape cleanly without distortion
    limitW = policy.maxResolution <= 720 ? 1280 : 1920;
    limitH = policy.maxResolution <= 720 ? 1280 : 1920;
  }

  const transformParts = [
    ...(width === 0 || height === 0 || shouldResize || longEdge > limitH || shortEdge > limitW
      ? ['c_limit', `h_${limitH}`, `w_${limitW}`]
      : ['c_limit', `h_${height}`, `w_${width}`]),
    `q_${policy.qualityPreset}`,
    `vc_${policy.preferredCodec}`,
    `br_${targetBitrate}`
  ];
  if (hasAudio) {
    transformParts.push('ac_aac');
  }
  if (policy.stripMetadata) {
    transformParts.push('fl_strip_profile');
  }

  // Canonical alphabetical order for deterministic signed parameters on Cloudinary
  const cloudinaryTransformStr = [...transformParts].sort().join(',');
  const cloudinaryTransformObj = {
    crop: 'limit',
    width: orientation === 'unknown' ? limitW : Math.min(width || limitW, limitW),
    height: orientation === 'unknown' ? limitH : Math.min(height || limitH, limitH),
    quality: policy.qualityPreset,
    video_codec: policy.preferredCodec,
    bit_rate: targetBitrate,
    ...(hasAudio ? { audio_codec: 'aac' } : {}),
    ...(policy.stripMetadata ? { flags: 'strip_profile' } : {})
  };

  return {
    sourceTier,
    orientation,
    sourceWidth: width,
    sourceHeight: height,
    duration,
    fileSize,
    hasAudio,
    shouldResize,
    limitWidth: limitW,
    limitHeight: limitH,
    targetBitrate,
    crf,
    codec: policy.preferredCodec,
    format: policy.preferredFormat,
    quality: policy.qualityPreset,
    stripMetadata: policy.stripMetadata,
    cloudinaryTransformStr,
    cloudinaryTransformObj
  };
};
