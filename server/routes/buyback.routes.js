import express from 'express';
import {
  createBuybackRequest,
  getBuybackRequests,
  updateBuybackRequest
} from '../controllers/buyback.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const buybackRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: 'Too many buyback liquidation requests from this network. Please try again later.'
});

router.post('/', buybackRateLimiter, createBuybackRequest);
router.get('/', protect, adminOnly, getBuybackRequests);
router.put('/:id', protect, adminOnly, updateBuybackRequest);

export default router;
