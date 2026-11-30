import express from 'express';
import {
  getPublicSettings,
  getRemittanceDetails,
  getSettings,
  updateSettings,
  revertSettings,
  getDeliveryZones,
  checkPincodeDelivery,
  addDeliveryZone,
  updateDeliveryZone,
  deleteDeliveryZone
} from '../controllers/settings.controller.js';
import { protect, adminOnly, optionalAuth } from '../middleware/auth.js';
import { createIpRateLimiter } from '../middleware/securityMiddleware.js';

const router = express.Router();
const pincodeCheckLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  message: 'Too many pincode delivery lookups from this network. Please wait briefly.'
});

// Public sanitized settings endpoint (Singleflight + SWR cached)
router.get('/public', getPublicSettings);

// Authenticated PO remittance bank details endpoint (Private to signed-in users)
router.get('/remittance', protect, getRemittanceDetails);

// Full settings endpoint: sanitized for public callers; full + audit logs for Admin only
router.get('/', optionalAuth, getSettings);

// Admin-only modification endpoints
router.put('/', protect, adminOnly, updateSettings);
router.post('/revert', protect, adminOnly, revertSettings);

// Delivery Zones
router.get('/delivery-zones', getDeliveryZones);
router.get('/delivery-zones/check/:pincode', pincodeCheckLimiter, checkPincodeDelivery);
router.post('/delivery-zones', protect, adminOnly, addDeliveryZone);
router.put('/delivery-zones/:id', protect, adminOnly, updateDeliveryZone);
router.delete('/delivery-zones/:id', protect, adminOnly, deleteDeliveryZone);

export default router;
