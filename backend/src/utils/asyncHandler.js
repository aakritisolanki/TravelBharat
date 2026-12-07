/**
 * Wraps an async route handler so a rejected promise is forwarded to
 * `next()` instead of becoming an unhandled rejection.
 *
 * Express 5 forwards rejections from async handlers automatically, but this
 * wrapper is kept because it also covers handlers that return a promise from a
 * non-async function, and it keeps the intent explicit at every call site.
 *
 * @param {(req, res, next) => Promise<unknown>} fn
 * @returns {import('express').RequestHandler}
 */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export default asyncHandler;
