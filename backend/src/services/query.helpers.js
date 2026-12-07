import { buildMeta } from '../utils/apiResponse.js';

/**
 * Runs a paginated find alongside its count.
 *
 * Every list endpoint goes through here so pagination can never be forgotten —
 * an unbounded find on destinations is the single easiest way to break the
 * performance budget in PRD §26.
 *
 * @param {import('mongoose').Model} model
 * @param {object} filter
 * @param {{page:number, limit:number, sort?:object, select?:string, populate?:object[]}} options
 */
export async function paginate(model, filter, { page, limit, sort, select, populate = [] }) {
  let query = model
    .find(filter)
    .sort(sort ?? { createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);

  if (select) query = query.select(select);
  for (const p of populate) query = query.populate(p);

  const [data, total] = await Promise.all([
    // lean() skips Mongoose document hydration — these are read-only payloads.
    query.lean(),
    model.countDocuments(filter),
  ]);

  return { data, meta: buildMeta({ page, limit, total }) };
}

/**
 * Field projection for destination CARD payloads.
 *
 * List endpoints deliberately exclude `description`, `historicalSignificance`
 * and the full `images` array: on a 60-item page those fields dominate the
 * response size and nothing on a card renders them.
 */
export const DESTINATION_CARD_FIELDS =
  'name slug shortDescription state city category images coordinates featured lesserKnown verified published createdAt';

export const STATE_CARD_FIELDS =
  'name slug type region capital shortDescription heroImage cityCount destinationCount featured';

export const CITY_CARD_FIELDS =
  'name slug state shortDescription heroImage coordinates destinationCount featured';

/** Populate specs reused across destination queries. */
export const DESTINATION_REFS = [
  { path: 'state', select: 'name slug type' },
  { path: 'city', select: 'name slug' },
  { path: 'category', select: 'name slug icon colorAccent' },
];

/**
 * Trims a destination's images down to the primary one for list payloads.
 * Applied after `lean()`, so these are plain objects.
 */
export function toCardImages(rows) {
  return rows.map((row) => ({
    ...row,
    images: row.images?.length
      ? [row.images.find((image) => image.isPrimary) ?? row.images[0]]
      : [],
  }));
}

/** Maps a public `sort` query value to a Mongo sort spec. */
export function resolveSort(sort) {
  switch (sort) {
    case 'popular':
      return { viewCount: -1, name: 1 };
    case 'newest':
      return { createdAt: -1 };
    case 'name-desc':
      return { name: -1 };
    case 'name':
    default:
      return { name: 1 };
  }
}
