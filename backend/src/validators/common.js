import { z } from 'zod';
import mongoose from 'mongoose';

/**
 * Shared validation primitives.
 *
 * Every one of these coerces input to a PRIMITIVE before it reaches Mongoose.
 * That is the project's NoSQL-injection defence (ARCHITECTURE.md §10): an
 * attacker sending `?state[$ne]=null` produces an object, which fails
 * `z.string()` and is rejected with 422 — it never becomes a query operator.
 */

/** A 24-character hex Mongo ObjectId. */
export const objectId = z
  .string()
  .refine((value) => mongoose.isValidObjectId(value), { message: 'Invalid id' });

/** URL slug: lowercase alphanumerics separated by single hyphens. */
export const slug = z
  .string()
  .min(1)
  .max(150)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid slug format');

/** Checkbox-style query flags arrive as strings. */
export const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

/**
 * Pagination. `limit` is capped at 60 so no caller — accidental or hostile —
 * can request the entire collection in one response (PRD §26).
 */
export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(12),
});

/** Free-text search term. Length-bounded to keep regex/text queries cheap. */
export const searchTerm = z.string().trim().min(1).max(100);

export const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a hex colour');

/** Rejects unknown keys so a typo'd filter fails loudly instead of being ignored. */
export const strictObject = (shape) => z.object(shape).strict();

export const idParam = z.object({ id: objectId });
export const slugParam = z.object({ slug });
