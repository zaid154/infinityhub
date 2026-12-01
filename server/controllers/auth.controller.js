import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import OtpToken from '../models/OtpToken.js';
import { generateToken } from '../utils/generateToken.js';
import { setAuthCookie, clearAuthCookie } from '../middleware/auth.js';
import { getTrustedFrontendUrl } from '../utils/origins.js';
import {
  sendWelcomeEmail,
  sendOtpEmail
} from '../utils/sendEmail.js';
import {
  hashWithPepper,
  safeDigestEquals,
  generateOtp,
  generateSecureToken
} from '../middleware/securityMiddleware.js';
import { sanitizeString } from '../middleware/validate.js';
import { logAuthEvent } from '../utils/auditLogger.js';

// Helper: Resolve trusted frontend origin exclusively from configured allowlist
export function getFrontendUrl(req) {
  return getTrustedFrontendUrl(req);
}

const createOrActivateVerifiedUser = async (record, normalizedEmail) => {
  if (record.tempData?.existingUserId) {
    const existingUser = await User.findById(record.tempData.existingUserId);
    if (existingUser) {
      existingUser.email_verified = true;
      existingUser.verification_token = null;
      await existingUser.save();
      return existingUser;
    }
  }

  let user = await User.findOne({ email: normalizedEmail });
  if (user) {
    user.email_verified = true;
    user.verification_token = null;
    await user.save();
    return user;
  }

  const preHashedPassword = record.tempData?.passwordHash;
  if (!preHashedPassword || typeof preHashedPassword !== 'string') {
    throw new Error('Registration session data expired or incomplete. Please register again.');
  }

  user = new User({
    name: sanitizeString(record.tempData?.name, 100) || 'Valued Client',
    email: normalizedEmail,
    password: preHashedPassword,
    phone: sanitizeString(record.tempData?.phone, 25),
    company_name: sanitizeString(record.tempData?.company_name, 120),
    designation: sanitizeString(record.tempData?.designation, 100) || 'Other / Professional',
    primary_interest: ['rent', 'buy', 'both', 'buyback'].includes(record.tempData?.primary_interest)
      ? record.tempData.primary_interest
      : 'both',
    company_size: ['1-10', '11-50', '51-200', '200+', 'Undisclosed'].includes(record.tempData?.company_size)
      ? record.tempData.company_size
      : 'Undisclosed',
    city: sanitizeString(record.tempData?.city, 80),
    role: 'customer',
    email_verified: true,
    verification_token: null
  });
  user.$locals = { passwordPreHashed: true };
  await user.save();
  return user;
};

// ─────────────────────────────────────────────────────────────
// Step 1: Send Registration 6-Digit OTP & 1-Click Magic Link
// ─────────────────────────────────────────────────────────────
export const sendRegisterOtp = async (req, res, next) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      company_name,
      designation,
      primary_interest,
      company_size,
      city,
      honeypot
    } = req.body || {};

    // Anti-bot honeypot trap
    if (honeypot) {
      return res.status(200).json({
        success: true,
        message: 'Verification code sent to your corporate email address.'
      });
    }

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'Please provide your full name, work email, and password.'
      });
    }

    const cleanName = sanitizeString(name, 100);
    const normalizedEmail = email.toLowerCase().trim();
    if (!cleanName || !normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid name and corporate email address.'
      });
    }

    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'Password must be between 6 and 128 characters long.'
      });
    }

    // Check if account already exists
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'An enterprise account with this email address already exists. Please sign in.'
      });
    }

    // Enforce 60-second cooldown between requests
    const existingOtp = await OtpToken.findOne({ email: normalizedEmail, type: 'register' });
    if (existingOtp && existingOtp.lastSentAt) {
      const elapsedMs = Date.now() - new Date(existingOtp.lastSentAt).getTime();
      if (elapsedMs < 60000) {
        const remainingSec = Math.ceil((60000 - elapsedMs) / 1000);
        return res.status(429).json({
          success: false,
          error: `Please wait ${remainingSec} seconds before requesting another verification code.`
        });
      }
    }

    // Normalize company size
    let normalizedSize = 'Undisclosed';
    const rawSize = typeof company_size === 'string' ? company_size.trim().toLowerCase() : '';
    if (rawSize.includes('200+') || rawSize.includes('enterprise')) {
      normalizedSize = '200+';
    } else if (rawSize.includes('51') || rawSize.includes('200')) {
      normalizedSize = '51-200';
    } else if (rawSize.includes('11') || rawSize.includes('50')) {
      normalizedSize = '11-50';
    } else if (rawSize.includes('1') || rawSize.includes('10')) {
      normalizedSize = '1-10';
    } else if (['1-10', '11-50', '51-200', '200+'].includes(company_size)) {
      normalizedSize = company_size;
    }

    // Hash password before saving temporary OTP registration payload (never persist plaintext passwords)
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Generate credentials & tokens
    const otp = generateOtp();
    const magicToken = generateSecureToken(32);
    const otpHash = hashWithPepper(otp);
    const magicTokenHash = hashWithPepper(magicToken);

    // Save temporary registration data to OtpToken
    await OtpToken.findOneAndUpdate(
      { email: normalizedEmail, type: 'register' },
      {
        email: normalizedEmail,
        otpHash,
        magicTokenHash,
        type: 'register',
        tempData: {
          name: cleanName,
          passwordHash,
          phone: sanitizeString(phone, 25),
          company_name: sanitizeString(company_name, 120),
          designation: sanitizeString(designation, 100) || 'IT Head / Sysadmin',
          primary_interest: ['rent', 'buy', 'both', 'buyback'].includes(primary_interest) ? primary_interest : 'both',
          company_size: normalizedSize,
          city: sanitizeString(city, 80)
        },
        attempts: 0,
        lastSentAt: new Date(),
        createdAt: new Date()
      },
      { upsert: true, new: true }
    );

    // Build 1-Click Magic Link using allowlisted frontend origin only
    const frontendUrl = getFrontendUrl(req);
    const magicLink = `${frontendUrl}/verify-email?verify_email=${encodeURIComponent(normalizedEmail)}&verify_token=${magicToken}`;

    // Dispatch via Dual-Channel Engine (Brevo HTTPS first on cloud, SMTP on local)
    try {
      await sendOtpEmail(normalizedEmail, otp, 'register', magicLink, cleanName);
    } catch (mailErr) {
      console.error('[OTP Register Error] Mail dispatch failed:', mailErr.message);
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'customer',
        event_type: 'REGISTER_OTP_SENT',
        status: 'failed',
        method: 'otp',
        reason: mailErr.message
      });
      return res.status(500).json({
        success: false,
        message: 'Failed to send verification email. Please check your email or try again.'
      });
    }

    await logAuthEvent(req, {
      email: normalizedEmail,
      role: 'customer',
      event_type: 'REGISTER_OTP_SENT',
      status: 'success',
      method: 'otp'
    });

    return res.status(200).json({
      success: true,
      message: `Verification code sent to ${normalizedEmail}. Valid for 10 minutes.`,
      email: normalizedEmail
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// Step 2: Verify Registration OTP & Complete Account Setup
// ─────────────────────────────────────────────────────────────
export const verifyRegisterOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body || {};
    if (typeof email !== 'string' || (typeof otp !== 'string' && typeof otp !== 'number')) {
      return res.status(400).json({
        success: false,
        message: 'Email and verification code are required.'
      });
    }

    const otpStr = String(otp).trim();
    const normalizedEmail = email.toLowerCase().trim();
    if (!normalizedEmail || !/^\d{6}$/.test(otpStr)) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid email and verification code.'
      });
    }

    const record = await OtpToken.findOne({ email: normalizedEmail, type: 'register' });

    if (!record) {
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'customer',
        event_type: 'OTP_FAILED',
        status: 'failed',
        method: 'otp',
        reason: 'Registration OTP expired or not found'
      });
      return res.status(400).json({
        success: false,
        message: 'Verification code has expired or is invalid. Please request a new code.'
      });
    }

    // Check brute-force attempts
    if (record.attempts >= 5) {
      await OtpToken.deleteOne({ _id: record._id });
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'customer',
        event_type: 'OTP_FAILED',
        status: 'failed',
        method: 'otp',
        reason: 'Exceeded max registration OTP attempts'
      });
      return res.status(400).json({
        success: false,
        message: 'Too many incorrect attempts. For security, this code has been invalidated. Please register again.'
      });
    }

    // Verify peppered HMAC-SHA256 hash using constant-time equality
    const inputHash = hashWithPepper(otpStr);
    if (!safeDigestEquals(inputHash, record.otpHash)) {
      record.attempts = (record.attempts || 0) + 1;
      await record.save();
      const remaining = Math.max(0, 5 - record.attempts);
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'customer',
        event_type: 'OTP_FAILED',
        status: 'failed',
        method: 'otp',
        reason: `Wrong registration OTP (${remaining} left)`
      });
      return res.status(400).json({
        success: false,
        message: `Invalid verification code. ${remaining} attempt(s) remaining.`
      });
    }

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing && existing.email_verified && !record.tempData?.existingUserId) {
      await OtpToken.deleteOne({ _id: record._id });
      return res.status(400).json({
        success: false,
        message: 'This email is already registered and verified. Please sign in.'
      });
    }

    const user = await createOrActivateVerifiedUser(record, normalizedEmail);

    // Clean up temporary OTP record
    await OtpToken.deleteOne({ _id: record._id });

    // Send Welcome Email asynchronously
    sendWelcomeEmail(user.email, user.name, getFrontendUrl(req))
      .catch((e) => console.warn('[Welcome Email Notice]', e.message));

    // Generate JWT Auth Token with version and attach HttpOnly cookie
    const token = generateToken(user._id, user.role, user.tokenVersion || 0);
    setAuthCookie(res, token, req);

    await logAuthEvent(req, {
      user: user._id,
      email: user.email,
      role: user.role,
      event_type: 'REGISTER_VERIFIED',
      status: 'success',
      method: 'otp'
    });

    return res.status(201).json({
      success: true,
      message: 'Corporate account verified and activated successfully!',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        company_name: user.company_name,
        designation: user.designation,
        primary_interest: user.primary_interest,
        company_size: user.company_size,
        city: user.city,
        role: user.role,
        email_verified: user.email_verified
      }
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// Step 3: 1-Click Magic Link Verification Handler
// ─────────────────────────────────────────────────────────────
export const magicVerify = async (req, res, next) => {
  try {
    const { email, token } = req.body || {};
    if (typeof email !== 'string' || typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Work email and magic verification token are required.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const record = await OtpToken.findOne({ email: normalizedEmail });

    if (!record || !record.magicTokenHash) {
      return res.status(400).json({
        success: false,
        message: 'Verification link is invalid or has expired. Please request a new code.'
      });
    }

    if (record.attempts >= 5) {
      await OtpToken.deleteOne({ _id: record._id });
      return res.status(400).json({
        success: false,
        message: 'Too many invalid verification attempts. Please request a new code.'
      });
    }

    const inputHash = hashWithPepper(token.trim());
    if (!safeDigestEquals(inputHash, record.magicTokenHash)) {
      record.attempts = (record.attempts || 0) + 1;
      await record.save();
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'unknown',
        event_type: 'OTP_FAILED',
        status: 'failed',
        method: 'magic_link',
        reason: 'Invalid magic verification token'
      });
      return res.status(400).json({
        success: false,
        message: 'Invalid verification token.'
      });
    }

    if (record.type === 'register') {
      const user = await createOrActivateVerifiedUser(record, normalizedEmail);

      await OtpToken.deleteOne({ _id: record._id });

      sendWelcomeEmail(user.email, user.name, getFrontendUrl(req))
        .catch((e) => console.warn('[Welcome Email Notice]', e.message));

      const jwtToken = generateToken(user._id, user.role, user.tokenVersion || 0);
      setAuthCookie(res, jwtToken, req);

      await logAuthEvent(req, {
        user: user._id,
        email: user.email,
        role: user.role,
        event_type: 'REGISTER_VERIFIED',
        status: 'success',
        method: 'magic_link'
      });

      return res.status(200).json({
        success: true,
        type: 'register',
        message: 'Account verified successfully!',
        token: jwtToken,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          company_name: user.company_name,
          designation: user.designation,
          role: user.role,
          email_verified: user.email_verified
        }
      });
    } else if (record.type === 'reset') {
      return res.status(200).json({
        success: true,
        type: 'reset',
        canReset: true,
        email: normalizedEmail,
        magicToken: token.trim(),
        message: 'Reset link verified. You may now enter your new password.'
      });
    }

    return res.status(400).json({ success: false, message: 'Unknown verification action.' });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// Step 4: Send Password Reset 6-Digit OTP & Magic Link
// ─────────────────────────────────────────────────────────────
export const sendResetOtp = async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your work email address.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Security: Do not reveal if email is not registered
    if (!user) {
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'unknown',
        event_type: 'PASSWORD_RESET_REQUESTED',
        status: 'warning',
        method: 'otp',
        reason: 'Email not registered'
      });
      return res.status(200).json({
        success: true,
        message: `If ${normalizedEmail} is registered, a password reset code has been dispatched.`
      });
    }

    // Enforce 60-second cooldown
    const existingOtp = await OtpToken.findOne({ email: normalizedEmail, type: 'reset' });
    if (existingOtp && existingOtp.lastSentAt) {
      const elapsedMs = Date.now() - new Date(existingOtp.lastSentAt).getTime();
      if (elapsedMs < 60000) {
        const remainingSec = Math.ceil((60000 - elapsedMs) / 1000);
        return res.status(429).json({
          success: false,
          error: `Please wait ${remainingSec} seconds before requesting another reset code.`
        });
      }
    }

    // Generate tokens & pepper hashes
    const otp = generateOtp();
    const magicToken = generateSecureToken(32);
    const otpHash = hashWithPepper(otp);
    const magicTokenHash = hashWithPepper(magicToken);

    await OtpToken.findOneAndUpdate(
      { email: normalizedEmail, type: 'reset' },
      {
        email: normalizedEmail,
        otpHash,
        magicTokenHash,
        type: 'reset',
        attempts: 0,
        lastSentAt: new Date(),
        createdAt: new Date()
      },
      { upsert: true, new: true }
    );

    const frontendUrl = getFrontendUrl(req);
    const magicLink = `${frontendUrl}/reset-password?reset_email=${encodeURIComponent(normalizedEmail)}&reset_token=${magicToken}`;

    try {
      await sendOtpEmail(normalizedEmail, otp, 'reset', magicLink, user.name);
    } catch (mailErr) {
      console.error('[Send Reset OTP Error]', mailErr.message);
      await logAuthEvent(req, {
        user: user._id,
        email: normalizedEmail,
        role: user.role,
        event_type: 'PASSWORD_RESET_REQUESTED',
        status: 'failed',
        method: 'otp',
        reason: mailErr.message
      });
      return res.status(500).json({
        success: false,
        message: 'Failed to send password reset code. Please try again in a moment.'
      });
    }

    await logAuthEvent(req, {
      user: user._id,
      email: normalizedEmail,
      role: user.role,
      event_type: 'PASSWORD_RESET_REQUESTED',
      status: 'success',
      method: 'otp'
    });

    return res.status(200).json({
      success: true,
      message: `If ${normalizedEmail} is registered, a password reset code has been dispatched.`
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// Step 5: Verify Reset OTP & Update Password
// ─────────────────────────────────────────────────────────────
export const verifyResetOtp = async (req, res, next) => {
  try {
    const { email, otp, magicToken, newPassword } = req.body || {};
    if (
      typeof email !== 'string' ||
      typeof newPassword !== 'string' ||
      (!magicToken && otp === undefined)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Work email, verification code (or magic token), and new password are required.'
      });
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'New password must be between 6 and 128 characters long.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const record = await OtpToken.findOne({ email: normalizedEmail, type: 'reset' });

    if (!record) {
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'unknown',
        event_type: 'PASSWORD_RESET_FAILED',
        status: 'failed',
        method: magicToken ? 'magic_link' : 'otp',
        reason: 'No active reset token or expired'
      });
      return res.status(400).json({
        success: false,
        message: 'No active reset request found or code has expired. Please request a new code.'
      });
    }

    if (record.attempts >= 5) {
      await OtpToken.deleteOne({ _id: record._id });
      await logAuthEvent(req, {
        email: normalizedEmail,
        role: 'unknown',
        event_type: 'PASSWORD_RESET_FAILED',
        status: 'failed',
        method: magicToken ? 'magic_link' : 'otp',
        reason: 'Exceeded max reset attempts'
      });
      return res.status(400).json({
        success: false,
        message: 'Too many incorrect attempts. Please request a new reset code.'
      });
    }

    // Verify via Magic Token
    if (magicToken !== undefined && magicToken !== null && magicToken !== '') {
      if (typeof magicToken !== 'string') {
        return res.status(400).json({ success: false, message: 'Invalid magic reset token format.' });
      }
      const tokenHash = hashWithPepper(magicToken.trim());
      if (!safeDigestEquals(tokenHash, record.magicTokenHash)) {
        record.attempts = (record.attempts || 0) + 1;
        await record.save();
        await logAuthEvent(req, {
          email: normalizedEmail,
          role: 'unknown',
          event_type: 'PASSWORD_RESET_FAILED',
          status: 'failed',
          method: 'magic_link',
          reason: 'Invalid magic reset token'
        });
        return res.status(400).json({
          success: false,
          message: 'Invalid or expired magic reset token.'
        });
      }
    } else {
      const otpStr = String(otp).trim();
      if (!/^\d{6}$/.test(otpStr)) {
        record.attempts = (record.attempts || 0) + 1;
        await record.save();
        return res.status(400).json({
          success: false,
          message: 'Invalid verification code format.'
        });
      }
      const inputHash = hashWithPepper(otpStr);
      if (!safeDigestEquals(inputHash, record.otpHash)) {
        record.attempts = (record.attempts || 0) + 1;
        await record.save();
        const remaining = Math.max(0, 5 - record.attempts);
        await logAuthEvent(req, {
          email: normalizedEmail,
          role: 'unknown',
          event_type: 'OTP_FAILED',
          status: 'failed',
          method: 'otp',
          reason: `Wrong reset OTP (${remaining} left)`
        });
        return res.status(400).json({
          success: false,
          message: `Invalid verification code. ${remaining} attempt(s) remaining.`
        });
      }
    }

    // Update User Password (userSchema.pre('save') increments tokenVersion automatically)
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      await OtpToken.deleteOne({ _id: record._id });
      return res.status(404).json({
        success: false,
        message: 'User account not found.'
      });
    }

    user.password = newPassword;
    user.reset_token = null;
    user.reset_token_expiry = null;
    await user.save();

    // Clean up OTP record
    await OtpToken.deleteOne({ _id: record._id });

    await logAuthEvent(req, {
      user: user._id,
      email: user.email,
      role: user.role,
      event_type: 'PASSWORD_RESET_COMPLETED',
      status: 'success',
      method: magicToken ? 'magic_link' : 'otp'
    });

    return res.status(200).json({
      success: true,
      message: 'Password updated successfully! You can now log in with your new password.'
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// Legacy & Existing Handlers (Preserving Backward Compatibility Safely)
// ─────────────────────────────────────────────────────────────
export const register = async (req, res, next) => {
  return sendRegisterOtp(req, res, next);
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide both email and password.'
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: cleanEmail }).select('+password');
    if (!user) {
      await logAuthEvent(req, {
        email: cleanEmail,
        role: 'unknown',
        event_type: 'LOGIN_FAILED',
        status: 'failed',
        method: 'password',
        reason: 'Account not found'
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      await logAuthEvent(req, {
        user: user._id,
        email: user.email,
        role: user.role,
        event_type: 'LOGIN_FAILED',
        status: 'failed',
        method: 'password',
        reason: 'Incorrect password'
      });
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    if (user.is_blocked) {
      await logAuthEvent(req, {
        user: user._id,
        email: user.email,
        role: user.role,
        event_type: 'LOGIN_BLOCKED',
        status: 'warning',
        method: 'password',
        reason: user.block_reason || 'Account suspended'
      });
      return res.status(403).json({
        success: false,
        isBlocked: true,
        message: user.block_reason || 'Your account has been suspended by the administrator.'
      });
    }

    if (user.role === 'customer' && !user.email_verified) {
      await logAuthEvent(req, {
        user: user._id,
        email: user.email,
        role: user.role,
        event_type: 'LOGIN_UNVERIFIED',
        status: 'warning',
        method: 'password',
        reason: 'Email address not yet verified'
      });
      return res.status(403).json({
        success: false,
        isUnverified: true,
        email: user.email,
        message: 'Your corporate email is not verified yet. Please enter the verification code or request a fresh one.'
      });
    }

    const token = generateToken(user._id, user.role, user.tokenVersion || 0);
    setAuthCookie(res, token, req);

    await logAuthEvent(req, {
      user: user._id,
      email: user.email,
      role: user.role,
      event_type: 'LOGIN_SUCCESS',
      status: 'success',
      method: 'password'
    });

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        company_name: user.company_name,
        designation: user.designation,
        primary_interest: user.primary_interest,
        company_size: user.company_size,
        city: user.city,
        role: user.role,
        email_verified: user.email_verified
      }
    });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res) => {
  clearAuthCookie(res, req);
  if (req.user) {
    await logAuthEvent(req, {
      user: req.user._id,
      email: req.user.email,
      role: req.user.role,
      event_type: 'LOGOUT',
      status: 'success',
      method: 'session'
    });
  }
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully'
  });
};

export const verifyEmail = async (req, res, next) => {
  try {
    const { token } = req.params;
    if (typeof token !== 'string' || token.trim().length < 16) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification link.'
      });
    }

    const user = await User.findOne({ verification_token: token.trim() });
    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification link.'
      });
    }

    user.email_verified = true;
    user.verification_token = null;
    await user.save();

    await logAuthEvent(req, {
      user: user._id,
      email: user.email,
      role: user.role,
      event_type: 'EMAIL_VERIFIED',
      status: 'success',
      method: 'token'
    });

    sendWelcomeEmail(user.email, user.name, getFrontendUrl(req))
      .catch((e) => console.warn('[Welcome Email Notice]', e.message));

    res.status(200).json({
      success: true,
      message: 'Email address verified successfully! You can now log in.'
    });
  } catch (error) {
    next(error);
  }
};

export const resendVerification = async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your work email address.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser && existingUser.email_verified) {
      return res.status(400).json({
        success: false,
        message: 'This corporate account is already verified. Please sign in.'
      });
    }

    const existingOtp = await OtpToken.findOne({ email: normalizedEmail, type: 'register' });
    if (existingOtp && existingOtp.lastSentAt) {
      const elapsedMs = Date.now() - new Date(existingOtp.lastSentAt).getTime();
      if (elapsedMs < 60000) {
        const remainingSec = Math.ceil((60000 - elapsedMs) / 1000);
        return res.status(429).json({
          success: false,
          error: `Please wait ${remainingSec} seconds before requesting another verification code.`
        });
      }
    }

    let nextTempData = null;
    let displayName = 'Valued Customer';
    if (existingOtp && existingOtp.tempData && (existingOtp.tempData.passwordHash || existingOtp.tempData.existingUserId)) {
      nextTempData = existingOtp.tempData;
      displayName = existingOtp.tempData.name || displayName;
    } else if (existingUser && !existingUser.email_verified) {
      nextTempData = {
        existingUserId: existingUser._id,
        name: existingUser.name
      };
      displayName = existingUser.name || displayName;
    } else {
      // Avoid enumerating unregistered emails or provisioning accounts with static temporary passwords
      return res.status(200).json({
        success: true,
        message: 'If a pending verification exists for this email, a fresh verification code has been sent.'
      });
    }

    const otp = generateOtp();
    const magicToken = generateSecureToken(32);
    await OtpToken.findOneAndUpdate(
      { email: normalizedEmail, type: 'register' },
      {
        email: normalizedEmail,
        otpHash: hashWithPepper(otp),
        magicTokenHash: hashWithPepper(magicToken),
        type: 'register',
        tempData: nextTempData,
        attempts: 0,
        lastSentAt: new Date(),
        createdAt: new Date()
      },
      { upsert: true, new: true }
    );

    const frontendUrl = getFrontendUrl(req);
    const magicLink = `${frontendUrl}/verify-email?verify_email=${encodeURIComponent(normalizedEmail)}&verify_token=${magicToken}`;

    await sendOtpEmail(normalizedEmail, otp, 'register', magicLink, displayName);

    return res.status(200).json({
      success: true,
      message: `Fresh verification code sent to ${normalizedEmail}. Valid for 10 minutes.`,
      email: normalizedEmail
    });
  } catch (error) {
    next(error);
  }
};

export const forgotPassword = async (req, res, next) => {
  return sendResetOtp(req, res, next);
};

export const resetPassword = async (req, res, next) => {
  const { token } = req.params;
  const { password, email } = req.body || {};
  req.body = { email, magicToken: token, newPassword: password };
  return verifyResetOtp(req, res, next);
};

export const getSession = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!req.user) {
    return res.status(200).json({ success: true, authenticated: false, user: null });
  }
  return res.status(200).json({ success: true, authenticated: true, user: req.user });
};

export const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('-password -verification_token -reset_token -reset_token_expiry');
    res.status(200).json({ success: true, user });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { name, phone, company_name, designation, primary_interest, company_size, city, address } = req.body || {};
    const user = await User.findById(req.user._id).select('-password -verification_token -reset_token -reset_token_expiry');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const cleanName = sanitizeString(name, 100);
    if (cleanName) user.name = cleanName;
    if (phone !== undefined) user.phone = sanitizeString(phone, 25);
    if (company_name !== undefined) user.company_name = sanitizeString(company_name, 120);
    if (designation !== undefined) user.designation = sanitizeString(designation, 100);
    if (primary_interest && ['rent', 'buy', 'both', 'buyback'].includes(primary_interest)) {
      user.primary_interest = primary_interest;
    }
    if (company_size && ['1-10', '11-50', '51-200', '200+', 'Undisclosed'].includes(company_size)) {
      user.company_size = company_size;
    }
    if (city !== undefined) user.city = sanitizeString(city, 80);
    if (address && typeof address === 'object' && !Array.isArray(address)) {
      user.address = {
        street: sanitizeString(address.street, 200),
        city: sanitizeString(address.city, 80),
        state: sanitizeString(address.state, 80),
        pincode: sanitizeString(address.pincode, 20)
      };
    }
    await user.save();
    res.status(200).json({ success: true, message: 'Profile updated successfully', user });
  } catch (error) {
    next(error);
  }
};
