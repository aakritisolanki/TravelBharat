import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';

import env from './config/env.js';
import logger from './config/logger.js';
import apiRoutes from './routes/index.js';
import { generalLimiter } from './middleware/rateLimit.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { UPLOADS_DIRECTORY } from './services/storage.service.js';

/**
 * Builds the Express application.
 *
 * Exported separately from `server.js` so tests can drive it with Supertest
 * without binding a port or opening a database connection.
 */
export function createApp() {
  const app = express();

  // Required for express-rate-limit and secure cookies to see the real client
  // IP and protocol when running behind a platform proxy (Vercel/AWS/Render).
  // `1` = trust exactly one hop; `true` would let a client spoof X-Forwarded-For.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // --- Security headers -----------------------------------------------------
  app.use(
    helmet({
      // This service returns JSON and (in the local storage driver) images.
      // Locking the resource policy to same-site would block the Next.js app
      // from loading dev-uploaded images from a different port.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  // --- CORS -----------------------------------------------------------------
  app.use(
    cors({
      origin(origin, callback) {
        // Requests with no Origin header (curl, server-to-server calls from the
        // Next.js server component layer, health checks) are not browser
        // cross-origin requests, so CORS does not apply to them.
        if (!origin) return callback(null, true);
        if (env.corsOrigins.includes(origin)) return callback(null, true);
        logger.warn({ origin }, 'Blocked by CORS');
        return callback(new Error('Not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  // --- Parsers --------------------------------------------------------------
  // Explicit size caps: an unbounded body parser is a trivial DoS vector.
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // --- Request logging ------------------------------------------------------
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
    }),
  );

  /**
   * Ingested destination images (STORAGE_DRIVER=local).
   *
   * Mounted OUTSIDE /api so the API rate limiter does not apply: a page can
   * legitimately request twenty images at once, and throttling our own static
   * files would recreate the very problem this storage exists to solve.
   *
   * These files are content-addressed by a hash of their source URL, so a
   * given path's bytes never change and it is safe to cache immutably.
   */
  app.use(
    '/uploads',
    express.static(UPLOADS_DIRECTORY, {
      immutable: true,
      maxAge: '365d',
      index: false,
      // Do not fall through to the SPA/404 handler with a partial response.
      fallthrough: true,
    }),
  );

  // --- Rate limiting --------------------------------------------------------
  app.use('/api', generalLimiter);

  // --- Routes ---------------------------------------------------------------
  app.use('/api/v1', apiRoutes);

  // --- Fallthrough ----------------------------------------------------------
  // Order matters: unmatched route first, then the single error handler.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
