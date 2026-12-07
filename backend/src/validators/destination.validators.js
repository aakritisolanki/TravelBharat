import { z } from 'zod';
import { MONTHS, WEEKDAYS } from '../models/index.js';
import { objectId, slug, pagination, booleanQuery } from './common.js';

/**
 * Destination validation.
 *
 * Every write schema is `.strict()`, which is a security control rather than a
 * style choice: it rejects unknown keys, so a request cannot mass-assign
 * fields the caller has no right to set. Specifically `verified`, `verifiedBy`,
 * `verifiedAt`, `viewCount` and `state` are absent from these schemas —
 * verification is admin-only via its own endpoint, and `state` is always
 * derived from the city by the model.
 */

const imageInput = z
  .object({
    url: z.string().min(1).max(500),
    publicId: z.string().max(200).optional(),
    alt: z.string().min(1).max(200), // required — accessibility (PRD §25)
    caption: z.string().max(300).optional(),
    credit: z.string().max(200).optional(),
    sourceUrl: z.string().url().max(500).optional(),
    isPrimary: z.boolean().optional(),
  })
  .strict();

const bestTimeInput = z
  .object({
    months: z.array(z.enum(MONTHS)).max(12).optional(),
    note: z.string().max(300).optional(),
  })
  .strict();

const entryFeeInput = z
  .object({
    indian: z.string().max(200).nullable().optional(),
    foreign: z.string().max(200).nullable().optional(),
    note: z.string().max(300).nullable().optional(),
  })
  .strict();

const timingsInput = z
  .object({
    open: z.string().max(50).nullable().optional(),
    close: z.string().max(50).nullable().optional(),
    closedOn: z.array(z.enum(WEEKDAYS)).max(7).optional(),
    note: z.string().max(300).nullable().optional(),
  })
  .strict();

const sourceInput = z
  .object({
    label: z.string().min(1).max(200),
    url: z.string().url().max(500).optional(),
  })
  .strict();

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

/**
 * Coordinates are accepted as human-ordered latitude/longitude and converted
 * to GeoJSON [lng, lat] here, so no caller has to know the storage order.
 * Both must be supplied together or neither.
 */
const coordinatesInput = z
  .object({ latitude, longitude })
  .strict()
  .transform(({ latitude: lat, longitude: lng }) => ({
    type: 'Point',
    coordinates: [lng, lat],
  }));

const baseFields = {
  name: z.string().trim().min(1).max(150),
  slug: slug.optional(),
  city: objectId,
  category: objectId,
  shortDescription: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(20_000),
  historicalSignificance: z.string().max(20_000).optional(),
  bestTimeToVisit: bestTimeInput.optional(),
  entryFee: entryFeeInput.optional(),
  timings: timingsInput.optional(),
  location: z.string().max(300).optional(),
  coordinates: coordinatesInput.optional(),
  images: z.array(imageInput).max(20).optional(),
  nearbyAttractions: z.array(objectId).max(12).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  sources: z.array(sourceInput).max(10).optional(),
  featured: z.boolean().optional(),
  lesserKnown: z.boolean().optional(),
  published: z.boolean().optional(),
};

export const createDestinationSchema = z.object(baseFields).strict();

/** All fields optional on update, but at least one must be present. */
export const updateDestinationSchema = z
  .object(baseFields)
  .strict()
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

/** Public list/filter query (PRD §15). Filters are composable. */
export const listDestinationsQuerySchema = pagination
  .extend({
    state: slug.optional(),
    city: slug.optional(),
    category: slug.optional(),
    featured: booleanQuery.optional(),
    lesserKnown: booleanQuery.optional(),
    sort: z.enum(['name', 'name-desc', 'popular', 'newest']).default('name'),
  })
  .strict();

/** Admin listing additionally exposes draft and verification state. */
export const adminListDestinationsQuerySchema = listDestinationsQuerySchema
  .extend({
    published: booleanQuery.optional(),
    verified: booleanQuery.optional(),
  })
  .strict();

export const destinationPathParamsSchema = z
  .object({ stateSlug: slug, citySlug: slug, slug })
  .strict();

export const verifySchema = z.object({ verified: z.boolean() }).strict();
export const publishSchema = z.object({ published: z.boolean() }).strict();
export const addImageSchema = imageInput;

export const nearbyQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(12).default(6) })
  .strict();
