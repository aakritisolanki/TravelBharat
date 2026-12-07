/**
 * Operational errors — the ones we anticipate and whose messages are safe to
 * send to a client. Anything that is NOT an AppError is treated as an
 * unexpected fault by the error handler and reported as a generic 500.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.isOperational = true;
    if (details) this.details = details;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

/** 400 — malformed request (bad ObjectId, unparseable query). */
export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details) {
    super(message, 400, details);
  }
}

/** 401 — no credentials, or credentials that did not verify. */
export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, 401);
  }
}

/** 403 — authenticated, but not permitted to do this. */
export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action') {
    super(message, 403);
  }
}

/** 404 — resource does not exist (or is unpublished, for public callers). */
export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404);
  }
}

/**
 * 409 — the request is well-formed but conflicts with current state.
 * Used for duplicate slugs and for deletes blocked by dependent records
 * (see ARCHITECTURE.md §2 — referential integrity).
 */
export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details) {
    super(message, 409, details);
  }
}

/** 422 — well-formed request that failed schema validation. */
export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details) {
    super(message, 422, details);
  }
}

export default AppError;
