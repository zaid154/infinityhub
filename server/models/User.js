import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide your full name'],
      trim: true
    },
    email: {
      type: String,
      required: [true, 'Please provide an email address'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address']
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: [6, 'Password must be at least 6 characters long'],
      select: false
    },
    phone: {
      type: String,
      trim: true,
      default: ''
    },
    company_name: {
      type: String,
      trim: true,
      default: ''
    },
    designation: {
      type: String,
      trim: true,
      default: 'Other / Professional'
    },
    primary_interest: {
      type: String,
      enum: ['rent', 'buy', 'both', 'buyback'],
      default: 'both'
    },
    company_size: {
      type: String,
      enum: ['1-10', '11-50', '51-200', '200+', 'Undisclosed'],
      default: 'Undisclosed'
    },
    city: {
      type: String,
      trim: true,
      default: ''
    },
    role: {
      type: String,
      enum: ['admin', 'customer'],
      default: 'customer'
    },
    email_verified: {
      type: Boolean,
      default: false
    },
    is_blocked: {
      type: Boolean,
      default: false
    },
    block_reason: {
      type: String,
      default: ''
    },
    verification_token: {
      type: String,
      default: null
    },
    reset_token: {
      type: String,
      default: null
    },
    reset_token_expiry: {
      type: Date,
      default: null
    },
    address: {
      street: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' }
    },
    tokenVersion: {
      type: Number,
      default: 0
    },
    passwordChangedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

userSchema.index({ role: 1, createdAt: -1 });
userSchema.index({ is_blocked: 1, role: 1 });

// Hash password before save (skip when caller intentionally transfers a verified pre-hashed secret)
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  if (!this.isNew) {
    this.tokenVersion = (this.tokenVersion || 0) + 1;
    this.passwordChangedAt = new Date();
  }
  if (this.$locals && this.$locals.passwordPreHashed) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare password
userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

userSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.password;
    delete ret.verification_token;
    delete ret.reset_token;
    return ret;
  }
});

const User = mongoose.model('User', userSchema);
export default User;
