import { Router } from 'express';
import * as controller from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { loginSchema } from '../validators/auth.validators.js';

const router = Router();

/**
 * There is deliberately NO registration endpoint. Admin accounts are created
 * by the seed script or by an existing admin, which removes public account
 * creation as an attack surface entirely (ARCHITECTURE.md §5).
 */
router.post('/login', authLimiter, validate({ body: loginSchema }), controller.login);
router.post('/logout', controller.logout);
router.get('/me', authenticate, controller.me);

export default router;
