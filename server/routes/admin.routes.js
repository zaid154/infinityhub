import express from 'express';
import { getDashboardAnalytics, getCustomers, toggleBlockCustomer } from '../controllers/admin.controller.js';
import {
  getAuditLogsSummary,
  getAuthAuditLogs,
  getEmailAuditLogs,
  getAdminAuditLogs
} from '../controllers/audit.controller.js';
import {
  getMediaTelemetry,
  inspectOrphanMedia,
  purgeOrphanMedia
} from '../controllers/mediaAudit.controller.js';
import { protect, adminOnly } from '../middleware/auth.js';

const router = express.Router();

router.get('/analytics', protect, adminOnly, getDashboardAnalytics);
router.get('/customers', protect, adminOnly, getCustomers);
router.put('/customers/:id/block', protect, adminOnly, toggleBlockCustomer);

// Commercial B2B Security & Audit Logs
router.get('/logs/summary', protect, adminOnly, getAuditLogsSummary);
router.get('/logs/auth', protect, adminOnly, getAuthAuditLogs);
router.get('/logs/email', protect, adminOnly, getEmailAuditLogs);
router.get('/logs/admin', protect, adminOnly, getAdminAuditLogs);

// Cloudinary Storage Monitoring & Safe Orphan Detection
router.get('/media/telemetry', protect, adminOnly, getMediaTelemetry);
router.get('/media/orphans', protect, adminOnly, inspectOrphanMedia);
router.post('/media/orphans/cleanup', protect, adminOnly, purgeOrphanMedia);

export default router;
