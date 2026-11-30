const DEFAULT_PROD_CLIENT = 'https://infinityhub-pro.vercel.app';
const DEV_LOCAL_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:3000'
];

const normalizeOrigin = (candidate) => {
  if (typeof candidate !== 'string' || !candidate.trim()) return null;
  try {
    const parsed = new URL(candidate.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
};

export const getAllowedOrigins = () => {
  const origins = new Set([DEFAULT_PROD_CLIENT]);

  const envClient = normalizeOrigin(process.env.CLIENT_URL);
  if (envClient) origins.add(envClient);

  if (process.env.CORS_ALLOWED_ORIGINS) {
    for (const entry of process.env.CORS_ALLOWED_ORIGINS.split(',')) {
      const normalized = normalizeOrigin(entry);
      if (normalized) origins.add(normalized);
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    for (const devOrigin of DEV_LOCAL_ORIGINS) {
      origins.add(devOrigin);
    }
  }

  return Array.from(origins);
};

/**
 * Resolves frontend redirect/magic-link base URL exclusively against configured allowlist.
 * Never trusts unvalidated Origin or Referer headers.
 */
export const getTrustedFrontendUrl = (req) => {
  const allowedSet = new Set(getAllowedOrigins());
  const requestOrigin = normalizeOrigin(req?.headers?.origin);
  if (requestOrigin && allowedSet.has(requestOrigin)) {
    return requestOrigin;
  }

  const configured = normalizeOrigin(process.env.CLIENT_URL);
  if (configured) return configured;

  return DEFAULT_PROD_CLIENT;
};
