import express from 'express';
import {
  createInquiry,
  getInquiries,
  updateInquiry,
  deleteInquiry
} from '../controllers/inquiry.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const inquiryRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many quotation inquiries from this network. Please wait before submitting another request.'
});

router.post('/', inquiryRateLimiter, createInquiry);
router.get('/', protect, adminOnly, getInquiries);
router.put('/:id', protect, adminOnly, updateInquiry);
router.delete('/:id', protect, adminOnly, deleteInquiry);

export default router;
