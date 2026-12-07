import { ZodError } from 'zod';
import env from '../config/env.js';
import logger from '../config/logger.js';
import { AppError } from '../utils/AppError.js';
import { sendError } from '../utils/apiResponse.js';

/**
 * Translates a thrown error into a safe client-facing status + message.
 * Returns `{ statusCode, message, details? }` and never leaks internals.
 */
function normalize(err) {
  // 1. Our own operational errors — message is authored by us, safe to send.
  if (err instanceof AppError) {
    return { statusCode: err.statusCode, message: err.message, details: err.details };
  }

  // 2. Zod — request failed schema validation.
  if (err instanceof ZodError) {
    return {
      statusCode: 422,
      message: 'Validation failed',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    };
  }

  // 3. Mongoose document validation.
  if (err.name === 'ValidationError' && err.errors) {
    return {
      statusCode: 422,
      message: 'Validation failed',
      details: Object.values(err.errors).map((e) => ({ field: e.path, message: e.message })),
    };
  }

  // 4. Malformed ObjectId or un-castable value.
  if (err.name === 'CastError') {
    return { statusCode: 400, message: `Invalid value for '${err.path}'` };
  }

  // 5. Duplicate key. We name the field but never echo the value back.
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern ?? {}).join(', ') || 'field';
    return { statusCode: 409, message: `A record with this ${field} already exists` };
  }

  // 6. JWT failures — always answered identically so we reveal nothing about why.
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return { statusCode: 401, message: 'Invalid or expired session' };
  }

  // 7. Multer upload failures.
  if (err.name === 'MulterError') {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : 'File upload failed';
    return { statusCode: 400, message };
  }

  // 8. Malformed JSON body.
  if (err.type === 'entity.parse.failed') {
    return { statusCode: 400, message: 'Malformed JSON body' };
  }

  /**
   * 9. Body beyond the 1MB parser cap.
   *
   * Without this the request fell through to a generic 500, which implies a
   * server fault and would hide a deliberate oversized-payload attempt among
   * genuine errors in monitoring. 413 is both the correct answer and a
   * legible signal.
   */
  if (err.type === 'entity.too.large') {
    return { statusCode: 413, message: 'Request body is too large' };
  }

  // 10. Anything else is a genuine fault. Generic message only.
  return { statusCode: 500, message: 'Internal server error' };
}

/**
 * Centralised error handler. Must be registered last (ARCHITECTURE.md §3).
 */
// eslint-disable-next-line no-unused-vars -- Express identifies error handlers by arity (4 args).
export function errorHandler(err, req, res, next) {
  const { statusCode, message, details } = normalize(err);

  // Full detail goes to the log; only `message` goes to the client.
  const logPayload = { err, statusCode, method: req.method, url: req.originalUrl };
  if (statusCode >= 500) {
    logger.error(logPayload, 'Unhandled error');
  } else {
    logger.warn(logPayload, 'Request error');
  }

  // Stack traces are exposed in development only, and never in test or production.
  const body = { message, statusCode, details };
  if (env.isDevelopment && statusCode >= 500) {
    body.details = { stack: err.stack };
  }

  return sendError(res, body);
}

export default errorHandler;
