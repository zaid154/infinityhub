import express from 'express';
import {
  createRental,
  getMyRentals,
  getAllRentalsAdmin,
  updateRentalStatus
} from '../controllers/rental.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const rentalRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  message: 'Too many rental lease requests. Please wait before trying again.'
});

router.post('/', protect, rentalRateLimiter, createRental);
router.get('/my-rentals', protect, getMyRentals);

router.get('/', protect, adminOnly, getAllRentalsAdmin);
router.put('/:id/status', protect, adminOnly, updateRentalStatus);

export default router;
