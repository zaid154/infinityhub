import User from '../models/User.js';
import { verifyAuthToken } from '../utils/generateToken.js';

const extractBearerToken = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return req.headers.authorization.split(' ')[1];
  }
  return null;
};

const isSessionValidForUser = (decoded, user) => {
  if (!user || user.is_blocked) return false;
  if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) return false;
  if (user.passwordChangedAt && decoded.iat) {
    if (decoded.iat * 1000 + 1000 < user.passwordChangedAt.getTime()) {
      return false;
    }
  }
  return true;
};

export const protect = async (req, res, next) => {
  const token = extractBearerToken(req);

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. No authentication token provided.'
    });
  }

  try {
    const decoded = verifyAuthToken(token);
    const user = await User.findById(decoded.id).select('-password -verification_token -reset_token -reset_token_expiry');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'The user belonging to this token no longer exists.'
      });
    }

    if (user.is_blocked) {
      return res.status(403).json({
        success: false,
        isBlocked: true,
        message: 'Your account has been suspended by the administrator.'
      });
    }

    if (!isSessionValidForUser(decoded, user)) {
      return res.status(401).json({
        success: false,
        message: 'Session has been invalidated. Please sign in again.'
      });
    }

    if (user.role === 'customer' && user.email_verified === false) {
      return res.status(403).json({
        success: false,
        isUnverified: true,
        message: 'Please verify your email address before accessing this resource.'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token.'
    });
  }
};

export const adminOnly = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    next();
  } else {
    return res.status(403).json({
      success: false,
      message: 'Forbidden. Admin privileges required.'
    });
  }
};

export const optionalAuth = async (req, res, next) => {
  const token = extractBearerToken(req);
  if (!token) return next();

  try {
    const decoded = verifyAuthToken(token);
    const user = await User.findById(decoded.id).select('-password -verification_token -reset_token -reset_token_expiry');
    if (isSessionValidForUser(decoded, user) && (user.role === 'admin' || user.email_verified !== false)) {
      req.user = user;
    }
  } catch {
    // Ignore invalid token on optional auth
  }
  next();
};
