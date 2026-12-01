import mongoose from 'mongoose';

const adminAuditLogSchema = new mongoose.Schema({
  admin_user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  admin_email: {
    type: String,
    lowercase: true,
    trim: true,
    default: '',
    index: true
  },
  action: {
    type: String,
    required: true,
    enum: [
      'CUSTOMER_BLOCKED',
      'CUSTOMER_UNBLOCKED',
      'PRODUCT_CREATED',
      'PRODUCT_UPDATED',
      'PRODUCT_DELETED',
      'CATEGORY_CREATED',
      'CATEGORY_UPDATED',
      'CATEGORY_DELETED',
      'ORDER_STATUS_UPDATED',
      'RENTAL_STATUS_UPDATED',
      'SETTINGS_UPDATED'
    ]
  },
  target_type: {
    type: String,
    enum: ['customer', 'product', 'category', 'order', 'rental', 'settings'],
    required: true
  },
  target_id: {
    type: String,
    default: ''
  },
  target_label: {
    type: String,
    default: ''
  },
  summary: {
    type: String,
    default: ''
  },
  changes: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },
  ip_address: {
    type: String,
    default: ''
  },
  user_agent: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now,
    expires: 7776000 // Retain for 90 days cleanly
  }
});

adminAuditLogSchema.index({ createdAt: -1 });
adminAuditLogSchema.index({ action: 1, createdAt: -1 });
adminAuditLogSchema.index({ admin_email: 1, createdAt: -1 });

const AdminAuditLog = mongoose.model('AdminAuditLog', adminAuditLogSchema);
export default AdminAuditLog;
