import mongoose from 'mongoose';

const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Product title is required'],
      trim: true
    },
    slug: {
      type: String,
      unique: true,
      lowercase: true,
      trim: true
    },
    description: {
      type: String,
      default: ''
    },
    brand: {
      type: String,
      required: [true, 'Brand is required'],
      trim: true
    },
    model: {
      type: String,
      trim: true,
      default: ''
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: ['laptop', 'desktop', 'monitor', 'ram', 'gpu', 'cpu', 'other'],
      default: 'laptop'
    },
    condition: {
      type: String,
      enum: ['brand_new', 'open_box', 'grade_a_plus', 'grade_a', 'grade_b', 'for_parts'],
      default: 'grade_a_plus'
    },
    available_for: {
      type: String,
      enum: ['sale', 'rent', 'both'],
      default: 'both'
    },
    sale_price: {
      type: Number,
      default: 0
    },
    rental_price_monthly: {
      type: Number,
      default: 0
    },
    stock_quantity: {
      type: Number,
      default: 1
    },
    sale_stock: {
      type: Number,
      default: 1
    },
    rental_stock: {
      type: Number,
      default: 0
    },
    images: [
      {
        url: { type: String, required: true },
        public_id: { type: String, default: '' },
        resource_type: { type: String, default: 'image' },
        format: { type: String, default: '' },
        width: { type: Number, default: 0 },
        height: { type: Number, default: 0 },
        duration_sec: { type: Number, default: 0 },
        codec: { type: String, default: '' },
        has_audio: { type: Boolean, default: false },
        original_bytes: { type: Number, default: 0 },
        optimized_bytes: { type: Number, default: 0 },
        compression_ratio_pct: { type: Number, default: 0 }
      }
    ],
    media_layout: {
      type: String,
      default: 'standard'
    },
    specs: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    gst_rate: {
      type: Number,
      default: 18,
      enum: [0, 5, 12, 18, 28]
    },
    is_featured: {
      type: Boolean,
      default: false
    },
    is_hot_deal: {
      type: Boolean,
      default: false
    },
    is_active: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

// Indexes for text search and filtered catalog pagination
productSchema.index({ title: 'text', brand: 'text', model: 'text', description: 'text' });
productSchema.index({ is_active: 1, category: 1, available_for: 1, createdAt: -1 });
productSchema.index({ is_active: 1, is_featured: 1, createdAt: -1 });
productSchema.index({ is_active: 1, is_hot_deal: 1, createdAt: -1 });
productSchema.index({ brand: 1, is_active: 1 });

const Product = mongoose.model('Product', productSchema);
export default Product;
