import { NotFoundError } from '../utils/AppError.js';

/**
 * Catches any request that matched no route and hands it to the centralised
 * error handler, so unknown paths return the same JSON envelope as everything
 * else rather than Express's default HTML page.
 */
export function notFound(req, _res, next) {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
}

export default notFound;
