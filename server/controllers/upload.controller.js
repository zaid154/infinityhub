import cloudinary from '../config/cloudinary.js';
import Product from '../models/Product.js';
import { detectMediaSignature, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from '../middleware/upload.js';
import { destroyCloudinaryAsset, normalizePublicId } from '../utils/cloudinaryMedia.js';

const SYNC_VIDEO_COMPRESSION_MAX_BYTES = 35 * 1024 * 1024;
const ALLOWED_VIDEO_FORMATS = 'mp4,webm,mov,ogg,mkv';
const ALLOWED_IMAGE_FORMATS = 'jpg,jpeg,png,webp,gif';
const IMAGE_INCOMING_TRANSFORM = [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto:good', flags: 'strip_profile' }];
const VIDEO_INCOMING_TRANSFORM_STR = 'c_limit,h_720,q_auto:good,vc_h264,w_1280';

const resolveUploadFolder = () => process.env.CLOUDINARY_FOLDER || 'technova-hardware';

const hasCloudinaryConfig = () =>
  Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

/**
 * Streams a validated image or video buffer into Cloudinary using WebP conversion for images
 * and 720p MP4 optimization for video clips to minimize Cloudinary storage and load times.
 */
const uploadStreamToCloudinary = (fileBuffer, folder, resourceKind) => {
  const isVideo = resourceKind === 'video';
  const uploadOptions = {
    folder: folder || resolveUploadFolder(),
    resource_type: isVideo ? 'video' : 'image'
  };

  if (isVideo) {
    uploadOptions.format = 'mp4';
    if (fileBuffer.length <= SYNC_VIDEO_COMPRESSION_MAX_BYTES) {
      uploadOptions.transformation = [
        { width: 1280, height: 720, crop: 'limit', quality: 'auto:good', video_codec: 'h264', audio_codec: 'aac' }
      ];
    } else {
      uploadOptions.eager = [
        { width: 1280, height: 720, crop: 'limit', quality: 'auto:good', video_codec: 'h264', audio_codec: 'aac', format: 'mp4' }
      ];
      uploadOptions.eager_async = true;
    }
  } else {
    uploadOptions.format = 'webp';
    uploadOptions.transformation = IMAGE_INCOMING_TRANSFORM;
  }

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error) return reject(error);
      resolve({
        url: result.secure_url,
        public_id: result.public_id,
        resource_type: isVideo || result.resource_type === 'video' ? 'video' : 'image',
        format: result.format,
        bytes: result.bytes,
        width: result.width,
        height: result.height
      });
    });
    uploadStream.end(fileBuffer);
  });
};

// @desc    Upload multiple product images (stored as compressed WebP) & videos to Cloudinary
// @route   POST /api/upload/images (and /api/upload/media)
// @access  Admin only
export const uploadImages = async (req, res, next) => {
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

    // Verify file content via magic-byte inspection and per-kind file size limits before uploading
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
      if (check.kind === 'video' && file.buffer.length > MAX_VIDEO_BYTES) {
        return res.status(400).json({
          success: false,
          message: `Video "${file.originalname}" exceeds the 60 MB upload limit.`
        });
      }
      verifiedFiles.push({ file, kind: check.kind });
    }

    const uploadedResults = await Promise.all(
      verifiedFiles.map(({ file, kind }) => uploadStreamToCloudinary(file.buffer, resolveUploadFolder(), kind))
    );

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

// @desc    Issue short-lived signed parameters for direct browser-to-Cloudinary video/image upload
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

    const requestedType = req.body?.resource_type === 'image' ? 'image' : 'video';
    const rawSize = Number(req.body?.fileSize || 0);
    if (requestedType === 'video' && rawSize > MAX_VIDEO_BYTES) {
      return res.status(400).json({
        success: false,
        message: 'Video clip exceeds the 60 MB upload limit.'
      });
    }
    if (requestedType === 'image' && rawSize > MAX_IMAGE_BYTES) {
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

    if (requestedType === 'video') {
      paramsToSign.format = 'mp4';
      if (rawSize > SYNC_VIDEO_COMPRESSION_MAX_BYTES) {
        paramsToSign.eager = VIDEO_INCOMING_TRANSFORM_STR;
        paramsToSign.eager_async = 'true';
      } else {
        paramsToSign.transformation = VIDEO_INCOMING_TRANSFORM_STR;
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
      signature,
      uploadParams: paramsToSign
    });
  } catch (error) {
    console.error('[Cloudinary Signature Error]', error?.message || error);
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

    // Guard saved product media against accidental orphan-delete calls unless product itself removed it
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
