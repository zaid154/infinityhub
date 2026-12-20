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
  timeout: 28_000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest'
  }
});

// Lightweight client-side in-flight coalescing, sessionStorage public snapshots & TTL cache
const responseCache = new Map();
const inFlightRequests = new Map();
const SESSION_SNAPSHOT_PREFIX = 'ih_pub_cache:';
const PUBLIC_CACHEABLE_PREFIXES = ['/products', '/categories'];
const PUBLIC_COLDSTART_RETRY_PREFIXES = ['/products', '/categories', '/settings/public'];

const isPublicCacheableUrl = (url = '') => PUBLIC_CACHEABLE_PREFIXES.some((prefix) => url.startsWith(prefix));
const shouldRetryOnColdStart = (url = '') => PUBLIC_COLDSTART_RETRY_PREFIXES.some((prefix) => url.startsWith(prefix));

const readSessionSnapshot = (key) => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(SESSION_SNAPSHOT_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.expiresAt !== 'number' || Date.now() >= parsed.expiresAt) {
      window.sessionStorage.removeItem(SESSION_SNAPSHOT_PREFIX + key);
      return null;
    }
    return { data: parsed.data, status: 200, cachedFromSession: true };
  } catch {
    return null;
  }
};

const writeSessionSnapshot = (key, data, ttlMs) => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage || !data) return;
    const snapshotTtl = Math.max(ttlMs, 90_000);
    window.sessionStorage.setItem(
      SESSION_SNAPSHOT_PREFIX + key,
      JSON.stringify({ data, expiresAt: Date.now() + snapshotTtl })
    );
  } catch {
    // Ignore sessionStorage quota / privacy mode errors
  }
};

const clearSessionSnapshots = (prefix = '') => {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    const targetPrefix = SESSION_SNAPSHOT_PREFIX + prefix;
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(targetPrefix)) {
        window.sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage cleanup errors
  }
};

const isRetryableColdStartError = (err) => {
  if (!err || err.code === 'ERR_CANCELED') return false;
  if (!err.response) return true;
  return [502, 503, 504].includes(err.response.status);
};

const fetchWithColdStartRetry = async (url, config, allowRetry) => {
  const maxRetries = allowRetry ? 2 : 0;
  let attempt = 0;
  while (true) {
    try {
      return await api.get(url, config);
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableColdStartError(err)) {
        throw err;
      }
      const delayMs = attempt === 0 ? 1500 : 3000;
      attempt++;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
};

const canonicalGetKey = (url, params) => {
  if (!params || typeof params !== 'object') return url;
  const entries = Object.keys(params)
    .sort()
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .map((k) => `${k}=${String(params[k])}`);
  return entries.length > 0 ? `${url}?${entries.join('&')}` : url;
};

export const invalidateClientCache = (prefix = '') => {
  clearSessionSnapshots(prefix);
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
 * Shared singleflight + short TTL GET helper preventing duplicate concurrent API bursts
 * and smoothly recovering when Render Free Tier wakes from idle sleep.
 */
export const cachedGet = async (url, config = {}, ttlMs = 15_000) => {
  const key = canonicalGetKey(url, config?.params);
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && now < cached.expiresAt) {
    return cached.response;
  }

  const isPublic = isPublicCacheableUrl(url);
  if (isPublic && ttlMs > 0) {
    const snapshot = readSessionSnapshot(key);
    if (snapshot) {
      responseCache.set(key, { response: snapshot, expiresAt: now + ttlMs });
      return snapshot;
    }
  }

  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }

  const reqPromise = fetchWithColdStartRetry(url, config, shouldRetryOnColdStart(url))
    .then((response) => {
      if (ttlMs > 0) {
        responseCache.set(key, { response, expiresAt: Date.now() + ttlMs });
        if (isPublic && response?.data?.success !== false) {
          writeSessionSnapshot(key, response.data, ttlMs);
        }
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
