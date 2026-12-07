import { Router } from 'express';
import mongoose from 'mongoose';
import { sendSuccess } from '../utils/apiResponse.js';

const router = Router();

const READY_STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

/**
 * GET /api/v1/health
 *
 * Liveness + dependency check. Returns 503 when the database is not connected
 * so that a load balancer or platform health check pulls the instance out of
 * rotation rather than routing traffic to an instance that cannot serve data.
 */
router.get('/', (req, res) => {
  const dbState = READY_STATES[mongoose.connection.readyState] ?? 'unknown';
  const healthy = dbState === 'connected';

  return sendSuccess(res, {
    statusCode: healthy ? 200 : 503,
    message: healthy ? 'Service is healthy' : 'Service is degraded',
    data: {
      status: healthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbState,
      timestamp: new Date().toISOString(),
    },
  });
});

export default router;
