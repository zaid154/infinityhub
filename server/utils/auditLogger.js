import mongoose from 'mongoose';
import AuthAuditLog from '../models/AuthAuditLog.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import MediaUploadLog from '../models/MediaUploadLog.js';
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

/**
 * Safely records image & video optimization telemetry (original vs stored size, duration, codec).
 */
export const logMediaUpload = async (req, payload = {}) => {
  try {
    if (!payload.media_kind || !canWriteModel(MediaUploadLog)) return null;

    const origBytes = Math.max(0, Number(payload.original_bytes) || 0);
    const optBytes = Math.max(0, Number(payload.optimized_bytes) || 0);
    const savedBytes = origBytes > 0 && optBytes > 0 ? Math.max(0, origBytes - optBytes) : 0;
    const savedPct = origBytes > 0 && optBytes > 0 ? Math.max(0, Math.round((savedBytes / origBytes) * 1000) / 10) : 0;

    return await MediaUploadLog.create({
      uploaded_by: req?.user?._id || null,
      admin_email: sanitizeString(req?.user?.email || '', 160).toLowerCase(),
      media_kind: payload.media_kind === 'video' ? 'video' : 'image',
      public_id: sanitizeString(payload.public_id || '', 200),
      url: sanitizeString(payload.url || '', 500),
      status: payload.status || 'success',
      strategy: payload.strategy || 'cloudinary_incoming',
      source_tier: sanitizeString(payload.source_tier || 'unknown', 40),
      orientation: payload.orientation || 'unknown',
      original_bytes: origBytes,
      optimized_bytes: optBytes,
      saved_bytes: savedBytes,
      saved_pct: savedPct,
      duration_sec: Math.max(0, Number(payload.duration_sec) || 0),
      source_width: Math.max(0, Number(payload.source_width) || 0),
      source_height: Math.max(0, Number(payload.source_height) || 0),
      output_width: Math.max(0, Number(payload.output_width) || 0),
      output_height: Math.max(0, Number(payload.output_height) || 0),
      codec: sanitizeString(payload.codec || '', 40),
      format: sanitizeString(payload.format || '', 20),
      has_audio: Boolean(payload.has_audio),
      processing_ms: Math.max(0, Number(payload.processing_ms) || 0),
      error_message: sanitizeString(payload.error_message || '', 300)
    });
  } catch (err) {
    console.error('[MediaUploadLog Notice]', err?.message || err);
    return null;
  }
};
