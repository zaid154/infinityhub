import crypto from 'crypto';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import DeliveryZone from '../models/DeliveryZone.js';
import PaymentAuditLog from '../models/PaymentAuditLog.js';
import razorpayInstance from '../config/razorpay.js';
import {
  escapeRegex,
  isValidObjectId,
  parsePagination,
  sanitizeString
} from '../middleware/validate.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';
import { logAdminAction } from '../utils/auditLogger.js';
import {
  getCachedActiveDeliveryZones,
  reserveSaleStockAtomic,
  restoreSaleStockAtomic
} from '../utils/inventory.js';
import { isProductionLike } from '../utils/origins.js';

const VALID_ORDER_STATUSES = new Set(['placed', 'confirmed', 'shipped', 'delivered', 'cancelled']);
const VALID_PAYMENT_STATUSES = new Set(['pending', 'paid', 'failed', 'refunded']);

const sanitizeShippingAddress = (raw) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return {
    company_name: sanitizeString(raw.company_name, 120),
    contact_person: sanitizeString(raw.contact_person, 100),
    phone: sanitizeString(raw.phone, 25),
    street: sanitizeString(raw.street, 250),
    city: sanitizeString(raw.city, 80),
    state: sanitizeString(raw.state, 80),
    pincode: sanitizeString(raw.pincode, 20),
    gst_number: sanitizeString(raw.gst_number, 30)
  };
};

// @desc    Create new order & initiate Razorpay order or Corporate PO
// @route   POST /api/orders
// @access  Private
export const createOrder = async (req, res, next) => {
  try {
    const { items, shipping_address, delivery_zone_id, payment_method = 'razorpay' } = req.body || {};

    if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
      return res.status(400).json({ success: false, message: 'Order must contain between 1 and 50 items.' });
    }

    // Aggregate quantities per unique product_id to prevent split-line stock bypasses
    const aggregatedQtyByProduct = new Map();
    for (const item of items) {
      if (!item || typeof item !== 'object' || !isValidObjectId(String(item.product_id || ''))) {
        return res.status(400).json({ success: false, message: 'Each order item must specify a valid product_id.' });
      }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 1000) {
        return res.status(400).json({
          success: false,
          message: 'Invalid item quantity. Quantity must be a positive integer up to 1000.'
        });
      }
      const pid = String(item.product_id);
      aggregatedQtyByProduct.set(pid, (aggregatedQtyByProduct.get(pid) || 0) + qty);
    }

    const uniqueProductIds = Array.from(aggregatedQtyByProduct.keys());
    const products = await Product.find({ _id: { $in: uniqueProductIds } });
    const productById = new Map(products.map((p) => [p._id.toString(), p]));

    let subtotal = 0;
    let total_gst = 0;
    const orderItems = [];
    const normalizedItems = [];

    for (const pid of uniqueProductIds) {
      const product = productById.get(pid);
      if (!product) {
        return res.status(404).json({ success: false, message: `Product ${pid} not found` });
      }

      if (product.is_active === false) {
        return res.status(400).json({
          success: false,
          message: `Product "${product.title}" is currently unavailable for order.`
        });
      }

      if (product.available_for === 'rent') {
        return res.status(400).json({
          success: false,
          message: `Product "${product.title}" is available for enterprise rental leasing only, not direct purchase.`
        });
      }

      if (!product.sale_price || product.sale_price <= 0) {
        return res.status(400).json({
          success: false,
          message: `Invalid purchase pricing for "${product.title}". Please request a custom quote.`
        });
      }

      const qty = aggregatedQtyByProduct.get(pid);
      const maxSale = product.sale_stock !== undefined ? product.sale_stock : product.stock_quantity;
      if (qty > maxSale) {
        return res.status(400).json({
          success: false,
          message: `Requested ${qty} units of "${product.title}", but only ${maxSale} units are available for immediate purchase. Please adjust quantity.`
        });
      }

      const unitPrice = product.sale_price;
      const itemSubtotal = unitPrice * qty;
      const gstRate = product.gst_rate ?? 18;
      const itemGst = Math.round((itemSubtotal * gstRate) / 100);
      const itemTotal = itemSubtotal + itemGst;

      subtotal += itemSubtotal;
      total_gst += itemGst;

      orderItems.push({
        product: product._id,
        title: product.title,
        price: unitPrice,
        quantity: qty,
        gst_rate: gstRate,
        gst_amount: itemGst,
        total: itemTotal
      });
      normalizedItems.push({ product_id: product._id, quantity: qty });
    }

    const cleanAddress = sanitizeShippingAddress(shipping_address);
    if (!cleanAddress.street && !cleanAddress.city && !cleanAddress.pincode) {
      return res.status(400).json({
        success: false,
        message: 'Valid shipping address with street, city, or pincode is required.'
      });
    }

    // 100% Server-Enforced Delivery Zone Resolution via cached active zones
    let delivery_charges = 0;
    let matchedZoneId = null;

    const activeZones = await getCachedActiveDeliveryZones();
    const pin = (cleanAddress.pincode || '').trim();
    const city = (cleanAddress.city || '').trim().toLowerCase();
    const state = (cleanAddress.state || '').trim().toLowerCase();

    let zone = null;
    if (pin && pin.length >= 2) {
      zone = activeZones.find((z) =>
        Array.isArray(z.pincode_prefixes) && z.pincode_prefixes.some((p) => p && pin.startsWith(p.trim()))
      );
    }
    if (!zone && city) {
      zone = activeZones.find((z) =>
        Array.isArray(z.cities) && z.cities.some((c) => c && (city === c.trim().toLowerCase() || city.includes(c.trim().toLowerCase())))
      );
    }
    if (!zone && state) {
      zone = activeZones.find((z) =>
        Array.isArray(z.states) && z.states.some((s) => s && (state === s.trim().toLowerCase() || state.includes(s.trim().toLowerCase())))
      );
    }
    if (!zone) {
      zone = activeZones.find((z) =>
        (z.zone_name || '').toLowerCase().includes('rest of') ||
        (Array.isArray(z.cities) && z.cities.some((c) => (c || '').toLowerCase().includes('all other')))
      );
    }

    if (zone) {
      delivery_charges = zone.delivery_charge || 0;
      matchedZoneId = zone._id;
    }

    if (delivery_charges === 0 && delivery_zone_id && isValidObjectId(String(delivery_zone_id))) {
      const explicitZone = await DeliveryZone.findById(delivery_zone_id).lean();
      if (explicitZone && explicitZone.is_active) {
        delivery_charges = explicitZone.delivery_charge || 0;
        matchedZoneId = explicitZone._id;
      }
    }

    const grand_total = subtotal + total_gst + delivery_charges;
    if (!Number.isFinite(grand_total) || grand_total <= 0) {
      return res.status(400).json({ success: false, message: 'Computed order total must be positive.' });
    }

    const clientIp = resolveClientIp(req);
    const userAgent = sanitizeString(req.headers['user-agent'], 300);

    // Handle B2B Corporate Purchase Order (Net-30 / Proforma / Wire)
    const isPoMethod = ['po', 'po_invoice', 'invoice', 'net30', 'offline'].includes(String(payment_method).toLowerCase());
    if (isPoMethod) {
      const maxPendingPo = Number(process.env.MAX_PENDING_PO_PER_USER || 10);
      if (req.user.role !== 'admin') {
        const pendingPoCount = await Order.countDocuments({
          user: req.user._id,
          payment_method: 'po',
          payment_status: 'pending',
          order_status: { $ne: 'cancelled' }
        });
        if (pendingPoCount >= maxPendingPo) {
          return res.status(429).json({
            success: false,
            message: 'Pending Corporate Purchase Order limit reached. Please settle an existing proforma invoice or pay online.'
          });
        }
      }

      // Reserve inventory atomically BEFORE persisting order to eliminate oversell race conditions
      const reservation = await reserveSaleStockAtomic(normalizedItems);
      if (!reservation.ok) {
        return res.status(409).json({
          success: false,
          message: 'Requested stock is no longer available due to concurrent orders. Please review cart quantities.'
        });
      }

      let order;
      try {
        order = await Order.create({
          user: req.user._id,
          items: orderItems,
          subtotal,
          total_gst,
          delivery_charges,
          grand_total,
          shipping_address: cleanAddress,
          payment_method: 'po',
          payment_status: 'pending',
          stock_deducted: true,
          delivery_zone: matchedZoneId,
          order_status: 'placed'
        });
      } catch (createErr) {
        await restoreSaleStockAtomic(reservation.reserved);
        throw createErr;
      }

      await PaymentAuditLog.create({
        order: order._id,
        user: req.user._id,
        event_type: 'order_initiated',
        amount: grand_total,
        gateway: 'po_invoice',
        status: 'pending',
        tampering_detected: false,
        ip_address: clientIp,
        user_agent: userAgent,
        metadata: { payment_method: 'po', items_count: orderItems.length }
      });

      return res.status(201).json({
        success: true,
        order,
        is_po: true,
        message: 'Official Corporate Purchase Order registered successfully! Proforma invoice generated.'
      });
    }

    // Online payment via Razorpay
    let razorpay_order_id = '';
    try {
      if (razorpayInstance && razorpayInstance.orders) {
        const rzpOrder = await razorpayInstance.orders.create({
          amount: Math.round(grand_total * 100),
          currency: 'INR',
          receipt: `rcpt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
        });
        razorpay_order_id = rzpOrder.id;
      }
    } catch (rzpErr) {
      console.error('[Razorpay Order Error]', rzpErr?.message || rzpErr);
      if (isProductionLike()) {
        return res.status(502).json({
          success: false,
          message: 'Payment gateway unavailable. Please try again or use Corporate Purchase Order.'
        });
      }
    }

    if (!razorpay_order_id) {
      if (isProductionLike()) {
        return res.status(502).json({
          success: false,
          message: 'Payment gateway could not initialize order. Please try again.'
        });
      }
      razorpay_order_id = `order_dev_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    }

    const order = await Order.create({
      user: req.user._id,
      items: orderItems,
      subtotal,
      total_gst,
      delivery_charges,
      grand_total,
      shipping_address: cleanAddress,
      payment_method: 'razorpay',
      payment_status: 'pending',
      stock_deducted: false,
      delivery_zone: matchedZoneId,
      razorpay_order_id,
      order_status: 'placed'
    });

    await PaymentAuditLog.create({
      order: order._id,
      user: req.user._id,
      event_type: 'payment_initiated',
      amount: grand_total,
      gateway: 'razorpay',
      gateway_order_id: razorpay_order_id,
      status: 'pending',
      tampering_detected: false,
      ip_address: clientIp,
      user_agent: userAgent
    });

    res.status(201).json({
      success: true,
      order,
      razorpay_order_id,
      razorpay_key_id: process.env.RAZORPAY_KEY_ID,
      amount: grand_total
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get customer's orders
// @route   GET /api/orders/my-orders
// @access  Private
export const getMyOrders = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
    const [orders, total] = await Promise.all([
      Order.find({ user: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Order.countDocuments({ user: req.user._id })
    ]);
    res.status(200).json({
      success: true,
      count: orders.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get order details
// @route   GET /api/orders/:id
// @access  Private
export const getOrderById = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid order identifier' });
    }
    const order = await Order.findById(req.params.id).populate('user', 'name email phone company_name');
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const ownerId = order.user?._id ? order.user._id.toString() : String(order.user);
    if (req.user.role !== 'admin' && ownerId !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    res.status(200).json({ success: true, order });
  } catch (error) {
    next(error);
  }
};

// @desc    Get all orders (Admin)
// @route   GET /api/orders
// @access  Admin only
export const getAllOrdersAdmin = async (req, res, next) => {
  try {
    const { status, payment_status, search } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 20, maxLimit: 100 });
    const query = {};
    if (status && status !== 'all' && VALID_ORDER_STATUSES.has(String(status))) {
      query.order_status = status;
    }
    if (payment_status && payment_status !== 'all' && VALID_PAYMENT_STATUSES.has(String(payment_status))) {
      query.payment_status = payment_status;
    }

    if (typeof search === 'string' && search.trim()) {
      const safeSearch = escapeRegex(search.trim().slice(0, 80));
      const reg = new RegExp(safeSearch, 'i');
      query.$or = [
        { invoice_number: reg },
        { tracking_number: reg },
        { courier_name: reg },
        { 'shipping_address.company_name': reg },
        { 'shipping_address.contact_person': reg },
        { 'shipping_address.phone': reg },
        { 'shipping_address.city': reg }
      ];
    }

    const [orders, total] = await Promise.all([
      Order.find(query)
        .populate('user', 'name email phone company_name')
        .populate('items.product', 'title brand model images sale_price')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Order.countDocuments(query)
    ]);

    res.status(200).json({
      success: true,
      count: orders.length,
      total,
      page,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Admin only
export const updateOrderStatus = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid order identifier' });
    }

    const { order_status, payment_status, tracking_number, courier_name, admin_notes } = req.body || {};
    if (order_status && !VALID_ORDER_STATUSES.has(order_status)) {
      return res.status(400).json({ success: false, message: 'Invalid order_status value' });
    }
    if (payment_status && !VALID_PAYMENT_STATUSES.has(payment_status)) {
      return res.status(400).json({ success: false, message: 'Invalid payment_status value' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const previousStatus = order.order_status;

    if (order_status && order_status !== previousStatus) {
      if (order_status === 'cancelled') {
        if (order.stock_deducted) {
          await restoreSaleStockAtomic(order.items);
          order.stock_deducted = false;
        }
      } else if (previousStatus === 'cancelled' && ['placed', 'confirmed', 'shipped'].includes(order_status)) {
        if (!order.stock_deducted) {
          const reReserve = await reserveSaleStockAtomic(order.items);
          if (!reReserve.ok) {
            return res.status(409).json({
              success: false,
              message: 'Cannot reinstate cancelled order: insufficient available sale stock.'
            });
          }
          order.stock_deducted = true;
        }
      }
      order.order_status = order_status;
    }

    if (payment_status && payment_status !== order.payment_status) {
      await PaymentAuditLog.create({
        order: order._id,
        user: req.user._id,
        event_type: payment_status === 'refunded' ? 'refund_marked' : 'status_changed',
        amount: order.grand_total,
        status: 'success',
        ip_address: resolveClientIp(req),
        user_agent: sanitizeString(req.headers['user-agent'], 300),
        metadata: {
          previous_payment_status: order.payment_status,
          new_payment_status: payment_status,
          updated_by: req.user.email
        }
      });
      order.payment_status = payment_status;
    }

    if (tracking_number !== undefined) order.tracking_number = sanitizeString(tracking_number, 100);
    if (courier_name !== undefined) order.courier_name = sanitizeString(courier_name, 100);
    if (admin_notes !== undefined) order.admin_notes = sanitizeString(admin_notes, 1000);

    await order.save();
    await logAdminAction(req, {
      action: 'ORDER_STATUS_UPDATED',
      target_type: 'order',
      target_id: order._id,
      target_label: order.invoice_number || String(order._id),
      summary: `Order ${order.invoice_number || order._id}: status "${previousStatus}" -> "${order.order_status}" (payment: ${order.payment_status})`,
      changes: {
        previous_order_status: previousStatus,
        order_status: order.order_status,
        payment_status: order.payment_status
      }
    });
    res.status(200).json({ success: true, message: 'Order status updated successfully', order });
  } catch (error) {
    next(error);
  }
};
