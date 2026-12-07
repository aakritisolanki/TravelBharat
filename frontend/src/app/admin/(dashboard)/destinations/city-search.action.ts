'use server';

import { adminFetch } from '@/lib/admin-api';

export interface CityOption {
  _id: string;
  name: string;
  state: { name: string };
}

/**
 * Looks up cities by name for the destination form's city picker.
 *
 * A server action rather than a route handler because `adminFetch` reads the
 * session cookie on the server and attaches the bearer token — the browser
 * never holds the admin token, and this keeps it that way.
 *
 * The catalogue holds 948 cities and the API caps a page at 60, so the form
 * cannot simply list them: five states have more cities than fit in one page,
 * Maharashtra alone has 129. Searching is the only way to reach most of them.
 */
export async function searchCities(term: string): Promise<CityOption[]> {
  const search = term.trim();
  if (!search) return [];

  try {
    const { data } = await adminFetch<CityOption[]>('/admin/cities', {
      // 20 is a usable shortlist. The point is to narrow, not to page.
      query: { search, limit: 20 },
    });
    return data;
  } catch {
    // A failed lookup must not break the form; the field keeps its current
    // value and the operator can retry.
    return [];
  }
}
