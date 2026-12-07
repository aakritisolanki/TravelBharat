import { State, City, Category, Destination } from '../models/index.js';
import { NotFoundError, ConflictError, BadRequestError } from '../utils/AppError.js';
import { slugify, uniqueSlug } from '../utils/slugify.js';
import { escapeRegex } from '../utils/escapeRegex.js';
import {
  paginate,
  toCardImages,
  STATE_CARD_FIELDS,
  CITY_CARD_FIELDS,
  DESTINATION_CARD_FIELDS,
  DESTINATION_REFS,
} from './query.helpers.js';

/**
 * States, cities and categories.
 *
 * These three share one module because they are the same shape of problem —
 * slug-addressed reference data whose deletes must be guarded — and splitting
 * them would mean three near-identical files.
 *
 * THE DELETE RULE (PRD §18, ARCHITECTURE.md §2)
 * MongoDB does not enforce foreign keys, so every destructive operation calls
 * the model's `countDependents()` first and refuses with 409 Conflict when
 * anything still references the record. That check is the only thing standing
 * between an admin click and an orphaned city.
 */

/* ------------------------------------------------------------------ States */

export async function listStates(query, { includeUnpublished = false } = {}) {
  const { page, limit, type, region, featured } = query;

  const filter = {};
  if (!includeUnpublished) filter.published = true;
  if (type) filter.type = type;
  if (region) filter.region = region;
  if (featured !== undefined) filter.featured = featured;

  return paginate(State, filter, {
    page,
    limit,
    sort: { name: 1 },
    select: STATE_CARD_FIELDS,
  });
}

/** State detail, with its cities and a sample of destinations for the page. */
export async function getStateBySlug(slug, { includeUnpublished = false } = {}) {
  const filter = { slug };
  if (!includeUnpublished) filter.published = true;

  const state = await State.findOne(filter);
  if (!state) throw new NotFoundError('State not found');

  const cityFilter = { state: state._id };
  const destinationFilter = { state: state._id };
  if (!includeUnpublished) {
    cityFilter.published = true;
    destinationFilter.published = true;
  }

  const [cities, destinations] = await Promise.all([
    City.find(cityFilter).select(CITY_CARD_FIELDS).sort({ name: 1 }).lean(),
    Destination.find(destinationFilter)
      .select(DESTINATION_CARD_FIELDS)
      .populate(DESTINATION_REFS)
      .sort({ featured: -1, name: 1 })
      .limit(12)
      .lean(),
  ]);

  return { state, cities, destinations: toCardImages(destinations) };
}

export async function createState(payload) {
  const slug = payload.slug ?? (await deriveUniqueSlug(State, payload.name));
  return State.create({ ...payload, slug });
}

export async function updateState(id, payload) {
  const state = await State.findById(id);
  if (!state) throw new NotFoundError('State not found');

  Object.assign(state, payload);
  if (payload.name && !payload.slug) {
    state.slug = await deriveUniqueSlug(State, payload.name, state._id);
  }

  await state.save();
  return state;
}

export async function deleteState(id) {
  const state = await State.findById(id);
  if (!state) throw new NotFoundError('State not found');

  const dependents = await State.countDependents(state._id);
  if (dependents.total > 0) {
    throw new ConflictError(
      `Cannot delete "${state.name}" — it still has ${dependents.cities} city/cities and ${dependents.destinations} destination(s). Move or delete those first.`,
      dependents,
    );
  }

  await state.deleteOne();
  return { deleted: true };
}

/* ------------------------------------------------------------------ Cities */

export async function listCities(query, { includeUnpublished = false } = {}) {
  const { page, limit, state, featured, search } = query;

  const filter = {};
  if (!includeUnpublished) filter.published = true;
  if (featured !== undefined) filter.featured = featured;

  /**
   * Name search, so a city can be found among hundreds without paging.
   *
   * The catalogue holds 948 cities across 36 states and five states have more
   * than the 60-record page cap — Maharashtra alone has 129 — so an admin
   * picker that lists a page of cities cannot reach most of them.
   *
   * Anchored to the start of the name and regex-escaped. Escaping is what stops
   * a caller passing `.*` or a catastrophically backtracking pattern; anchoring
   * lets the index on `name` do the work instead of scanning every document.
   */
  if (search) {
    filter.name = new RegExp(`^${escapeRegex(search)}`, 'i');
  }

  if (state) {
    const stateDoc = await State.findOne({ slug: state }).select('_id').lean();
    if (!stateDoc) {
      return {
        data: [],
        meta: { page, limit, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
      };
    }
    filter.state = stateDoc._id;
  }

  return paginate(City, filter, {
    page,
    limit,
    sort: { name: 1 },
    select: CITY_CARD_FIELDS,
    populate: [{ path: 'state', select: 'name slug' }],
  });
}

/**
 * City detail. Addressed by state + city slug because city slugs are only
 * unique within a state.
 */
export async function getCityBySlug(stateSlug, citySlug, { includeUnpublished = false } = {}) {
  const state = await State.findOne({ slug: stateSlug }).select('_id name slug').lean();
  if (!state) throw new NotFoundError('City not found');

  const filter = { slug: citySlug, state: state._id };
  if (!includeUnpublished) filter.published = true;

  const city = await City.findOne(filter).populate({ path: 'state', select: 'name slug type' });
  if (!city) throw new NotFoundError('City not found');

  const destinationFilter = { city: city._id };
  if (!includeUnpublished) destinationFilter.published = true;

  const destinations = await Destination.find(destinationFilter)
    .select(DESTINATION_CARD_FIELDS)
    .populate(DESTINATION_REFS)
    .sort({ featured: -1, name: 1 })
    .lean();

  return { city, destinations: toCardImages(destinations) };
}

export async function createCity(payload) {
  const state = await State.exists({ _id: payload.state });
  if (!state) throw new BadRequestError('Referenced state does not exist');

  const slug =
    payload.slug ?? (await deriveUniqueSlug(City, payload.name, null, { state: payload.state }));

  return City.create({ ...payload, slug });
}

export async function updateCity(id, payload) {
  const city = await City.findById(id);
  if (!city) throw new NotFoundError('City not found');

  if (payload.state) {
    const exists = await State.exists({ _id: payload.state });
    if (!exists) throw new BadRequestError('Referenced state does not exist');
  }

  const previousState = city.state;
  Object.assign(city, payload);

  if (payload.name && !payload.slug) {
    city.slug = await deriveUniqueSlug(City, payload.name, city._id, { state: city.state });
  }

  await city.save();

  // Moving a city between states changes both states' destination totals, so
  // every destination in it must follow.
  if (payload.state && String(previousState) !== String(city.state)) {
    await Destination.updateMany({ city: city._id }, { $set: { state: city.state } });
    await State.recomputeCounts(previousState);
  }

  await State.recomputeCounts(city.state);
  return city;
}

export async function deleteCity(id) {
  const city = await City.findById(id);
  if (!city) throw new NotFoundError('City not found');

  const dependents = await City.countDependents(city._id);
  if (dependents.total > 0) {
    throw new ConflictError(
      `Cannot delete "${city.name}" — it still has ${dependents.destinations} destination(s). Move or delete those first.`,
      dependents,
    );
  }

  const stateId = city.state;
  await city.deleteOne();
  await State.recomputeCounts(stateId);

  return { deleted: true };
}

/* -------------------------------------------------------------- Categories */

export async function listCategories({ includeInactive = false } = {}) {
  const filter = includeInactive ? {} : { isActive: true };
  return Category.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
}

export async function getCategoryBySlug(slug, query, { includeInactive = false } = {}) {
  const filter = { slug };
  if (!includeInactive) filter.isActive = true;

  const category = await Category.findOne(filter);
  if (!category) throw new NotFoundError('Category not found');

  const result = await paginate(
    Destination,
    { category: category._id, published: true },
    {
      page: query.page,
      limit: query.limit,
      sort: { featured: -1, name: 1 },
      select: DESTINATION_CARD_FIELDS,
      populate: DESTINATION_REFS,
    },
  );

  return { category, destinations: toCardImages(result.data), meta: result.meta };
}

export async function createCategory(payload) {
  const slug = payload.slug ?? (await deriveUniqueSlug(Category, payload.name));
  return Category.create({ ...payload, slug });
}

export async function updateCategory(id, payload) {
  const category = await Category.findById(id);
  if (!category) throw new NotFoundError('Category not found');

  Object.assign(category, payload);
  if (payload.name && !payload.slug) {
    category.slug = await deriveUniqueSlug(Category, payload.name, category._id);
  }

  await category.save();
  return category;
}

/**
 * Categories are DISABLED, never hard-deleted, while destinations reference
 * them (PRD §18). Deactivating keeps existing destinations valid and simply
 * removes the category from public listings.
 */
export async function setCategoryActive(id, isActive) {
  const category = await Category.findById(id);
  if (!category) throw new NotFoundError('Category not found');

  if (!isActive) {
    const { destinations } = await Category.countDependents(category._id);
    if (destinations > 0) {
      // Not an error — just report it so the admin UI can warn.
      category.isActive = false;
      await category.save();
      return { category, affectedDestinations: destinations };
    }
  }

  category.isActive = isActive;
  await category.save();
  return { category, affectedDestinations: 0 };
}

export async function deleteCategory(id) {
  const category = await Category.findById(id);
  if (!category) throw new NotFoundError('Category not found');

  const dependents = await Category.countDependents(category._id);
  if (dependents.destinations > 0) {
    throw new ConflictError(
      `Cannot delete "${category.name}" — ${dependents.destinations} destination(s) use it. Disable it instead, or reassign those destinations first.`,
      dependents,
    );
  }

  await category.deleteOne();
  return { deleted: true };
}

/* ------------------------------------------------------------------ Shared */

/**
 * Derives a slug unique within an optional scope.
 * @param {import('mongoose').Model} model
 * @param {string} name
 * @param {*} [excludeId]  Ignore this record when checking (for updates).
 * @param {object} [scope] Extra filter, e.g. `{ state }` for city slugs.
 */
async function deriveUniqueSlug(model, name, excludeId = null, scope = {}) {
  const base = slugify(name);
  if (!base) throw new BadRequestError('Could not derive a slug from that name');

  return uniqueSlug(base, async (candidate) => {
    const filter = { ...scope, slug: candidate };
    if (excludeId) filter._id = { $ne: excludeId };
    return Boolean(await model.exists(filter));
  });
}
