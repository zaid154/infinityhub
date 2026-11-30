import { createIpRateLimiter } from './securityMiddleware.js';

/**
 * Bounded per-IP sliding-window rate limiter delegating to shared securityMiddleware implementation.
 */
export const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 15,
  message = 'Too many requests from this IP. Please try again shortly.'
} = {}) => {
  return createIpRateLimiter({
    windowMs,
    maxRequests: max,
    message
  });
};
