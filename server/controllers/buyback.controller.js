import BuybackRequest from '../models/BuybackRequest.js';
import { isValidObjectId, parsePagination, sanitizeString } from '../middleware/validate.js';

const VALID_BUYBACK_STATUSES = new Set(['new', 'inspected', 'quoted', 'accepted', 'picked_up', 'closed']);

export const createBuybackRequest = async (req, res, next) => {
  try {
    const {
      company_name,
      contact_person,
      phone,
      email,
      asset_type,
      approx_quantity,
      city,
      description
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

    const parsedQty = Number(approx_quantity);
    const safeQty = Number.isFinite(parsedQty) && parsedQty >= 1 ? Math.min(Math.round(parsedQty), 100_000) : 10;

    const buyback = await BuybackRequest.create({
      company_name: cleanCompany,
      contact_person: cleanContact,
      phone: cleanPhone,
      email: sanitizeString(email, 150),
      asset_type: sanitizeString(asset_type, 100) || 'Used Laptops / Desktops',
      approx_quantity: safeQty,
      city: sanitizeString(city, 80),
      description: sanitizeString(description, 2000),
      status: 'new'
    });

    res.status(201).json({
      success: true,
      message: 'Asset liquidation request received! Our valuation team will contact you.',
      buybackId: buyback._id
    });
  } catch (error) {
    next(error);
  }
};

export const getBuybackRequests = async (req, res, next) => {
  try {
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const query = {};
    if (status && status !== 'all' && VALID_BUYBACK_STATUSES.has(String(status))) {
      query.status = status;
    }

    const [requests, total] = await Promise.all([
      BuybackRequest.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      BuybackRequest.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: requests.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      requests
    });
  } catch (error) {
    next(error);
  }
};

export const updateBuybackRequest = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid buyback request identifier' });
    }

    const { status, offered_price, admin_notes } = req.body || {};
    if (status && !VALID_BUYBACK_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid buyback status value' });
    }
    if (offered_price !== undefined) {
      const priceNum = Number(offered_price);
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        return res.status(400).json({ success: false, message: 'Offered price must be non-negative.' });
      }
    }

    const item = await BuybackRequest.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ success: false, message: 'Buyback request not found' });
    }

    if (status) item.status = status;
    if (offered_price !== undefined) item.offered_price = Number(offered_price);
    if (admin_notes !== undefined) item.admin_notes = sanitizeString(admin_notes, 1000);

    await item.save();

    res.status(200).json({
      success: true,
      message: 'Buyback request updated successfully',
      item
    });
  } catch (error) {
    next(error);
  }
};
