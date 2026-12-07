import { ValidationError } from '../utils/AppError.js';

/**
 * Request validation middleware.
 *
 * Validated output is written to `req.validated`, NOT back onto `req.query`.
 * Express 5 exposes `req.query` as a lazily-parsed getter with no setter, so
 * the common Express 4 pattern of `req.query = parsed` throws at runtime.
 *
 * Controllers must read from `req.validated` — anything still on `req.body` or
 * `req.query` is unvalidated input and must not be trusted.
 *
 * @param {{body?: import('zod').ZodTypeAny, query?: import('zod').ZodTypeAny, params?: import('zod').ZodTypeAny}} schemas
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const validated = {};
    const issues = [];

    for (const source of ['params', 'query', 'body']) {
      const schema = schemas[source];
      if (!schema) continue;

      const result = schema.safeParse(req[source] ?? {});

      if (result.success) {
        validated[source] = result.data;
      } else {
        issues.push(
          ...result.error.issues.map((issue) => ({
            field: [source, ...issue.path].join('.'),
            message: issue.message,
          })),
        );
      }
    }

    if (issues.length > 0) {
      return next(new ValidationError('Validation failed', issues));
    }

    req.validated = validated;
    return next();
  };
}

export default validate;
