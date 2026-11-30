import express from 'express';
import { submitGrievance, getAdminGrievances } from '../controllers/grievance.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const grievanceRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: 'Too many grievance requests submitted from this network. Please wait before trying again.'
});

// Public submission
router.post('/submit', grievanceRateLimiter, submitGrievance);

// Admin oversight
router.get('/', protect, adminOnly, getAdminGrievances);

export default router;
