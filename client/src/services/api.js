import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  headers: {
    'Content-Type': 'application/json'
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

// Request interceptor to attach JWT token and invalidate public caches on mutations
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('technova_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const method = (config.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      invalidateClientCache();
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to handle auth errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      if (window.location.pathname.startsWith('/admin') || window.location.pathname.startsWith('/dashboard')) {
        localStorage.removeItem('technova_token');
        localStorage.removeItem('technova_user');
        window.location.href = '/login?expired=true';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
