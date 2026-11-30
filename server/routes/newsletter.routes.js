import express from 'express';
import { subscribeNewsletter, getSubscribers } from '../controllers/newsletter.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const newsletterRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many newsletter subscription attempts. Please wait a few minutes.'
});

router.post('/subscribe', newsletterRateLimiter, subscribeNewsletter);
router.get('/subscribers', protect, adminOnly, getSubscribers);

export default router;
