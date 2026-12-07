import { z } from 'zod';
import { REGIONS, STATE_TYPES } from '../models/index.js';
import { objectId, slug, pagination, booleanQuery, hexColor } from './common.js';

const imageInput = z
  .object({
    url: z.string().min(1).max(500),
    publicId: z.string().max(200).optional(),
    alt: z.string().min(1).max(200),
    caption: z.string().max(300).optional(),
    credit: z.string().max(200).optional(),
    sourceUrl: z.string().url().max(500).optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();

const coordinatesInput = z
  .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
  .strict()
  .transform(({ latitude, longitude }) => ({ type: 'Point', coordinates: [longitude, latitude] }));

/* ------------------------------------------------------------------ States */

const stateFields = {
  name: z.string().trim().min(1).max(100),
  slug: slug.optional(),
  type: z.enum(Object.values(STATE_TYPES)),
  capital: z.string().max(100).optional(),
  region: z.enum(REGIONS),
  shortDescription: z.string().max(300).optional(),
  description: z.string().max(20_000).optional(),
  heroImage: imageInput.optional(),
  bestTimeToVisit: z.string().max(200).optional(),
  languages: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
};

export const createStateSchema = z.object(stateFields).strict();

export const updateStateSchema = z
  .object(stateFields)
  .strict()
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const listStatesQuerySchema = pagination
  .extend({
    type: z.enum(Object.values(STATE_TYPES)).optional(),
    region: z.enum(REGIONS).optional(),
    featured: booleanQuery.optional(),
  })
  .strict();

/* ------------------------------------------------------------------ Cities */

const cityFields = {
  name: z.string().trim().min(1).max(100),
  slug: slug.optional(),
  state: objectId,
  shortDescription: z.string().max(300).optional(),
  description: z.string().max(20_000).optional(),
  heroImage: imageInput.optional(),
  coordinates: coordinatesInput.optional(),
  featured: z.boolean().optional(),
  published: z.boolean().optional(),
};

export const createCitySchema = z.object(cityFields).strict();

export const updateCitySchema = z
  .object(cityFields)
  .strict()
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const listCitiesQuerySchema = pagination
  .extend({
    state: slug.optional(),
    featured: booleanQuery.optional(),
    /**
     * Name prefix filter. Bounded at 100 characters — the service escapes it
     * before it reaches a regex, and there is no legitimate city name longer
     * than the schema's own 100-character limit.
     */
    search: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

/** City URLs are scoped by state, since city slugs are only unique per state. */
export const cityPathParamsSchema = z.object({ stateSlug: slug, citySlug: slug }).strict();

/* -------------------------------------------------------------- Categories */

const categoryFields = {
  name: z.string().trim().min(1).max(60),
  slug: slug.optional(),
  description: z.string().max(500).optional(),
  icon: z.string().max(60).optional(),
  colorAccent: hexColor.optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
};

export const createCategorySchema = z.object(categoryFields).strict();

export const updateCategorySchema = z
  .object(categoryFields)
  .strict()
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const setActiveSchema = z.object({ isActive: z.boolean() }).strict();

export const categoryDestinationsQuerySchema = pagination.strict();
