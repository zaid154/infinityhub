import Product from '../models/Product.js';
import Order from '../models/Order.js';
import Inquiry from '../models/Inquiry.js';
import Rental from '../models/Rental.js';
import User from '../models/User.js';
import BuybackRequest from '../models/BuybackRequest.js';
import CustomerDemand from '../models/CustomerDemand.js';
import { isValidObjectId, parsePagination, sanitizeString } from '../middleware/validate.js';
import { logAdminAction } from '../utils/auditLogger.js';

export const getDashboardAnalytics = async (req, res, next) => {
  try {
    const [
      totalProducts,
      totalOrders,
      ordersAgg,
      newInquiries,
      activeRentals,
      totalCustomers,
      pendingBuybacks,
      inventoryAgg,
      recentInquiries,
      recentOrders,
      topDemands
    ] = await Promise.all([
      Product.countDocuments({ is_active: true }),
      Order.countDocuments(),
      Order.aggregate([
        { $match: { payment_status: 'paid' } },
        { $group: { _id: null, totalRevenue: { $sum: '$grand_total' } } }
      ]),
      Inquiry.countDocuments({ status: 'new' }),
      Rental.countDocuments({ status: 'active' }),
      User.countDocuments({ role: 'customer' }),
      BuybackRequest.countDocuments({ status: 'new' }),
      Product.aggregate([
        { $match: { is_active: true } },
        {
          $group: {
            _id: null,
            totalSaleStock: { $sum: '$sale_stock' },
            totalRentalStock: { $sum: '$rental_stock' },
            totalStock: { $sum: '$stock_quantity' }
          }
        }
      ]),
      Inquiry.find().sort({ createdAt: -1 }).limit(5),
      Order.find().populate('user', 'name email phone company_name').sort({ createdAt: -1 }).limit(5),
      CustomerDemand.find({ is_unstocked: true, procurement_status: { $ne: 'dismissed' } })
        .sort({ frequency: -1, last_queried_at: -1 })
        .limit(5)
    ]);

    const totalRevenue = ordersAgg.length > 0 ? ordersAgg[0].totalRevenue : 0;
    const stockStats = inventoryAgg.length > 0 ? inventoryAgg[0] : { totalSaleStock: 0, totalRentalStock: 0, totalStock: 0 };

    res.status(200).json({
      success: true,
      stats: {
        totalProducts,
        totalOrders,
        totalRevenue,
        newInquiries,
        activeRentals,
        totalCustomers,
        pendingBuybacks,
        totalSaleStock: stockStats.totalSaleStock || 0,
        totalRentalStock: stockStats.totalRentalStock || 0,
        totalOperationalUnits: (stockStats.totalSaleStock || 0) + (stockStats.totalRentalStock || 0)
      },
      recentInquiries,
      recentOrders,
      topDemands
    });
  } catch (error) {
    next(error);
  }
};

export const getCustomers = async (req, res, next) => {
  try {
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 50, maxLimit: 200 });

    const [total, customers] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      User.find({ role: 'customer' })
        .select('-password -verification_token -reset_token -reset_token_expiry')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
    ]);

    const customerIds = customers.map((c) => c._id);
    const [orderCounts, rentalCounts] = customerIds.length
      ? await Promise.all([
          Order.aggregate([
            { $match: { user: { $in: customerIds } } },
            { $group: { _id: '$user', count: { $sum: 1 } } }
          ]),
          Rental.aggregate([
            { $match: { user: { $in: customerIds } } },
            { $group: { _id: '$user', count: { $sum: 1 } } }
          ])
        ])
      : [[], []];

    const orderCountMap = new Map(orderCounts.map((o) => [String(o._id), o.count]));
    const rentalCountMap = new Map(rentalCounts.map((r) => [String(r._id), r.count]));

    const enrichedCustomers = customers.map((c) => ({
      ...c,
      orders_count: orderCountMap.get(String(c._id)) || 0,
      rentals_count: rentalCountMap.get(String(c._id)) || 0
    }));

    res.status(200).json({
      success: true,
      count: enrichedCustomers.length,
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      customers: enrichedCustomers
    });
  } catch (error) {
    next(error);
  }
};

export const toggleBlockCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid customer identifier' });
    }

    const { is_blocked, block_reason } = req.body;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Customer record not found' });
    }

    if (user.role === 'admin') {
      return res.status(400).json({ success: false, message: 'Administrator accounts cannot be blocked.' });
    }

    user.is_blocked = typeof is_blocked === 'boolean' ? is_blocked : !user.is_blocked;
    if (block_reason !== undefined) {
      user.block_reason = user.is_blocked
        ? sanitizeString(block_reason, 300) || 'Administrative policy violation'
        : '';
    } else if (!user.is_blocked) {
      user.block_reason = '';
    }

    if (user.is_blocked) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    await user.save();

    await logAdminAction(req, {
      action: user.is_blocked ? 'CUSTOMER_BLOCKED' : 'CUSTOMER_UNBLOCKED',
      target_type: 'customer',
      target_id: user._id,
      target_label: user.email,
      summary: user.is_blocked
        ? `Suspended account ${user.email} (${user.block_reason || 'No reason provided'})`
        : `Reactivated suspended account ${user.email}`,
      changes: { is_blocked: user.is_blocked, block_reason: user.block_reason || '' }
    });

    res.status(200).json({
      success: true,
      message: user.is_blocked
        ? `Corporate account ${user.company_name || user.name} has been suspended.`
        : `Corporate account ${user.company_name || user.name} has been reactivated.`,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        is_blocked: user.is_blocked,
        block_reason: user.block_reason
      }
    });
  } catch (error) {
    next(error);
  }
};
