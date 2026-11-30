import { isProductionLike } from '../utils/origins.js';

export const errorHandler = (err, req, res, next) => {
  if (process.env.NODE_ENV !== 'test') {
    console.error('[Server Error]', err?.message || err);
  }

  let statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  // Malformed JSON request payload
  if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    message = 'Invalid JSON request payload.';
  }

  // Payload too large
  if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'Request payload exceeds maximum allowed size.';
  }

  // Multer file upload constraint errors
  if (err.name === 'MulterError') {
    statusCode = 400;
    message = err.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds the allowed size limit.'
      : err.message || 'Invalid file upload request.';
  }

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    message = 'Resource not found with the given ID';
    statusCode = 404;
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `Duplicate value entered for ${field}. Please use another value.`;
    statusCode = 400;
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    message = Object.values(err.errors)
      .map((val) => val.message)
      .join(', ');
    statusCode = 400;
  }

  const hideInternalDetails = isProductionLike() || process.env.NODE_ENV === 'test';
  if (statusCode >= 500 && hideInternalDetails) {
    message = 'Internal Server Error';
  }

  res.status(statusCode).json({
    success: false,
    message,
    stack: hideInternalDetails ? null : err.stack
  });
};
