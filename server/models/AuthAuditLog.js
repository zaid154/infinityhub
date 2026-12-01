import mongoose from 'mongoose';

const authAuditLogSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  email: {
    type: String,
    lowercase: true,
    trim: true,
    default: '',
    index: true
  },
  role: {
    type: String,
    enum: ['customer', 'admin', 'unknown'],
    default: 'unknown'
  },
  event_type: {
    type: String,
    required: true,
    enum: [
      'LOGIN_SUCCESS',
      'LOGIN_FAILED',
      'LOGIN_BLOCKED',
      'LOGIN_UNVERIFIED',
      'LOGOUT',
      'REGISTER_OTP_SENT',
      'REGISTER_VERIFIED',
      'EMAIL_VERIFIED',
      'PASSWORD_RESET_REQUESTED',
      'PASSWORD_RESET_COMPLETED',
      'PASSWORD_RESET_FAILED',
      'OTP_FAILED'
    ]
  },
  status: {
    type: String,
    enum: ['success', 'failed', 'warning'],
    default: 'success'
  },
  method: {
    type: String,
    enum: ['password', 'otp', 'magic_link', 'token', 'session'],
    default: 'password'
  },
  reason: {
    type: String,
    default: ''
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

authAuditLogSchema.index({ createdAt: -1 });
authAuditLogSchema.index({ event_type: 1, createdAt: -1 });
authAuditLogSchema.index({ email: 1, createdAt: -1 });

const AuthAuditLog = mongoose.model('AuthAuditLog', authAuditLogSchema);
export default AuthAuditLog;
