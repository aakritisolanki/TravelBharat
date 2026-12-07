import env from './env';

/** Pagination metadata, mirroring `buildMeta` in the API. */
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

interface SuccessEnvelope<T> {
  success: true;
  data: T;
  message: string;
  meta?: PageMeta;
}

interface ErrorEnvelope {
  success: false;
  message: string;
  details?: unknown;
}

export interface ApiResult<T> {
  data: T;
  meta?: PageMeta;
  message: string;
}

/**
 * Thrown for any non-2xx response or unreachable API. Carries the HTTP status
 * so route segments can decide between `notFound()` and an error boundary.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  /** Plain object; serialized as JSON. */
  body?: unknown;
  /** Query params. `undefined`, `null` and `''` entries are dropped. */
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Seconds. Maps to Next's time-based revalidation for this request. */
  revalidate?: number | false;
}

function buildUrl(path: string, query?: ApiFetchOptions['query']): string {
  // On the server we use the private base; in the browser, the public one.
  const base = typeof window === 'undefined' ? env.apiBaseUrl : env.publicApiBaseUrl;
  const url = new URL(`${base}${path.startsWith('/') ? path : `/${path}`}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Calls the TravelBharat API and unwraps the standard response envelope.
 *
 * Always throws `ApiError` on failure — including network faults — so callers
 * never have to distinguish "API returned an error" from "API was unreachable".
 */
export async function apiFetch<T>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<ApiResult<T>> {
  const { body, query, revalidate, headers, ...init } = options;
  const url = buildUrl(path, query);

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // Next 15+ does not cache fetches by default; caching is opt-in per call.
      ...(revalidate === undefined ? {} : { next: { revalidate: revalidate || 0 } }),
    });
  } catch (cause) {
    throw new ApiError('Unable to reach the TravelBharat API', 503, cause);
  }

  // 204 has no body.
  if (response.status === 204) {
    return { data: undefined as T, message: 'Success' };
  }

  let payload: SuccessEnvelope<T> | ErrorEnvelope;
  try {
    payload = (await response.json()) as SuccessEnvelope<T> | ErrorEnvelope;
  } catch {
    throw new ApiError('The API returned an unreadable response', response.status);
  }

  if (!response.ok || payload.success === false) {
    const message = 'message' in payload && payload.message ? payload.message : 'Request failed';
    const details = 'details' in payload ? payload.details : undefined;
    throw new ApiError(message, response.status, details);
  }

  return { data: payload.data, meta: payload.meta, message: payload.message };
}

export default apiFetch;
