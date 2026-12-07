/**
 * The single place the API response envelope is constructed.
 *
 * Every controller goes through these helpers so the shape documented in
 * ARCHITECTURE.md §3 cannot drift between endpoints.
 */

/**
 * @param {import('express').Response} res
 * @param {object} options
 * @param {*}      [options.data]
 * @param {string} [options.message]
 * @param {number} [options.statusCode=200]
 * @param {object} [options.meta]   Pagination metadata, when the payload is a page.
 */
export function sendSuccess(res, { data = null, message = 'Success', statusCode = 200, meta }) {
  const body = { success: true, data, message };
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
}

/**
 * Errors never carry a `data` key and never carry a stack trace.
 * `details` is only ever populated with our own validation output.
 */
export function sendError(res, { message = 'Something went wrong', statusCode = 500, details }) {
  const body = { success: false, message };
  if (details) body.details = details;
  return res.status(statusCode).json(body);
}

/** Builds the `meta` block for a paginated payload. */
export function buildMeta({ page, limit, total }) {
  return {
    page,
    limit,
    total,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 0,
    hasNextPage: page * limit < total,
    hasPrevPage: page > 1,
  };
}
