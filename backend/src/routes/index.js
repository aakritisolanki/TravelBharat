import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import publicRoutes from './public.routes.js';
import adminRoutes from './admin.routes.js';

/**
 * API v1 router.
 *
 * Versioning the base path from the start means a future v2 can coexist with
 * deployed clients rather than forcing a coordinated release.
 */
const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/admin', adminRoutes);

// Mounted last: its routes are the least specific, so anything above wins.
router.use('/', publicRoutes);

export default router;
