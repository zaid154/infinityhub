import axios from 'axios';

const resolveApiBaseUrl = () => {
  // Route same-origin via Vercel /api rewrite so HttpOnly session cookies stay first-party across all browsers
  if (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')) {
    return '/api';
  }
  return import.meta.env.VITE_API_URL || '/api';
};

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest'
  }
});

// Lightweight client-side in-flight coalescing & short TTL response cache
const responseCache = new Map();
const inFlightRequests = new Map();

const canonicalGetKey = (url, params) => {
  if (!params || typeof params !== 'object') return url;
  const entries = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .map((k) => `${k}=${String(params[k])}`);
  return entries.length > 0 ? `${url}?${entries.join('&')}` : url;
};

export const invalidateClientCache = (prefix = '') => {
  if (!prefix) {
    responseCache.clear();
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
};

/**
 * Shared singleflight + short TTL GET helper preventing duplicate concurrent API bursts.
 */
export const cachedGet = async (url, config = {}, ttlMs = 15_000) => {
  const key = canonicalGetKey(url, config?.params);
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.response;
  }

  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }

  const reqPromise = api
    .get(url, config)
    .then((response) => {
      if (ttlMs > 0) {
        responseCache.set(key, { response, expiresAt: Date.now() + ttlMs });
      }
      return response;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, reqPromise);
  return reqPromise;
};

// Request interceptor to invalidate client GET caches cleanly on mutations
api.interceptors.request.use(
  (config) => {
    const method = (config.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      invalidateClientCache();
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle auth errors without breaking initial /auth/me session probes
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl = error.config?.url || '';
    const isSessionCheck = reqUrl.includes('/auth/session') || reqUrl.includes('/auth/me') || reqUrl.includes('/auth/login');
    if (error.response && error.response.status === 401 && !isSessionCheck) {
      if (window.location.pathname.startsWith('/admin') || window.location.pathname.startsWith('/dashboard')) {
        window.location.href = '/login?expired=true';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
