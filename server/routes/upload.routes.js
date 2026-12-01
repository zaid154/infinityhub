import express from 'express';
import {
  uploadImages,
  deleteImage,
  getUploadSignature,
  verifyUploadedVideo
} from '../controllers/upload.controller.js';
import { upload } from '../middleware/upload.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

const uploadRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 45,
  message: 'Too many media upload requests from this network. Please pause briefly before uploading again.'
});

// Allow up to 10 photos or videos in a single upload with strict Admin auth + rate limiting
router.post('/images', protect, adminOnly, uploadRateLimiter, upload.array('images', 10), uploadImages);
router.post('/media', protect, adminOnly, uploadRateLimiter, upload.array('media', 10), uploadImages);
router.post('/signature', protect, adminOnly, uploadRateLimiter, getUploadSignature);
router.post('/verify-video', protect, adminOnly, uploadRateLimiter, verifyUploadedVideo);
router.delete('/images', protect, adminOnly, deleteImage);
router.delete('/media', protect, adminOnly, deleteImage);

export default router;
