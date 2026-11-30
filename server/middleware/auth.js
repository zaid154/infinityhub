import User from '../models/User.js';
import { verifyAuthToken } from '../utils/generateToken.js';
import { getAllowedOrigins } from '../utils/origins.js';

export const AUTH_COOKIE_NAME = 'technova_auth';

const parseCookies = (cookieHeader) => {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(rawVal);
      } catch {
        cookies[key] = rawVal;
      }
    }
  }
  return cookies;
};

const getCookieAttributes = (req) => {
  const originHeader = typeof req?.headers?.origin === 'string' ? req.headers.origin : '';
  const forwardedProto = typeof req?.headers?.['x-forwarded-proto'] === 'string' ? req.headers['x-forwarded-proto'] : '';
  const isHttps = Boolean(req?.secure || forwardedProto.includes('https') || originHeader.startsWith('https://'));

  let isCrossSiteDirect = false;
  if (isHttps && originHeader) {
    try {
      const originHost = new URL(originHeader).hostname.toLowerCase();
      const rawForwardedHost = typeof req?.headers?.['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : '';
      const rawHost = rawForwardedHost || (typeof req?.hostname === 'string' ? req.hostname : '');
      const proxyHostname = rawHost.split(',')[0].split(':')[0].trim().toLowerCase();
      isCrossSiteDirect = Boolean(originHost && proxyHostname && proxyHostname !== originHost);
    } catch {
      isCrossSiteDirect = false;
    }
  }

  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isCrossSiteDirect ? 'none' : 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
};

export const setAuthCookie = (res, token, req) => {
  if (!res || typeof res.cookie !== 'function' || !token) return;
  res.cookie(AUTH_COOKIE_NAME, token, getCookieAttributes(req));
};

export const clearAuthCookie = (res, req) => {
  if (!res || typeof res.clearCookie !== 'function') return;
  const attrs = getCookieAttributes(req);
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: attrs.httpOnly,
    secure: attrs.secure,
    sameSite: attrs.sameSite,
    path: attrs.path
  });
};

const extractAuthContext = (req) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    return { token: req.headers.authorization.split(' ')[1], viaCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[AUTH_COOKIE_NAME]) {
    return { token: cookies[AUTH_COOKIE_NAME], viaCookie: true };
  }
  return { token: null, viaCookie: false };
};

const isOriginAllowedForCookieMutation = (req) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return true;
  }
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const allowedSet = new Set(getAllowedOrigins());
  if (origin) {
    try {
      return allowedSet.has(new URL(origin).origin);
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return allowedSet.has(new URL(referer).origin);
    } catch {
      return false;
    }
  }
  // When both Origin and Referer are omitted (e.g. privacy proxies), require non-simple XHR header
  return String(req.headers['x-requested-with'] || '').toLowerCase() === 'xmlhttprequest';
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
  const { token, viaCookie } = extractAuthContext(req);

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. No authentication token provided.'
    });
  }

  if (viaCookie && !isOriginAllowedForCookieMutation(req)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden. Cross-site request blocked.'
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
  const { token } = extractAuthContext(req);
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
