import { Router } from 'express';
import { z } from 'zod';

import * as destinations from '../controllers/destination.controller.js';
import * as taxonomy from '../controllers/taxonomy.controller.js';
import * as search from '../controllers/search.controller.js';
import { authenticate, requireRole } from '../middleware/authenticate.js';
import { validate } from '../middleware/validate.js';
import { adminWriteLimiter } from '../middleware/rateLimit.js';
import { USER_ROLES } from '../models/index.js';
import { objectId, idParam } from '../validators/common.js';
import {
  createDestinationSchema,
  updateDestinationSchema,
  adminListDestinationsQuerySchema,
  verifySchema,
  publishSchema,
  addImageSchema,
} from '../validators/destination.validators.js';
import {
  createStateSchema,
  updateStateSchema,
  listStatesQuerySchema,
  createCitySchema,
  updateCitySchema,
  listCitiesQuerySchema,
  createCategorySchema,
  updateCategorySchema,
  setActiveSchema,
} from '../validators/taxonomy.validators.js';

const router = Router();

const admin = requireRole(USER_ROLES.ADMIN);
const editor = requireRole(USER_ROLES.ADMIN, USER_ROLES.EDITOR);

/**
 * Admin API.
 *
 * `authenticate` is applied to the whole router, so a new route cannot be
 * added without authentication by forgetting a middleware — the default is
 * protected, and each route then narrows by role.
 *
 * Role policy (ARCHITECTURE.md §5):
 *   editor — create and edit destinations, publish/unpublish, manage images
 *   admin  — everything above, plus verification, deletes, and management of
 *            states, cities and categories
 *
 * Verification is admin-only on purpose: it is the control that PRD §31's
 * content-accuracy target depends on, so the role that can write content is
 * not the same role that can certify it.
 */
router.use(authenticate);
router.use(adminWriteLimiter);

/* ------------------------------------------------------------- Dashboard */

router.get('/stats', editor, search.adminStats);

/* ---------------------------------------------------------- Destinations */

router
  .route('/destinations')
  .get(editor, validate({ query: adminListDestinationsQuerySchema }), destinations.adminList)
  .post(editor, validate({ body: createDestinationSchema }), destinations.create);

router
  .route('/destinations/:id')
  .get(editor, validate({ params: idParam }), destinations.adminGet)
  .put(editor, validate({ params: idParam, body: updateDestinationSchema }), destinations.update)
  .delete(admin, validate({ params: idParam }), destinations.remove);

router.patch(
  '/destinations/:id/verify',
  admin,
  validate({ params: idParam, body: verifySchema }),
  destinations.verify,
);

router.patch(
  '/destinations/:id/publish',
  editor,
  validate({ params: idParam, body: publishSchema }),
  destinations.publish,
);

router.post(
  '/destinations/:id/images',
  editor,
  validate({ params: idParam, body: addImageSchema }),
  destinations.addImage,
);

router.delete(
  '/destinations/:id/images/:imageId',
  editor,
  validate({ params: z.object({ id: objectId, imageId: objectId }).strict() }),
  destinations.removeImage,
);

/* ---------------------------------------------------------------- States */

router
  .route('/states')
  .get(admin, validate({ query: listStatesQuerySchema }), taxonomy.adminListStates)
  .post(admin, validate({ body: createStateSchema }), taxonomy.createState);

router
  .route('/states/:id')
  .put(admin, validate({ params: idParam, body: updateStateSchema }), taxonomy.updateState)
  .delete(admin, validate({ params: idParam }), taxonomy.deleteState);

/* ---------------------------------------------------------------- Cities */

router
  .route('/cities')
  .get(admin, validate({ query: listCitiesQuerySchema }), taxonomy.adminListCities)
  .post(admin, validate({ body: createCitySchema }), taxonomy.createCity);

router
  .route('/cities/:id')
  .put(admin, validate({ params: idParam, body: updateCitySchema }), taxonomy.updateCity)
  .delete(admin, validate({ params: idParam }), taxonomy.deleteCity);

/* ------------------------------------------------------------ Categories */

router
  .route('/categories')
  .get(admin, taxonomy.adminListCategories)
  .post(admin, validate({ body: createCategorySchema }), taxonomy.createCategory);

router
  .route('/categories/:id')
  .put(admin, validate({ params: idParam, body: updateCategorySchema }), taxonomy.updateCategory)
  .delete(admin, validate({ params: idParam }), taxonomy.deleteCategory);

/** Preferred over delete while destinations still reference the category. */
router.patch(
  '/categories/:id/active',
  admin,
  validate({ params: idParam, body: setActiveSchema }),
  taxonomy.setCategoryActive,
);

export default router;
