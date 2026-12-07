import 'server-only';
import env from './env';
import { ApiError, type PageMeta } from './api';
import { getSessionToken } from './session';

/**
 * Server-side authenticated client for the admin API.
 *
 * Every call runs on the Next server, reads the JWT from the httpOnly cookie
 * and forwards it as a Bearer token. The browser therefore never holds the
 * token, and admin requests cannot be forged from another origin.
 *
 * Admin data is NEVER cached: it includes drafts and moderation state, and a
 * stale dashboard would be actively misleading.
 */

export interface AdminResult<T> {
  data: T;
  meta?: PageMeta & Record<string, unknown>;
  message: string;
}

export interface AdminUser {
  _id: string;
  name: string;
  email: string;
  role: 'admin' | 'editor';
  isActive: boolean;
  lastLoginAt?: string;
}

interface Options extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
}

export async function adminFetch<T>(path: string, options: Options = {}): Promise<AdminResult<T>> {
  const token = await getSessionToken();
  if (!token) throw new ApiError('Not signed in', 401);

  const { body, query, headers, ...init } = options;
  const url = new URL(`${env.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (cause) {
    throw new ApiError('Unable to reach the TravelBharat API', 503, cause);
  }

  if (response.status === 204) return { data: undefined as T, message: 'Success' };

  let payload: { success: boolean; data?: T; message?: string; details?: unknown; meta?: PageMeta };
  try {
    payload = await response.json();
  } catch {
    throw new ApiError('The API returned an unreadable response', response.status);
  }

  if (!response.ok || payload.success === false) {
    throw new ApiError(payload.message ?? 'Request failed', response.status, payload.details);
  }

  return {
    data: payload.data as T,
    meta: payload.meta as AdminResult<T>['meta'],
    message: payload.message ?? 'Success',
  };
}

/**
 * Returns the signed-in admin, or null.
 *
 * Used by the admin layout as the real server-side gate. The proxy check is
 * only a redirect convenience and is assumed bypassable; this is what actually
 * confirms the token still verifies and the account is still active.
 */
export async function getCurrentUser(): Promise<AdminUser | null> {
  try {
    const { data } = await adminFetch<{ user: AdminUser }>('/auth/me');
    return data.user;
  } catch {
    return null;
  }
}

/** Shape of a validation failure returned by the API, for form error display. */
export interface FieldError {
  field: string;
  message: string;
}

export function extractFieldErrors(error: unknown): FieldError[] {
  if (error instanceof ApiError && Array.isArray(error.details)) {
    return (error.details as FieldError[]).filter(
      (detail) => typeof detail?.field === 'string' && typeof detail?.message === 'string',
    );
  }
  return [];
}
