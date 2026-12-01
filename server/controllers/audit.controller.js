import AuthAuditLog from '../models/AuthAuditLog.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import EmailLog from '../models/EmailLog.js';
import PaymentAuditLog from '../models/PaymentAuditLog.js';
import { escapeRegex, parsePagination } from '../middleware/validate.js';

const buildDateRangeFilter = (fromRaw, toRaw) => {
  const createdAt = {};
  if (typeof fromRaw === 'string' && fromRaw.trim()) {
    const start = new Date(fromRaw);
    if (!Number.isNaN(start.getTime())) createdAt.$gte = start;
  }
  if (typeof toRaw === 'string' && toRaw.trim()) {
    const end = new Date(toRaw);
    if (!Number.isNaN(end.getTime())) {
      // Include full end day if only YYYY-MM-DD was provided
      if (/^\d{4}-\d{2}-\d{2}$/.test(toRaw.trim())) {
        end.setUTCHours(23, 59, 59, 999);
      }
      createdAt.$lte = end;
    }
  }
  return Object.keys(createdAt).length > 0 ? createdAt : null;
};

// @desc    Get 24-hour Security & Audit summary metrics across all 4 audit channels
// @route   GET /api/admin/logs/summary
// @access  Admin only
export const getAuditLogsSummary = async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [failedLogins24h, passwordResets24h, paymentFlagsTotal, failedEmails24h, adminActions24h] =
      await Promise.all([
        AuthAuditLog.countDocuments({
          createdAt: { $gte: since },
          event_type: { $in: ['LOGIN_FAILED', 'LOGIN_BLOCKED', 'OTP_FAILED'] }
        }),
        AuthAuditLog.countDocuments({
          createdAt: { $gte: since },
          event_type: { $in: ['PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED'] }
        }),
        PaymentAuditLog.countDocuments({ tampering_detected: true }),
        EmailLog.countDocuments({ createdAt: { $gte: since }, status: 'failed' }),
        AdminAuditLog.countDocuments({ createdAt: { $gte: since } })
      ]);

    res.status(200).json({
      success: true,
      summary: {
        failedLogins24h,
        passwordResets24h,
        paymentFlagsTotal,
        failedEmails24h,
        adminActions24h
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Auth & Account Security Logs (Login, Reset Password, OTP, Logout)
// @route   GET /api/admin/logs/auth
// @access  Admin only
export const getAuthAuditLogs = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 30, maxLimit: 100 });
    const query = {};

    const cleanEvent = typeof req.query.event_type === 'string' ? req.query.event_type.trim() : '';
    const cleanStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const cleanSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

    if (cleanEvent && cleanEvent !== 'all') query.event_type = cleanEvent;
    if (cleanStatus && cleanStatus !== 'all') query.status = cleanStatus;

    const dateFilter = buildDateRangeFilter(req.query.from, req.query.to);
    if (dateFilter) query.createdAt = dateFilter;

    if (cleanSearch) {
      const rx = new RegExp(escapeRegex(cleanSearch), 'i');
      query.$or = [{ email: rx }, { ip_address: rx }, { reason: rx }, { event_type: rx }];
    }

    const [logs, total] = await Promise.all([
      AuthAuditLog.find(query)
        .populate('user', 'name company_name role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AuthAuditLog.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: logs.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      logs
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Email & OTP Dispatch Telemetry Logs
// @route   GET /api/admin/logs/email
// @access  Admin only
export const getEmailAuditLogs = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 30, maxLimit: 100 });
    const query = {};

    const cleanTemplate = typeof req.query.templateType === 'string' ? req.query.templateType.trim() : '';
    const cleanStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const cleanSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

    if (cleanTemplate && cleanTemplate !== 'all') query.templateType = cleanTemplate;
    if (cleanStatus && cleanStatus !== 'all') query.status = cleanStatus;

    const dateFilter = buildDateRangeFilter(req.query.from, req.query.to);
    if (dateFilter) query.createdAt = dateFilter;

    if (cleanSearch) {
      const rx = new RegExp(escapeRegex(cleanSearch), 'i');
      query.$or = [{ recipient: rx }, { errorMessage: rx }, { channel: rx }];
    }

    const [logs, total] = await Promise.all([
      EmailLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      EmailLog.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: logs.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      logs
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get Admin Control & Mutation Activity Logs
// @route   GET /api/admin/logs/admin
// @access  Admin only
export const getAdminAuditLogs = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 30, maxLimit: 100 });
    const query = {};

    const cleanAction = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const cleanTarget = typeof req.query.target_type === 'string' ? req.query.target_type.trim() : '';
    const cleanSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';

    if (cleanAction && cleanAction !== 'all') query.action = cleanAction;
    if (cleanTarget && cleanTarget !== 'all') query.target_type = cleanTarget;

    const dateFilter = buildDateRangeFilter(req.query.from, req.query.to);
    if (dateFilter) query.createdAt = dateFilter;

    if (cleanSearch) {
      const rx = new RegExp(escapeRegex(cleanSearch), 'i');
      query.$or = [{ admin_email: rx }, { target_label: rx }, { summary: rx }, { ip_address: rx }];
    }

    const [logs, total] = await Promise.all([
      AdminAuditLog.find(query)
        .populate('admin_user', 'name email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      AdminAuditLog.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: logs.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      logs
    });
  } catch (error) {
    next(error);
  }
};
