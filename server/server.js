import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';
import helmet from 'helmet';
import { connectDB } from './config/db.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createIpRateLimiter } from './middleware/securityMiddleware.js';
import { getAllowedOrigins } from './utils/origins.js';
import { getJwtSecret } from './utils/generateToken.js';

// Route imports
import authRoutes from './routes/auth.routes.js';
import productRoutes from './routes/product.routes.js';
import categoryRoutes from './routes/category.routes.js';
import inquiryRoutes from './routes/inquiry.routes.js';
import orderRoutes from './routes/order.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import rentalRoutes from './routes/rental.routes.js';
import buybackRoutes from './routes/buyback.routes.js';
import uploadRoutes from './routes/upload.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import adminRoutes from './routes/admin.routes.js';
import aiRoutes from './routes/ai.routes.js';
import grievanceRoutes from './routes/grievance.routes.js';
import newsletterRoutes from './routes/newsletter.routes.js';
import demandRoutes from './routes/demand.routes.js';

// Load environment variables
dotenv.config();

// Fail fast outside isolated tests if critical cryptographic secrets are missing or weak defaults
if (process.env.NODE_ENV !== 'test') {
  getJwtSecret();
}

// Connect to MongoDB outside isolated test imports
if (process.env.NODE_ENV !== 'test') {
  connectDB();
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const allowedOrigins = getAllowedOrigins();

// Hardened HTTP security headers
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com', 'https://images.unsplash.com'],
        mediaSrc: ["'self'", 'blob:', 'https://res.cloudinary.com', 'https:'],
        connectSrc: ["'self'", 'https://api.cloudinary.com', 'https://api.razorpay.com', 'https://lumberjack.razorpay.com', ...allowedOrigins],
        frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com', 'https://www.google.com', 'https://maps.google.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"]
      }
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  })
);

// Strict CORS origin allowlist (never reflect untrusted origins with credentials)
app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin) {
        return callback(null, true);
      }
      const cleanOrigin = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(cleanOrigin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Razorpay-Signature']
  })
);

// Global API rate limiter (excludes health checks and payment webhooks)
const globalApiLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: Number(process.env.GLOBAL_RATE_LIMIT_MAX || 400),
  message: 'Too many API requests from this network. Please slow down and try again shortly.'
});

app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/payments/webhook') {
    return next();
  }
  return globalApiLimiter(req, res, next);
});

// Body parser: capture raw wire bytes exclusively for Razorpay webhook HMAC verification
app.use(
  express.json({
    limit: '2mb',
    verify: (req, res, buf) => {
      if (req.originalUrl && req.originalUrl.startsWith('/api/payments/webhook')) {
        req.rawBody = buf;
      }
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Root & Health check endpoints (never disclose NODE_ENV)
app.get('/', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'B2B Enterprise IT Hardware API',
    health: '/api/health'
  });
});

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'B2B Enterprise IT Hardware API',
    timestamp: new Date().toISOString()
  });
});

// API Routes Mounting
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/inquiries', inquiryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/rentals', rentalRoutes);
app.use('/api/buyback', buybackRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/admin/settings', settingsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/grievance', grievanceRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/demand', demandRoutes);

// 404 Route Handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    message: `API endpoint ${req.originalUrl} not found.`
  });
});

// Global Error Handler Middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Enterprise Server] Running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
  });
}

export default app;
