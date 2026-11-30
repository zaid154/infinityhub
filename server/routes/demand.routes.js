import express from 'express';
import {
  getCustomerDemands,
  updateCustomerDemand,
  deleteCustomerDemand,
  logSearchQuery
} from '../controllers/demand.controller.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const searchLogLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many search demand log events. Please slow down briefly.'
});

// Public route to log catalog searches (authenticated if user has token)
router.post('/log-search', searchLogLimiter, optionalAuth, logSearchQuery);

// Admin-only routes
router.get('/', protect, adminOnly, getCustomerDemands);
router.put('/:id', protect, adminOnly, updateCustomerDemand);
router.delete('/:id', protect, adminOnly, deleteCustomerDemand);

export default router;
