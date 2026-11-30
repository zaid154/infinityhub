import cloudinary from '../config/cloudinary.js';
import { detectMediaSignature } from '../middleware/upload.js';

// Helper to upload a validated buffer stream to Cloudinary (Images and Videos)
const uploadStreamToCloudinary = (fileBuffer, folder, resourceKind) => {
  const isVideo = resourceKind === 'video';
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: folder || process.env.CLOUDINARY_FOLDER || 'technova-hardware',
        resource_type: isVideo ? 'video' : 'image'
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          url: result.secure_url,
          public_id: result.public_id,
          resource_type: isVideo || result.resource_type === 'video' ? 'video' : 'image',
          format: result.format
        });
      }
    );
    uploadStream.end(fileBuffer);
  });
};

// @desc    Upload multiple product images & videos to Cloudinary
// @route   POST /api/upload/images (also supports videos)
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

    // Verify file content via magic-byte inspection before streaming externally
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
      verifiedFiles.push({ file, kind: check.kind });
    }

    const uploadPromises = verifiedFiles.map(({ file, kind }) =>
      uploadStreamToCloudinary(file.buffer, process.env.CLOUDINARY_FOLDER, kind)
    );

    const uploadedResults = await Promise.all(uploadPromises);

    res.status(200).json({
      success: true,
      message: `${uploadedResults.length} media file(s) uploaded successfully to Cloudinary.`,
      images: uploadedResults,
      media: uploadedResults
    });
  } catch (error) {
    console.error('[Cloudinary Upload Error]', error?.message || error);
    next(error);
  }
};

// @desc    Delete image from Cloudinary
// @route   DELETE /api/upload/images
// @access  Admin only
export const deleteImage = async (req, res, next) => {
  try {
    const { public_id } = req.body || {};
    if (
      typeof public_id !== 'string' ||
      !public_id.trim() ||
      public_id.length > 200 ||
      public_id.includes('..') ||
      !/^[a-zA-Z0-9_][a-zA-Z0-9_\-/]*$/.test(public_id.trim())
    ) {
      return res.status(400).json({ success: false, message: 'A valid Cloudinary public_id is required' });
    }

    const result = await cloudinary.uploader.destroy(public_id.trim());
    res.status(200).json({
      success: true,
      result
    });
  } catch (error) {
    next(error);
  }
};
