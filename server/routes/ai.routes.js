import express from 'express';
import { chatWithAI, generateProductDescription } from '../controllers/ai.controller.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();

const aiChatLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  message: 'AI concierge rate limit reached for this network. Please wait a few minutes before sending more inquiries.'
});

const aiAdminLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  message: 'Too many description generation requests. Please wait briefly.'
});

router.post('/chat', aiChatLimiter, optionalAuth, chatWithAI);
router.post('/generate-description', protect, adminOnly, aiAdminLimiter, generateProductDescription);

export default router;
