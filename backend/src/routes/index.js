import { Router } from 'express';
import healthRoutes from './health.routes.js';

/**
 * API v1 router.
 *
 * Resource routers are mounted here as they are built (Phase 4). Versioning the
 * base path from the start means a future v2 can coexist with deployed clients.
 */
const router = Router();

router.use('/health', healthRoutes);

export default router;
