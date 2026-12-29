import Inquiry from '../models/Inquiry.js';
import { sendInquiryAdminAlert } from '../utils/sendEmail.js';
import { isValidObjectId, parsePagination, sanitizeString } from '../middleware/validate.js';

const VALID_INQUIRY_TYPES = new Set(['bulk_purchase', 'rental', 'components', 'amc', 'buyback', 'other']);
const VALID_INQUIRY_STATUSES = new Set(['new', 'contacted', 'quoted', 'converted', 'closed']);

export const createInquiry = async (req, res, next) => {
  try {
    const {
      company_name,
      contact_person,
      email,
      phone,
      inquiry_type,
      product_ref,
      quantity,
      city,
      message
    } = req.body || {};

    const cleanCompany = sanitizeString(company_name, 120);
    const cleanContact = sanitizeString(contact_person, 100);
    const cleanPhone = sanitizeString(phone, 25);

    if (!cleanCompany || !cleanContact || !cleanPhone) {
      return res.status(400).json({
        success: false,
        message: 'Company name, contact person, and phone number are required.'
      });
    }

    const inquiry = await Inquiry.create({
      company_name: cleanCompany,
      contact_person: cleanContact,
      email: sanitizeString(email, 150),
      phone: cleanPhone,
      inquiry_type: VALID_INQUIRY_TYPES.has(String(inquiry_type)) ? String(inquiry_type) : 'bulk_purchase',
      product_ref: sanitizeString(product_ref, 120),
      quantity: sanitizeString(quantity, 60) || '5 - 10 Units',
      city: sanitizeString(city, 80),
      message: sanitizeString(message, 2000),
      status: 'new'
    });

    const notifyEmail = process.env.SUPPORT_EMAIL || process.env.DEFAULT_EMAIL || process.env.SMTP_USER;
    if (notifyEmail) {
      sendInquiryAdminAlert(notifyEmail, inquiry).catch((err) =>
        console.error('[Admin Alert Error]', err.message)
      );
    }

    res.status(201).json({
      success: true,
      message: 'Quotation request received! Our corporate desk will contact you within 2 hours.',
      inquiryId: inquiry._id
    });
  } catch (error) {
    next(error);
  }
};

export const getInquiries = async (req, res, next) => {
  try {
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const query = {};
    if (status && status !== 'all' && VALID_INQUIRY_STATUSES.has(String(status))) {
      query.status = status;
    }

    const [inquiries, total] = await Promise.all([
      Inquiry.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Inquiry.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: inquiries.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      inquiries
    });
  } catch (error) {
    next(error);
  }
};

export const updateInquiry = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid inquiry identifier' });
    }

    const { status, admin_notes } = req.body || {};
    if (status && !VALID_INQUIRY_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid inquiry status value' });
    }

    const inquiry = await Inquiry.findById(req.params.id);

    if (!inquiry) {
      return res.status(404).json({ success: false, message: 'Inquiry not found' });
    }

    if (status) inquiry.status = status;
    if (admin_notes !== undefined) inquiry.admin_notes = sanitizeString(admin_notes, 1000);

    await inquiry.save();

    res.status(200).json({
      success: true,
      message: 'Inquiry updated successfully',
      inquiry
    });
  } catch (error) {
    next(error);
  }
};

export const deleteInquiry = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid inquiry identifier' });
    }

    const inquiry = await Inquiry.findById(req.params.id);
    if (!inquiry) {
      return res.status(404).json({ success: false, message: 'Inquiry not found' });
    }
    await inquiry.deleteOne();
    res.status(200).json({ success: true, message: 'Inquiry deleted successfully' });
  } catch (error) {
    next(error);
  }
};
