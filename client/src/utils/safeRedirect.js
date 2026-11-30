/**
 * Ensures post-authentication redirects remain strictly same-origin relative SPA paths.
 * Rejects protocol-relative URLs (//evil.example), backslash paths (/\\evil), and full schemes.
 */
export const getSafeRedirectPath = (candidate, fallback = '/dashboard') => {
  if (typeof candidate !== 'string') return fallback;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  return trimmed;
};
