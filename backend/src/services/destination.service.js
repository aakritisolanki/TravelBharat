import { Destination, State, City, Category } from '../models/index.js';
import { NotFoundError, BadRequestError } from '../utils/AppError.js';
import { slugify, uniqueSlug } from '../utils/slugify.js';
import {
  paginate,
  resolveSort,
  toCardImages,
  DESTINATION_CARD_FIELDS,
  DESTINATION_REFS,
} from './query.helpers.js';

/** Radius used by the geospatial fallback for nearby attractions. */
const NEARBY_RADIUS_METRES = 25_000;

/**
 * Resolves the slug-based filters used by public endpoints into ObjectIds.
 * Returns null for a slug that matches nothing, which callers turn into an
 * empty result set rather than a 500.
 */
async function resolveFilterRefs({ state, city, category }) {
  const [stateDoc, cityDoc, categoryDoc] = await Promise.all([
    state ? State.findOne({ slug: state }).select('_id').lean() : null,
    city ? City.findOne({ slug: city }).select('_id').lean() : null,
    category ? Category.findOne({ slug: category }).select('_id').lean() : null,
  ]);

  return {
    stateId: state ? (stateDoc?._id ?? null) : undefined,
    cityId: city ? (cityDoc?._id ?? null) : undefined,
    categoryId: category ? (categoryDoc?._id ?? null) : undefined,
  };
}

/**
 * Builds the destination filter.
 *
 * `includeUnpublished` is false for every public caller and is only ever set
 * by admin services. Keeping the flag here — rather than letting controllers
 * assemble filters — means no endpoint can accidentally expose drafts.
 */
function buildFilter(
  { stateId, cityId, categoryId, featured, lesserKnown, verified, published },
  includeUnpublished,
) {
  const filter = {};

  if (!includeUnpublished) filter.published = true;
  else if (published !== undefined) filter.published = published;

  if (stateId !== undefined) filter.state = stateId;
  if (cityId !== undefined) filter.city = cityId;
  if (categoryId !== undefined) filter.category = categoryId;
  if (featured !== undefined) filter.featured = featured;
  if (lesserKnown !== undefined) filter.lesserKnown = lesserKnown;
  if (verified !== undefined) filter.verified = verified;

  return filter;
}

/** Composable state/city/category filtering (PRD §15). */
export async function listDestinations(query, { includeUnpublished = false } = {}) {
  const { page, limit, sort, ...filters } = query;
  const refs = await resolveFilterRefs(filters);

  // A filter naming something that does not exist yields no results — not an
  // unfiltered list, which would silently ignore the user's filter.
  if (refs.stateId === null || refs.cityId === null || refs.categoryId === null) {
    return {
      data: [],
      meta: { page, limit, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
    };
  }

  const filter = buildFilter({ ...filters, ...refs }, includeUnpublished);

  const result = await paginate(Destination, filter, {
    page,
    limit,
    sort: resolveSort(sort),
    select: DESTINATION_CARD_FIELDS,
    populate: DESTINATION_REFS,
  });

  return { ...result, data: toCardImages(result.data) };
}

/**
 * Full detail lookup by the public URL path.
 *
 * Matches on the whole state/city/slug triple rather than the slug alone, so a
 * destination cannot be reached through a URL naming the wrong city.
 */
export async function getDestinationByPath(
  stateSlug,
  citySlug,
  destinationSlug,
  { includeUnpublished = false } = {},
) {
  const [state, city] = await Promise.all([
    State.findOne({ slug: stateSlug }).select('_id').lean(),
    City.findOne({ slug: citySlug }).select('_id').lean(),
  ]);

  if (!state || !city) throw new NotFoundError('Destination not found');

  const filter = { slug: destinationSlug, city: city._id, state: state._id };
  if (!includeUnpublished) filter.published = true;

  const destination = await Destination.findOne(filter)
    .populate(DESTINATION_REFS)
    .populate({
      path: 'nearbyAttractions',
      // Unpublished destinations must never surface through another
      // destination's nearby list.
      match: includeUnpublished ? {} : { published: true },
      select: DESTINATION_CARD_FIELDS,
      populate: DESTINATION_REFS,
    });

  if (!destination) throw new NotFoundError('Destination not found');
  return destination;
}

/**
 * Lookup by id for the admin edit form. Unlike the public path lookup this
 * returns drafts, and populates nearby links regardless of their publication
 * state so an admin can see and manage what is actually linked.
 */
export async function getDestinationById(id) {
  const destination = await Destination.findById(id)
    .populate(DESTINATION_REFS)
    .populate({ path: 'nearbyAttractions', select: 'name slug published' });

  if (!destination) throw new NotFoundError('Destination not found');
  return destination;
}

/** Fire-and-forget view counter. Never blocks or fails the request. */
export function recordView(destinationId) {
  Destination.updateOne({ _id: destinationId }, { $inc: { viewCount: 1 } }).catch(() => {});
}

/**
 * Nearby attractions, with a three-step fallback (ARCHITECTURE.md R-8).
 *
 * 1. Curated `nearbyAttractions`, published only.
 * 2. Geospatial `$near` within 25 km, when the destination has coordinates.
 * 3. Other published destinations in the same city.
 *
 * The section is therefore never empty unless the city genuinely has nothing
 * else in it.
 */
export async function getNearby(destinationId, limit = 6) {
  const destination = await Destination.findById(destinationId)
    .select('city coordinates nearbyAttractions')
    .lean();

  if (!destination) throw new NotFoundError('Destination not found');

  const project = {
    select: DESTINATION_CARD_FIELDS,
    populate: DESTINATION_REFS,
  };

  if (destination.nearbyAttractions?.length) {
    const curated = await Destination.find({
      _id: { $in: destination.nearbyAttractions },
      published: true,
    })
      .select(project.select)
      .populate(project.populate)
      .limit(limit)
      .lean();

    if (curated.length > 0) return { data: toCardImages(curated), strategy: 'curated' };
  }

  if (destination.coordinates) {
    const near = await Destination.find({
      _id: { $ne: destination._id },
      published: true,
      coordinates: {
        $near: { $geometry: destination.coordinates, $maxDistance: NEARBY_RADIUS_METRES },
      },
    })
      .select(project.select)
      .populate(project.populate)
      .limit(limit)
      .lean();

    if (near.length > 0) return { data: toCardImages(near), strategy: 'geo' };
  }

  const sameCity = await Destination.find({
    _id: { $ne: destination._id },
    city: destination.city,
    published: true,
  })
    .select(project.select)
    .populate(project.populate)
    .limit(limit)
    .lean();

  return { data: toCardImages(sameCity), strategy: 'same-city' };
}

/* ------------------------------------------------------------------ Admin */

/** Verifies that every referenced entity exists before writing. */
async function assertRefsExist({ city, category }) {
  if (city) {
    const exists = await City.exists({ _id: city });
    if (!exists) throw new BadRequestError('Referenced city does not exist');
  }
  if (category) {
    const exists = await Category.exists({ _id: category });
    if (!exists) throw new BadRequestError('Referenced category does not exist');
  }
}

/** Derives a slug that is unique within the destination's city. */
async function deriveSlug(name, cityId, excludeId) {
  const base = slugify(name);
  if (!base) throw new BadRequestError('Could not derive a slug from that name');

  return uniqueSlug(base, async (candidate) => {
    const filter = { slug: candidate, city: cityId };
    if (excludeId) filter._id = { $ne: excludeId };
    return Boolean(await Destination.exists(filter));
  });
}

export async function createDestination(payload) {
  await assertRefsExist(payload);

  const destination = new Destination({
    ...payload,
    slug: payload.slug ?? (await deriveSlug(payload.name, payload.city)),
  });

  await destination.save();
  await Destination.recomputeRelatedCounts(destination);

  return destination.populate(DESTINATION_REFS);
}

export async function updateDestination(id, payload) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  await assertRefsExist(payload);

  // Counts for the OLD refs must be repaired too when a destination moves.
  const previous = {
    state: destination.state,
    city: destination.city,
    category: destination.category,
  };

  Object.assign(destination, payload);

  // Renaming or moving requires re-deriving the slug, since uniqueness is
  // scoped to the city.
  if (payload.name && !payload.slug) {
    destination.slug = await deriveSlug(payload.name, destination.city, destination._id);
  }

  await destination.save();

  await Destination.recomputeRelatedCounts(previous);
  await Destination.recomputeRelatedCounts(destination);

  return destination.populate(DESTINATION_REFS);
}

/**
 * Deletes a destination and detaches it from every other destination's nearby
 * list, so no dangling reference is left behind (PRD §18).
 */
export async function deleteDestination(id) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  const detached = await Destination.detachFromNearby(destination._id);
  await destination.deleteOne();
  await Destination.recomputeRelatedCounts(destination);

  return { detachedFrom: detached };
}

export async function setVerified(id, verified, userId) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  destination.verified = verified;
  destination.verifiedBy = verified ? userId : null;
  destination.verifiedAt = verified ? new Date() : null;
  await destination.save();

  return destination.populate(DESTINATION_REFS);
}

export async function setPublished(id, published) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  destination.published = published;
  await destination.save();
  // Publication state changes the public counts.
  await Destination.recomputeRelatedCounts(destination);

  return destination.populate(DESTINATION_REFS);
}

export async function addImage(id, image) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  // Only one image can be primary.
  if (image.isPrimary) {
    destination.images.forEach((existing) => {
      existing.isPrimary = false;
    });
  } else if (destination.images.length === 0) {
    image.isPrimary = true;
  }

  destination.images.push(image);
  await destination.save();

  return destination;
}

export async function removeImage(id, imageId) {
  const destination = await Destination.findById(id);
  if (!destination) throw new NotFoundError('Destination not found');

  const image = destination.images.id(imageId);
  if (!image) throw new NotFoundError('Image not found');

  const wasPrimary = image.isPrimary;
  image.deleteOne();

  // Never leave a gallery without a primary image.
  if (wasPrimary && destination.images.length > 0) {
    destination.images[0].isPrimary = true;
  }

  await destination.save();
  return destination;
}
