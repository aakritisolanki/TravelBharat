import * as searchService from '../services/search.service.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const search = asyncHandler(async (req, res) => {
  const { results, meta, query } = await searchService.search(req.validated.query);

  const total =
    results.destinations.length +
    results.cities.length +
    results.states.length +
    results.categories.length;

  return sendSuccess(res, {
    data: results,
    meta: { ...meta, query },
    // The message carries the empty state, so the client does not have to
    // construct that copy itself.
    message: total === 0 ? `No results found for "${query}"` : 'Search results retrieved',
  });
});

export const publicStats = asyncHandler(async (_req, res) => {
  const data = await searchService.getStats();
  return sendSuccess(res, { data, message: 'Statistics retrieved successfully' });
});

export const adminStats = asyncHandler(async (_req, res) => {
  const data = await searchService.getStats({ includeAdminMetrics: true });
  return sendSuccess(res, { data, message: 'Dashboard statistics retrieved successfully' });
});
