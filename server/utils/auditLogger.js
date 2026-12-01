import mongoose from 'mongoose';
import AuthAuditLog from '../models/AuthAuditLog.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';
import { sanitizeString } from '../middleware/validate.js';

const canWriteModel = (Model) =>
  mongoose.connection.readyState === 1 || Model.create !== mongoose.Model.create;

const extractAgent = (req) => sanitizeString(req?.headers?.['user-agent'], 300);

/**
 * Safely records authentication and account-security events without leaking credentials
 * or blocking primary auth requests (or isolated unit tests without live DB).
 */
export const logAuthEvent = async (
  req,
  {
    user = null,
    email = '',
    role = 'unknown',
    event_type,
    status = 'success',
    method = 'password',
    reason = ''
  }
) => {
  try {
    if (!event_type || !canWriteModel(AuthAuditLog)) return null;

    const cleanRole = role === 'admin' || role === 'customer' ? role : 'unknown';
    return await AuthAuditLog.create({
      user: user || null,
      email: sanitizeString(email, 160).toLowerCase(),
      role: cleanRole,
      event_type,
      status,
      method,
      reason: sanitizeString(reason, 300),
      ip_address: req ? resolveClientIp(req) : '',
      user_agent: extractAgent(req)
    });
  } catch (err) {
    console.error('[AuthAuditLog Notice]', err?.message || err);
    return null;
  }
};

/**
 * Safely records administrative control actions (blocks, catalog edits, order/rental transitions).
 */
export const logAdminAction = async (
  req,
  {
    action,
    target_type,
    target_id = '',
    target_label = '',
    summary = '',
    changes = {}
  }
) => {
  try {
    if (!action || !target_type || !canWriteModel(AdminAuditLog)) return null;

    return await AdminAuditLog.create({
      admin_user: req?.user?._id || null,
      admin_email: sanitizeString(req?.user?.email || '', 160).toLowerCase(),
      action,
      target_type,
      target_id: target_id ? String(target_id).slice(0, 80) : '',
      target_label: sanitizeString(target_label, 200),
      summary: sanitizeString(summary, 500),
      changes: changes && typeof changes === 'object' ? changes : {},
      ip_address: req ? resolveClientIp(req) : '',
      user_agent: extractAgent(req)
    });
  } catch (err) {
    console.error('[AdminAuditLog Notice]', err?.message || err);
    return null;
  }
};
