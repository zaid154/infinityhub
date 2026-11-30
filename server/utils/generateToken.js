import jwt from 'jsonwebtoken';

const KNOWN_INSECURE_SECRETS = new Set([
  'technova_fallback_secret_key',
  'demoinfotech_pepper_secret_2026_x9k2'
]);

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof secret !== 'string' || !secret.trim() || KNOWN_INSECURE_SECRETS.has(secret.trim())) {
    throw new Error('Server configuration error: JWT_SECRET must be set to a strong private secret.');
  }
  return secret;
};

export const generateToken = (userId, role, tokenVersion = 0) => {
  return jwt.sign(
    { id: userId, role, tv: tokenVersion },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: process.env.JWT_EXPIRE || '7d'
    }
  );
};

export const verifyAuthToken = (token) => {
  return jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256']
  });
};
