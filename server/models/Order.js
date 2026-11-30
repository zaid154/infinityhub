import mongoose from 'mongoose';
import crypto from 'crypto';

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  title: String,
  price: Number,
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  gst_rate: {
    type: Number,
    default: 18
  },
  gst_amount: {
    type: Number,
    default: 0
  },
  total: Number
});

const orderSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    items: [orderItemSchema],
    subtotal: {
      type: Number,
      required: true,
      default: 0
    },
    total_gst: {
      type: Number,
      required: true,
      default: 0
    },
    delivery_charges: {
      type: Number,
      default: 0
    },
    grand_total: {
      type: Number,
      required: true,
      default: 0
    },
    shipping_address: {
      company_name: String,
      contact_person: String,
      phone: String,
      street: String,
      city: String,
      state: String,
      pincode: String,
      gst_number: String
    },
    payment_method: {
      type: String,
      default: 'razorpay'
    },
    payment_status: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending'
    },
    stock_deducted: {
      type: Boolean,
      default: false,
      index: true
    },
    delivery_zone: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DeliveryZone'
    },
    razorpay_order_id: {
      type: String,
      default: '',
      index: true
    },
    razorpay_payment_id: {
      type: String,
      default: ''
    },
    order_status: {
      type: String,
      enum: ['placed', 'confirmed', 'shipped', 'delivered', 'cancelled'],
      default: 'placed'
    },
    invoice_number: {
      type: String,
      unique: true
    },
    tracking_number: {
      type: String,
      default: ''
    },
    courier_name: {
      type: String,
      default: ''
    },
    admin_notes: {
      type: String,
      default: ''
    }
  },
  { timestamps: true }
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ order_status: 1, createdAt: -1 });
orderSchema.index({ payment_status: 1, createdAt: -1 });
orderSchema.index(
  { razorpay_payment_id: 1 },
  {
    unique: true,
    partialFilterExpression: { razorpay_payment_id: { $type: 'string', $gt: '' } }
  }
);

// Auto-generate high-entropy invoice number before save if not present
orderSchema.pre('save', async function (next) {
  if (!this.invoice_number) {
    const year = new Date().getFullYear();
    const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    this.invoice_number = `INV-${year}-${suffix}`;
  }
  next();
});

const Order = mongoose.model('Order', orderSchema);
export default Order;
