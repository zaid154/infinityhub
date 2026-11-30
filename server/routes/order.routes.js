import express from 'express';
import {
  createOrder,
  getMyOrders,
  getOrderById,
  getAllOrdersAdmin,
  updateOrderStatus
} from '../controllers/order.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const orderRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many order submissions. Please wait before placing another order.'
});

router.post('/', protect, orderRateLimiter, createOrder);
router.get('/my-orders', protect, getMyOrders);
router.get('/:id', protect, getOrderById);

router.get('/', protect, adminOnly, getAllOrdersAdmin);
router.put('/:id/status', protect, adminOnly, updateOrderStatus);

export default router;
