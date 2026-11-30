import crypto from 'crypto';

// Curated list of common temporary/disposable email domains
const DISPOSABLE_DOMAINS = new Set([
  'tempmail.com', 'temp-mail.org', 'temp-mail.io', 'guerrillamail.com', 'guerrillamail.net',
  'guerrillamail.org', '10minutemail.com', '10minutemail.net', 'mailinator.com', 'yopmail.com',
  'yopmail.fr', 'trashmail.com', 'trashmail.net', 'sharklasers.com', 'dispostable.com',
  'throwawaymail.com', 'getnada.com', 'burnermail.io', 'fakeinbox.com', 'tempinbox.com',
  'generator.email', 'crazymailing.com', 'mohmal.com', 'mytemp.email', 'dropmail.me'
]);

/**
 * Check if the email uses a disposable / temporary email domain
 */
export function isDisposableEmail(email) {
  if (!email || typeof email !== 'string') return false;
  const parts = email.toLowerCase().trim().split('@');
  if (parts.length !== 2) return false;
  const domain = parts[1];
  return DISPOSABLE_DOMAINS.has(domain);
}

/**
 * Middleware: Block requests containing disposable emails
 */
export function checkDisposableEmail(req, res, next) {
  const email = req.body && req.body.email;
  if (email && isDisposableEmail(email)) {
    return res.status(400).json({
      success: false,
      error: 'Temporary or disposable email addresses are not permitted. Please use your corporate or permanent email address.'
    });
  }
  next();
}

/**
 * Resolve trusted client IP via Express (honors configured `trust proxy` depth).
 */
export const resolveClientIp = (req) => {
  const ip = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown-ip';
  return String(ip).split(',')[0].trim();
};

/**
 * Bounded in-memory sliding window IP Rate Limiter for sensitive endpoints.
 * Limits distinct tracked IPs to prevent unbounded memory growth.
 */
export function createIpRateLimiter({
  windowMs = 60 * 60 * 1000,
  maxRequests = 10,
  maxTrackedIps = 10_000,
  message
} = {}) {
  const ipRequestHistory = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [ip, timestamps] of ipRequestHistory.entries()) {
      const active = timestamps.filter((t) => now - t < windowMs);
      if (active.length === 0) {
        ipRequestHistory.delete(ip);
      } else {
        ipRequestHistory.set(ip, active);
      }
    }
  }, Math.min(windowMs, 15 * 60 * 1000)).unref();

  return function (req, res, next) {
    const clientIp = resolveClientIp(req);
    const now = Date.now();
    const timestamps = (ipRequestHistory.get(clientIp) || []).filter((t) => now - t < windowMs);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message: message || `Too many requests from this network. Please wait ${Math.ceil(retryAfterSec / 60)} minute(s) before trying again.`,
        error: message || `Too many requests from this network. Please wait ${Math.ceil(retryAfterSec / 60)} minute(s) before trying again.`
      });
    }

    timestamps.push(now);
    if (ipRequestHistory.has(clientIp)) {
      ipRequestHistory.delete(clientIp);
    } else if (ipRequestHistory.size >= maxTrackedIps) {
      const oldestIp = ipRequestHistory.keys().next().value;
      if (oldestIp !== undefined) ipRequestHistory.delete(oldestIp);
    }
    ipRequestHistory.set(clientIp, timestamps);
    next();
  };
}

/**
 * Compute HMAC-SHA256 hash using the configured server pepper secret.
 */
export function hashWithPepper(data) {
  const pepper = process.env.OTP_SECRET || process.env.JWT_SECRET;
  if (!pepper || !pepper.trim() || pepper === 'demoinfotech_pepper_secret_2026_x9k2') {
    throw new Error('Server configuration error: OTP_SECRET or JWT_SECRET must be set.');
  }
  return crypto.createHmac('sha256', pepper).update(String(data)).digest('hex');
}

/**
 * Constant-time comparison helper for fixed-length hex digests.
 */
export function safeDigestEquals(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string' || hexA.length !== hexB.length || hexA.length === 0) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(hexA, 'utf8'), Buffer.from(hexB, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Cryptographically secure 6-digit numeric OTP code (CSPRNG).
 */
export function generateOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Generate a cryptographically secure random token (e.g. for 1-Click Magic Links)
 */
export function generateSecureToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}
