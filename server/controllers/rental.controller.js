import Rental from '../models/Rental.js';
import Product from '../models/Product.js';
import PaymentAuditLog from '../models/PaymentAuditLog.js';
import { isValidObjectId, parsePagination, sanitizeString } from '../middleware/validate.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';
import { reserveRentalStockAtomic, restoreRentalStockAtomic } from '../utils/inventory.js';
import { logAdminAction } from '../utils/auditLogger.js';

const VALID_TENURES = new Map([
  ['1_month', 1],
  ['3_months', 3],
  ['6_months', 6],
  ['12_months', 12]
]);
const VALID_RENTAL_STATUSES = new Set(['active', 'returned', 'overdue', 'cancelled']);
const VALID_RENTAL_PAYMENT_STATUSES = new Set(['pending', 'paid']);

// @desc    Create new enterprise rental lease booking
// @route   POST /api/rentals
// @access  Private
export const createRental = async (req, res, next) => {
  try {
    const {
      product_id,
      quantity,
      tenure,
      deployment_address,
      company_name,
      gstin
    } = req.body || {};

    if (!isValidObjectId(String(product_id || ''))) {
      return res.status(400).json({ success: false, message: 'Valid product_id is required.' });
    }

    const reqQty = Number(quantity);
    if (!Number.isInteger(reqQty) || reqQty <= 0 || reqQty > 1000) {
      return res.status(400).json({
        success: false,
        message: 'Invalid lease quantity. Quantity must be a positive integer up to 1000.'
      });
    }

    const selectedTenure = tenure === undefined || tenure === '' ? '6_months' : String(tenure);
    if (!VALID_TENURES.has(selectedTenure)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid lease tenure. Must be one of: 1_month, 3_months, 6_months, 12_months.'
      });
    }

    const product = await Product.findById(product_id);
    if (!product) return res.status(404).json({ success: false, message: 'Product not found' });

    if (product.is_active === false) {
      return res.status(400).json({
        success: false,
        message: `Product "${product.title}" is currently not available for leasing.`
      });
    }

    if (product.available_for === 'sale') {
      return res.status(400).json({
        success: false,
        message: `Product "${product.title}" is available for direct purchase only, not rental leasing.`
      });
    }

    if (!product.rental_price_monthly || product.rental_price_monthly <= 0) {
      return res.status(400).json({
        success: false,
        message: `Rental pricing not configured for "${product.title}". Please contact procurement.`
      });
    }

    const maxRental = product.rental_stock !== undefined ? product.rental_stock : 0;
    if (reqQty > maxRental) {
      return res.status(400).json({
        success: false,
        message: `Requested ${reqQty} units for lease, but only ${maxRental} units are currently available in the active rental fleet. Please adjust quantity or contact us for a custom procurement quote.`
      });
    }

    const maxPendingRentals = Number(process.env.MAX_PENDING_RENTALS_PER_USER || 5);
    if (req.user.role !== 'admin') {
      const pendingRentalCount = await Rental.countDocuments({
        user: req.user._id,
        payment_status: 'pending',
        status: { $ne: 'cancelled' }
      });
      if (pendingRentalCount >= maxPendingRentals) {
        return res.status(429).json({
          success: false,
          message: 'Pending rental lease limit reached. Please settle an existing agreement or contact procurement.'
        });
      }
    }

    // Reserve rental fleet units atomically BEFORE creating lease record
    const reservedProduct = await reserveRentalStockAtomic(product._id, reqQty);
    if (!reservedProduct) {
      return res.status(409).json({
        success: false,
        message: 'Insufficient rental fleet inventory due to concurrent booking. Please adjust quantity.'
      });
    }

    const startDate = new Date();
    const durationMonths = VALID_TENURES.get(selectedTenure);
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + durationMonths);

    // 100% Server-Side Calculations (Tamper-Proof)
    const baseMonthlyPrice = product.rental_price_monthly;
    const discountRate = selectedTenure === '12_months' ? 0.15 : selectedTenure === '6_months' ? 0.05 : 0;
    const verifiedMonthlyRate = Math.round(baseMonthlyPrice * (1 - discountRate));

    const monthly_subtotal = verifiedMonthlyRate * reqQty;
    const monthly_gst = Math.round(monthly_subtotal * 0.18); // 18% GST statutory rate for hardware leasing
    const total_monthly_recurring = monthly_subtotal + monthly_gst;

    const cleanDeploymentAddress =
      deployment_address && typeof deployment_address === 'object' && !Array.isArray(deployment_address)
        ? {
            street: sanitizeString(deployment_address.street, 250),
            city: sanitizeString(deployment_address.city, 80),
            state: sanitizeString(deployment_address.state, 80),
            pincode: sanitizeString(deployment_address.pincode, 20)
          }
        : {};

    let rental;
    try {
      rental = await Rental.create({
        user: req.user._id,
        product: product._id,
        quantity: reqQty,
        tenure: selectedTenure,
        monthly_rate: verifiedMonthlyRate,
        monthly_subtotal,
        monthly_gst,
        total_monthly_recurring,
        company_name: sanitizeString(company_name, 120) || req.user.company_name || '',
        gstin: sanitizeString(gstin, 30) || req.user.gstin || '',
        deployment_address: cleanDeploymentAddress,
        start_date: startDate,
        end_date: endDate,
        status: 'active',
        payment_status: 'pending'
      });
    } catch (createErr) {
      await restoreRentalStockAtomic(product._id, reqQty);
      throw createErr;
    }

    await PaymentAuditLog.create({
      rental: rental._id,
      user: req.user._id,
      event_type: 'rental_initiated',
      amount: total_monthly_recurring,
      gateway: 'po_invoice',
      status: 'pending',
      tampering_detected: false,
      ip_address: resolveClientIp(req),
      user_agent: sanitizeString(req.headers['user-agent'], 300),
      metadata: {
        agreement_number: rental.agreement_number,
        tenure: rental.tenure,
        monthly_rate: verifiedMonthlyRate
      }
    });

    res.status(201).json({ success: true, message: 'Rental fleet booking confirmed', rental });
  } catch (error) {
    next(error);
  }
};

// @desc    Get customer's rentals
// @route   GET /api/rentals/my-rentals
// @access  Private
export const getMyRentals = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
    const [rentals, total] = await Promise.all([
      Rental.find({ user: req.user._id })
        .populate('product', 'title brand category images specs')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Rental.countDocuments({ user: req.user._id })
    ]);

    res.status(200).json({
      success: true,
      count: rentals.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      rentals
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all rentals (Admin only)
// @route   GET /api/rentals
// @access  Admin only
export const getAllRentalsAdmin = async (req, res, next) => {
  try {
    const { status } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const query = {};
    if (status && status !== 'all' && VALID_RENTAL_STATUSES.has(String(status))) {
      query.status = status;
    }

    const [rentals, total] = await Promise.all([
      Rental.find(query)
        .populate('user', 'name email phone company_name')
        .populate('product', 'title brand category images')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Rental.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: rentals.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      rentals
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update rental status & manage fleet lifecycle reconciliation
// @route   PUT /api/rentals/:id/status
// @access  Admin only
export const updateRentalStatus = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid rental identifier' });
    }

    const status = req.body?.status || req.body?.rental_status;
    const admin_notes = req.body?.admin_notes !== undefined ? req.body.admin_notes : req.body?.notes;
    const payment_status = req.body?.payment_status;

    if (status && !VALID_RENTAL_STATUSES.has(status)) {
      return res.status(400).json({ success: false, message: 'Invalid rental status value' });
    }
    if (payment_status && !VALID_RENTAL_PAYMENT_STATUSES.has(payment_status)) {
      return res.status(400).json({ success: false, message: 'Invalid rental payment_status value' });
    }

    const rental = await Rental.findById(req.params.id);
    if (!rental) return res.status(404).json({ success: false, message: 'Rental record not found' });

    const previousStatus = rental.status;

    // Inventory Lifecycle Reconciliation:
    // Both 'active' and 'overdue' hold fleet inventory until 'returned' or 'cancelled'.
    if (status && status !== previousStatus) {
      const activeStates = ['active', 'overdue', 'allocated', 'pending'];
      const returnedStates = ['returned', 'completed', 'cancelled'];

      if (returnedStates.includes(status) && activeStates.includes(previousStatus)) {
        await restoreRentalStockAtomic(rental.product, rental.quantity);
      } else if (activeStates.includes(status) && returnedStates.includes(previousStatus)) {
        const reserved = await reserveRentalStockAtomic(rental.product, rental.quantity);
        if (!reserved) {
          return res.status(409).json({
            success: false,
            message: 'Cannot reactivate lease: insufficient available rental_stock.'
          });
        }
      }
      rental.status = status;
    }

    if (payment_status && payment_status !== rental.payment_status) {
      await PaymentAuditLog.create({
        rental: rental._id,
        user: req.user._id,
        event_type: 'status_changed',
        amount: rental.total_monthly_recurring || rental.monthly_rate,
        status: 'success',
        ip_address: resolveClientIp(req),
        user_agent: sanitizeString(req.headers['user-agent'], 300),
        metadata: {
          previous_payment_status: rental.payment_status,
          new_payment_status: payment_status,
          updated_by: req.user.email
        }
      });
      rental.payment_status = payment_status;
    }

    if (admin_notes !== undefined) rental.admin_notes = sanitizeString(admin_notes, 1000);

    await rental.save();
    await logAdminAction(req, {
      action: 'RENTAL_STATUS_UPDATED',
      target_type: 'rental',
      target_id: rental._id,
      target_label: rental.rental_number || String(rental._id),
      summary: `Rental ${rental.rental_number || rental._id}: status "${previousStatus}" -> "${rental.status}" (payment: ${rental.payment_status})`,
      changes: {
        previous_status: previousStatus,
        status: rental.status,
        payment_status: rental.payment_status
      }
    });
    res.status(200).json({ success: true, message: 'Rental status updated', rental });
  } catch (error) {
    next(error);
  }
};
