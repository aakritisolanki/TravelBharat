import { Destination, State, City, Category } from '../models/index.js';
import { buildMeta } from '../utils/apiResponse.js';
import { toCardImages, DESTINATION_CARD_FIELDS, DESTINATION_REFS } from './query.helpers.js';

/**
 * Global search across destinations, cities and states (PRD §14).
 *
 * Destinations use the weighted `$text` index, so a name match outranks a
 * description match. Cities and states are matched with an anchored,
 * case-insensitive prefix regex — they are small collections where a full text
 * index would add maintenance cost for no gain, and prefix matching is what
 * users expect when typing a place name.
 *
 * The user's term is escaped before it reaches the regex, so a query like
 * "a(" cannot throw, and a pathological pattern cannot be injected.
 */

/** Escapes regex metacharacters in user input. */
function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function searchDestinations(term, page, limit) {
  const filter = { $text: { $search: term }, published: true };

  const [rows, total] = await Promise.all([
    Destination.find(filter, { score: { $meta: 'textScore' } })
      .select(DESTINATION_CARD_FIELDS)
      .populate(DESTINATION_REFS)
      .sort({ score: { $meta: 'textScore' }, name: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Destination.countDocuments(filter),
  ]);

  return { data: toCardImages(rows), total };
}

async function searchCities(pattern, limit) {
  return City.find({ name: pattern, published: true })
    .select('name slug state shortDescription heroImage destinationCount')
    .populate({ path: 'state', select: 'name slug' })
    .sort({ destinationCount: -1, name: 1 })
    .limit(limit)
    .lean();
}

async function searchStates(pattern, limit) {
  return State.find({ name: pattern, published: true })
    .select('name slug type region shortDescription heroImage destinationCount')
    .sort({ destinationCount: -1, name: 1 })
    .limit(limit)
    .lean();
}

async function searchCategories(pattern, limit) {
  return Category.find({ name: pattern, isActive: true })
    .select('name slug icon colorAccent destinationCount')
    .limit(limit)
    .lean();
}

/**
 * @param {{q: string, type?: 'all'|'destinations'|'cities'|'states'|'categories', page: number, limit: number}} query
 */
export async function search({ q, type = 'all', page, limit }) {
  const pattern = new RegExp(`^${escapeRegex(q)}`, 'i');

  if (type === 'destinations') {
    const { data, total } = await searchDestinations(q, page, limit);
    return {
      results: { destinations: data, cities: [], states: [], categories: [] },
      meta: buildMeta({ page, limit, total }),
      query: q,
    };
  }

  if (type !== 'all') {
    const finder = { cities: searchCities, states: searchStates, categories: searchCategories }[
      type
    ];
    const rows = await finder(pattern, limit);
    return {
      results: {
        destinations: [],
        cities: type === 'cities' ? rows : [],
        states: type === 'states' ? rows : [],
        categories: type === 'categories' ? rows : [],
      },
      meta: buildMeta({ page: 1, limit, total: rows.length }),
      query: q,
    };
  }

  // "all" — destinations paginate; the others are a small capped preview so a
  // single request stays cheap.
  const [destinations, cities, states, categories] = await Promise.all([
    searchDestinations(q, page, limit),
    searchCities(pattern, 5),
    searchStates(pattern, 5),
    searchCategories(pattern, 4),
  ]);

  return {
    results: { destinations: destinations.data, cities, states, categories },
    meta: buildMeta({ page, limit, total: destinations.total }),
    query: q,
  };
}

/** Aggregate counts for the homepage and the admin dashboard. */
export async function getStats({ includeAdminMetrics = false } = {}) {
  const [states, unionTerritories, cities, categories, destinations] = await Promise.all([
    State.countDocuments({ published: true, type: 'state' }),
    State.countDocuments({ published: true, type: 'union-territory' }),
    City.countDocuments({ published: true }),
    Category.countDocuments({ isActive: true }),
    Destination.countDocuments({ published: true }),
  ]);

  const stats = { states, unionTerritories, cities, categories, destinations };
  if (!includeAdminMetrics) return stats;

  const [totalDestinations, unpublished, verified, inactiveCategories, users] = await Promise.all([
    Destination.countDocuments(),
    Destination.countDocuments({ published: false }),
    Destination.countDocuments({ verified: true }),
    Category.countDocuments({ isActive: false }),
    Destination.db.model('User').countDocuments({ isActive: true }),
  ]);

  return {
    ...stats,
    totalDestinations,
    publishedDestinations: destinations,
    unpublishedDestinations: unpublished,
    verifiedDestinations: verified,
    unverifiedDestinations: totalDestinations - verified,
    inactiveCategories,
    activeUsers: users,
  };
}
