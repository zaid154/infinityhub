import express from 'express';
import {
  register,
  login,
  logout,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
  getMe,
  getSession,
  updateProfile,
  sendRegisterOtp,
  verifyRegisterOtp,
  magicVerify,
  sendResetOtp,
  verifyResetOtp
} from '../controllers/auth.controller.js';
import { protect, optionalAuth } from '../middleware/auth.js';
import {
  createIpRateLimiter,
  checkDisposableEmail
} from '../middleware/securityMiddleware.js';

const router = express.Router();

// Sliding-window IP Rate Limiter: max 10 OTP requests per hour per IP
const otpRateLimiter = createIpRateLimiter({
  windowMs: 60 * 60 * 1000,
  maxRequests: 10
});

// Brute-force protection on login and OTP/token verification endpoints
const authAttemptRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  message: 'Too many sign-in attempts from this network. Please wait before trying again.'
});

const verificationRateLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many verification attempts from this network. Please wait before trying again.'
});

// Modern 6-Digit OTP & 1-Click Magic Link Endpoints
router.post('/send-register-otp', otpRateLimiter, checkDisposableEmail, sendRegisterOtp);
router.post('/verify-register-otp', verificationRateLimiter, verifyRegisterOtp);
router.post('/send-reset-otp', otpRateLimiter, sendResetOtp);
router.post('/verify-reset-otp', verificationRateLimiter, verifyResetOtp);
router.post('/magic-verify', verificationRateLimiter, magicVerify);

// Standard & Legacy Endpoints (Fully Backward-Compatible)
router.post('/register', otpRateLimiter, checkDisposableEmail, register);
router.post('/login', authAttemptRateLimiter, login);
router.post('/logout', optionalAuth, logout);
router.get('/verify-email/:token', verificationRateLimiter, verifyEmail);
router.post('/resend-verification', otpRateLimiter, checkDisposableEmail, resendVerification);
router.post('/forgot-password', otpRateLimiter, forgotPassword);
router.post('/reset-password/:token', verificationRateLimiter, resetPassword);

// Authenticated User Endpoints
router.get('/session', optionalAuth, getSession);
router.get('/me', protect, getMe);
router.put('/profile', protect, updateProfile);

export default router;
