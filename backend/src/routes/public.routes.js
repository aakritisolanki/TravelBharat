import { Router } from 'express';
import { z } from 'zod';

import * as destinations from '../controllers/destination.controller.js';
import * as taxonomy from '../controllers/taxonomy.controller.js';
import * as search from '../controllers/search.controller.js';
import { validate } from '../middleware/validate.js';
import { slugParam, idParam } from '../validators/common.js';
import {
  listDestinationsQuerySchema,
  destinationPathParamsSchema,
  nearbyQuerySchema,
} from '../validators/destination.validators.js';
import {
  listStatesQuerySchema,
  listCitiesQuerySchema,
  cityPathParamsSchema,
  categoryDestinationsQuerySchema,
} from '../validators/taxonomy.validators.js';
import { searchQuerySchema } from '../validators/auth.validators.js';

/**
 * Public, unauthenticated API.
 *
 * Every handler here reaches the database through a service that applies
 * `published: true`, so unpublished content cannot leak through any of these
 * routes regardless of the query supplied.
 */
const router = Router();

/* ------------------------------------------------------------------ States */

router.get('/states', validate({ query: listStatesQuerySchema }), taxonomy.listStates);
router.get('/states/:slug', validate({ params: slugParam }), taxonomy.getState);

/* ------------------------------------------------------------------ Cities */

router.get('/cities', validate({ query: listCitiesQuerySchema }), taxonomy.listCities);

// Scoped by state: city slugs are only unique within a state.
router.get(
  '/cities/:stateSlug/:citySlug',
  validate({ params: cityPathParamsSchema }),
  taxonomy.getCity,
);

/* -------------------------------------------------------------- Categories */

router.get('/categories', taxonomy.listCategories);
router.get(
  '/categories/:slug',
  validate({ params: slugParam, query: categoryDestinationsQuerySchema }),
  taxonomy.getCategory,
);

/* ------------------------------------------------------------ Destinations */

router.get('/destinations', validate({ query: listDestinationsQuerySchema }), destinations.list);

// Registered before the three-segment detail route below. They differ in
// segment count so they cannot collide, but keeping the more specific route
// first makes the intent explicit.
router.get(
  '/destinations/:id/nearby',
  validate({ params: idParam, query: nearbyQuerySchema }),
  destinations.nearby,
);

router.get(
  '/destinations/:stateSlug/:citySlug/:slug',
  validate({ params: destinationPathParamsSchema }),
  destinations.getByPath,
);

/* ------------------------------------------------------------------ Search */

router.get('/search', validate({ query: searchQuerySchema }), search.search);

/* ------------------------------------------------------------------- Stats */

router.get('/stats', validate({ query: z.object({}).strict() }), search.publicStats);

export default router;
