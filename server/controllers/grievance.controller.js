import crypto from 'crypto';
import GrievanceRequest from '../models/GrievanceRequest.js';
import SiteSettings from '../models/SiteSettings.js';
import { parsePagination, sanitizeString } from '../middleware/validate.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';

const VALID_GRIEVANCE_TYPES = new Set([
  'data_erasure',
  'consent_withdrawal',
  'hardware_dispute',
  'sla_escalation',
  'other'
]);

// @desc    Submit statutory grievance or data deletion request (DPDP Act & IT Rules)
// @route   POST /api/grievance/submit
// @access  Public (Rate-limited)
export const submitGrievance = async (req, res, next) => {
  try {
    const rawName = req.body?.full_name || req.body?.name;
    const rawEmail = req.body?.corporate_email || req.body?.email;
    const rawPhone = req.body?.phone;
    const rawCompany = req.body?.company_name || '';
    const rawType = req.body?.request_type || 'data_erasure';
    const rawDetails = req.body?.details || req.body?.description;

    const fullName = sanitizeString(rawName, 120);
    const email = sanitizeString(rawEmail, 150).toLowerCase();
    const details = sanitizeString(rawDetails, 3000);

    if (!fullName || !email || !details) {
      return res.status(400).json({
        success: false,
        message: 'Name, Email, and Grievance Details are mandatory fields.'
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid corporate email address.'
      });
    }

    const requestType = VALID_GRIEVANCE_TYPES.has(String(rawType)) ? String(rawType) : 'other';

    // Generate collision-resistant ticket: GRV-YYYY-<HEX>
    const year = new Date().getFullYear();
    const ticketSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ticketNumber = `GRV-${year}-${ticketSuffix}`;

    // Resolution deadline: 30 days statutory requirement under IT Rules 2021 & DPDP Act
    const resolutionDeadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await GrievanceRequest.create({
      ticket_number: ticketNumber,
      full_name: fullName,
      corporate_email: email,
      phone: sanitizeString(rawPhone, 25),
      company_name: sanitizeString(rawCompany, 120),
      request_type: requestType,
      details,
      status: 'acknowledged',
      resolution_deadline: resolutionDeadline,
      ip_address: resolveClientIp(req)
    });

    const settings = await SiteSettings.findOne().select('grievance_officer').lean();

    res.status(201).json({
      success: true,
      message: 'Statutory grievance request registered and acknowledged.',
      ticket_number: ticketNumber,
      statutory_timeline: {
        acknowledgement_window: 'Within 24 hours',
        resolution_deadline: 'Within 30 days'
      },
      request: {
        ticket_number: ticketNumber,
        email,
        status: 'acknowledged',
        resolution_deadline: resolutionDeadline
      },
      grievance_officer: settings?.grievance_officer || {
        name: 'Statutory Grievance Officer',
        email: 'grievance@example.com'
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get grievance requests (Admin only)
// @route   GET /api/grievance
// @access  Admin only
export const getAdminGrievances = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });
    const [grievances, total] = await Promise.all([
      GrievanceRequest.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      GrievanceRequest.countDocuments()
    ]);
    res.status(200).json({
      success: true,
      count: grievances.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      grievances
    });
  } catch (error) {
    next(error);
  }
};
