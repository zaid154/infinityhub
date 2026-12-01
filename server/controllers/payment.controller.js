import crypto from 'crypto';
import Order from '../models/Order.js';
import PaymentAuditLog from '../models/PaymentAuditLog.js';
import razorpayInstance from '../config/razorpay.js';
import { escapeRegex, isValidObjectId, parsePagination, sanitizeString } from '../middleware/validate.js';
import { resolveClientIp } from '../middleware/securityMiddleware.js';
import { reserveSaleStockAtomic } from '../utils/inventory.js';
import { isProductionLike } from '../utils/origins.js';

// Constant-time string comparison helper to prevent timing attacks
const safeCompare = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Shared atomic payment finalization used by both client `/verify` and server webhook.
 * Guarantees at-most-once payment confirmation and stock deduction.
 */
const finalizeOnlinePaymentAtomic = async ({
  order,
  razorpayOrderId,
  razorpayPaymentId,
  gatewayEventType,
  userId,
  ipAddress,
  userAgent,
  extraMetadata = {}
}) => {
  const existingReplay = await Order.findOne({
    razorpay_payment_id: razorpayPaymentId,
    _id: { $ne: order._id }
  }).lean();

  if (existingReplay) {
    await PaymentAuditLog.create({
      order: order._id,
      user: userId || order.user,
      event_type: 'amount_tampering_detected',
      status: 'failed',
      gateway_order_id: razorpayOrderId,
      gateway_payment_id: razorpayPaymentId,
      tampering_detected: true,
      ip_address: ipAddress,
      user_agent: userAgent,
      metadata: {
        reason: 'Duplicate razorpay_payment_id replay attempt across distinct orders',
        colliding_order_id: existingReplay._id
      }
    });
    return { conflictReplay: true };
  }

  const updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, payment_status: { $ne: 'paid' } },
    {
      $set: {
        payment_status: 'paid',
        razorpay_payment_id: razorpayPaymentId,
        order_status: 'confirmed'
      }
    },
    { new: true }
  );

  if (!updatedOrder) {
    return { alreadyProcessed: true, order };
  }

  let stockReserved = Boolean(updatedOrder.stock_deducted);
  if (!stockReserved && Array.isArray(updatedOrder.items) && updatedOrder.items.length > 0) {
    const reservation = await reserveSaleStockAtomic(updatedOrder.items);
    if (reservation.ok) {
      await Order.updateOne({ _id: updatedOrder._id }, { $set: { stock_deducted: true } });
      updatedOrder.stock_deducted = true;
      stockReserved = true;
    } else {
      await PaymentAuditLog.create({
        order: updatedOrder._id,
        user: userId || updatedOrder.user,
        event_type: 'stock_adjusted',
        amount: updatedOrder.grand_total,
        gateway: 'razorpay',
        gateway_order_id: razorpayOrderId,
        gateway_payment_id: razorpayPaymentId,
        status: 'flagged',
        tampering_detected: false,
        ip_address: ipAddress,
        user_agent: userAgent,
        metadata: {
          warning: 'Payment settled cleanly, but insufficient stock remained for automatic allocation',
          failedProductId: reservation.failedProductId
        }
      });
    }
  }

  await PaymentAuditLog.create({
    order: updatedOrder._id,
    user: userId || updatedOrder.user,
    event_type: gatewayEventType,
    amount: updatedOrder.grand_total,
    gateway: 'razorpay',
    gateway_order_id: razorpayOrderId,
    gateway_payment_id: razorpayPaymentId,
    status: 'success',
    tampering_detected: false,
    ip_address: ipAddress,
    user_agent: userAgent,
    metadata: {
      invoice_number: updatedOrder.invoice_number,
      stock_reserved: stockReserved,
      ...extraMetadata
    }
  });

  return { alreadyProcessed: false, order: updatedOrder };
};

// @desc    Verify Razorpay payment signature & confirm order
// @route   POST /api/payments/verify
// @access  Private (Owner or Admin)
export const verifyPayment = async (req, res, next) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      order_id
    } = req.body || {};

    if (
      typeof razorpay_order_id !== 'string' ||
      typeof razorpay_payment_id !== 'string' ||
      typeof razorpay_signature !== 'string' ||
      typeof order_id !== 'string' ||
      !razorpay_order_id.trim() ||
      !razorpay_payment_id.trim() ||
      !razorpay_signature.trim() ||
      !order_id.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Missing mandatory payment verification parameters (order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature).'
      });
    }

    if (!isValidObjectId(order_id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order_id format.'
      });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return res.status(500).json({ success: false, message: 'Payment gateway configuration error.' });
    }

    const clientIp = resolveClientIp(req);
    const userAgent = sanitizeString(req.headers['user-agent'], 300);

    // 1. Verify HMAC SHA-256 signature using constant-time comparison
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(body)
      .digest('hex');

    if (!safeCompare(expectedSignature, razorpay_signature)) {
      await PaymentAuditLog.create({
        order: order_id,
        user: req.user?._id,
        event_type: 'signature_mismatch',
        status: 'failed',
        gateway_order_id: razorpay_order_id,
        gateway_payment_id: razorpay_payment_id,
        tampering_detected: true,
        ip_address: clientIp,
        user_agent: userAgent,
        metadata: { reason: 'Cryptographic HMAC signature mismatch' }
      });

      return res.status(400).json({
        success: false,
        message: 'Payment verification failed. Invalid cryptographic signature.'
      });
    }

    // 2. Fetch order and check existence
    const order = await Order.findById(order_id);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order record not found.' });
    }

    // 3. IDOR Protection: Verify caller is owner of the order or Admin
    if (req.user.role !== 'admin' && order.user.toString() !== req.user._id.toString()) {
      await PaymentAuditLog.create({
        order: order._id,
        user: req.user._id,
        event_type: 'unauthorized_access',
        status: 'failed',
        tampering_detected: true,
        ip_address: clientIp,
        user_agent: userAgent,
        metadata: { reason: 'IDOR order ownership boundary violation' }
      });

      return res.status(403).json({
        success: false,
        message: 'Access denied. You are not authorized to verify this order.'
      });
    }

    // 4. Order ID Substitution Protection
    if (!order.razorpay_order_id || order.razorpay_order_id !== razorpay_order_id) {
      await PaymentAuditLog.create({
        order: order._id,
        user: req.user._id,
        event_type: 'order_id_substitution',
        status: 'failed',
        tampering_detected: true,
        ip_address: clientIp,
        user_agent: userAgent,
        metadata: {
          expected_razorpay_order_id: order.razorpay_order_id,
          received_razorpay_order_id: razorpay_order_id
        }
      });

      return res.status(400).json({
        success: false,
        message: 'Security validation failed: Razorpay Order ID does not match order record.'
      });
    }

    // 5. Idempotency check
    if (order.payment_status === 'paid') {
      return res.status(200).json({
        success: true,
        message: 'Order is already marked as paid.',
        order
      });
    }

    // 6. Gateway Amount, Currency & Status Verification (Fail closed in production)
    try {
      if (razorpayInstance && razorpayInstance.payments) {
        const paymentDetails = await razorpayInstance.payments.fetch(razorpay_payment_id);
        const expectedPaise = Math.round(order.grand_total * 100);

        if (paymentDetails) {
          const invalidCurrency = paymentDetails.currency && String(paymentDetails.currency).toUpperCase() !== 'INR';
          const invalidAmount = paymentDetails.amount !== undefined && paymentDetails.amount !== expectedPaise;
          const invalidStatus = paymentDetails.status && !['captured', 'authorized'].includes(paymentDetails.status);

          if (invalidAmount || invalidCurrency || invalidStatus) {
            await PaymentAuditLog.create({
              order: order._id,
              user: req.user._id,
              event_type: 'amount_tampering_detected',
              status: 'failed',
              tampering_detected: true,
              ip_address: clientIp,
              user_agent: userAgent,
              metadata: {
                expectedPaise,
                actualPaidPaise: paymentDetails.amount,
                currency: paymentDetails.currency,
                gatewayStatus: paymentDetails.status
              }
            });

            return res.status(400).json({
              success: false,
              message: 'Payment amount, currency, or settlement status verification failed.'
            });
          }
        }
      } else if (isProductionLike()) {
        return res.status(502).json({
          success: false,
          message: 'Payment gateway verification client is not configured.'
        });
      }
    } catch (fetchErr) {
      console.warn('[Payment Gateway Fetch Notice]:', fetchErr?.message || fetchErr);
      if (isProductionLike()) {
        return res.status(502).json({
          success: false,
          message: 'Unable to confirm payment settlement with Razorpay right now. Please retry shortly.'
        });
      }
    }

    // 7. Atomic payment state update & stock decrement
    const outcome = await finalizeOnlinePaymentAtomic({
      order,
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      gatewayEventType: 'payment_verified',
      userId: req.user._id,
      ipAddress: clientIp,
      userAgent
    });

    if (outcome.conflictReplay) {
      return res.status(400).json({
        success: false,
        message: 'Payment ID replay detected. Transaction rejected.'
      });
    }

    if (outcome.alreadyProcessed) {
      return res.status(200).json({
        success: true,
        message: 'Payment was already processed concurrently.',
        order: outcome.order
      });
    }

    res.status(200).json({
      success: true,
      message: 'Payment verified and order confirmed successfully.',
      order: outcome.order
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Razorpay Server-to-Server Webhook Handler
// @route   POST /api/payments/webhook
// @access  Public (Cryptographically Authenticated via Razorpay Raw-Body Signature)
export const handleRazorpayWebhook = async (req, res) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers['x-razorpay-signature'];

    if (typeof signature !== 'string' || !signature || !webhookSecret) {
      return res.status(400).json({ success: false, message: 'Missing webhook signature or dedicated webhook secret.' });
    }

    const rawPayload = Buffer.isBuffer(req.rawBody)
      ? req.rawBody
      : typeof req.body === 'string'
        ? Buffer.from(req.body, 'utf8')
        : null;

    if (!rawPayload) {
      return res.status(400).json({ success: false, message: 'Raw webhook request body is required for signature verification.' });
    }

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawPayload)
      .digest('hex');

    if (!safeCompare(expectedSignature, signature)) {
      await PaymentAuditLog.create({
        event_type: 'signature_mismatch',
        status: 'failed',
        tampering_detected: true,
        ip_address: resolveClientIp(req),
        user_agent: sanitizeString(req.headers['user-agent'], 300),
        metadata: { reason: 'Webhook raw-body HMAC verification failed' }
      });
      return res.status(400).json({ success: false, message: 'Invalid webhook signature.' });
    }

    const event = typeof req.body === 'object' && req.body !== null ? req.body : JSON.parse(rawPayload.toString('utf8'));
    const eventName = event?.event;

    if (eventName === 'payment.captured' || eventName === 'order.paid') {
      const paymentEntity = event.payload?.payment?.entity;
      const razorpayOrderId = paymentEntity?.order_id || event.payload?.order?.entity?.id;
      const razorpayPaymentId = paymentEntity?.id;

      if (razorpayOrderId && razorpayPaymentId) {
        const order = await Order.findOne({ razorpay_order_id: razorpayOrderId });
        if (order && order.payment_status !== 'paid') {
          const expectedPaise = Math.round(order.grand_total * 100);
          const paidPaise = Number(paymentEntity?.amount);
          const currency = String(paymentEntity?.currency || 'INR').toUpperCase();

          if (!Number.isFinite(paidPaise) || paidPaise !== expectedPaise || currency !== 'INR') {
            await PaymentAuditLog.create({
              order: order._id,
              user: order.user,
              event_type: 'amount_tampering_detected',
              status: 'failed',
              gateway: 'razorpay',
              gateway_order_id: razorpayOrderId,
              gateway_payment_id: razorpayPaymentId,
              tampering_detected: true,
              ip_address: resolveClientIp(req),
              metadata: {
                event: eventName,
                expectedPaise,
                actualPaidPaise: paymentEntity?.amount,
                currency
              }
            });
            return res.status(400).json({ success: false, message: 'Webhook payment amount or currency mismatch.' });
          }

          await finalizeOnlinePaymentAtomic({
            order,
            razorpayOrderId,
            razorpayPaymentId,
            gatewayEventType: 'webhook_processed',
            userId: order.user,
            ipAddress: resolveClientIp(req),
            userAgent: 'Razorpay-Webhook',
            extraMetadata: { event: eventName }
          });
        }
      }
    }

    res.status(200).json({ status: 'ok' });
  } catch (error) {
    console.error('[Razorpay Webhook Error]', error?.message || error);
    res.status(500).json({ success: false, message: 'Internal webhook error.' });
  }
};

// @desc    Get Financial & Payment Audit Logs (Admin Only)
// @route   GET /api/payments/audit-logs
// @access  Admin only
export const getPaymentAuditLogs = async (req, res, next) => {
  try {
    const { tampering_only, event_type, status, search, from, to } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 100 });
    const query = {};
    if (tampering_only === 'true') {
      query.tampering_detected = true;
    }
    if (typeof event_type === 'string' && event_type.trim() && event_type !== 'all') {
      query.event_type = event_type.trim();
    }
    if (typeof status === 'string' && status.trim() && status !== 'all') {
      query.status = status.trim();
    }
    if (from || to) {
      const createdAt = {};
      if (typeof from === 'string' && from.trim()) {
        const s = new Date(from);
        if (!Number.isNaN(s.getTime())) createdAt.$gte = s;
      }
      if (typeof to === 'string' && to.trim()) {
        const e = new Date(to);
        if (!Number.isNaN(e.getTime())) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(to.trim())) e.setUTCHours(23, 59, 59, 999);
          createdAt.$lte = e;
        }
      }
      if (Object.keys(createdAt).length > 0) query.createdAt = createdAt;
    }
    if (typeof search === 'string' && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim().slice(0, 100)), 'i');
      query.$or = [
        { gateway_order_id: rx },
        { gateway_payment_id: rx },
        { ip_address: rx },
        { event_type: rx }
      ];
    }

    const [logs, total] = await Promise.all([
      PaymentAuditLog.find(query)
        .populate('user', 'name email company_name')
        .populate('order', 'invoice_number grand_total order_status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
      PaymentAuditLog.countDocuments(query)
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
