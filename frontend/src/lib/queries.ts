import { apiFetch, type ApiResult } from './api';
import type {
  Category,
  CityDetail,
  CitySummary,
  DestinationCard,
  DestinationDetail,
  NearbyStrategy,
  PublicStats,
  SearchResults,
  StateDetail,
  StateSummary,
} from '@/types/api';

/**
 * Typed data access for server components.
 *
 * Every call sets an explicit `revalidate`, because Next 15+ does not cache
 * fetches by default. The values reflect how often each thing actually
 * changes: reference data (states, categories) is near-immutable, destination
 * content changes when an admin edits it, and search is per-query so it is
 * never cached.
 */

/** Reference data: changes only when an admin edits it. */
const REVALIDATE_REFERENCE = 3600;
/** Content listings and detail pages. */
const REVALIDATE_CONTENT = 900;

export function getStats(): Promise<ApiResult<PublicStats>> {
  return apiFetch<PublicStats>('/stats', { revalidate: REVALIDATE_REFERENCE });
}

export function getStates(
  query: { type?: string; region?: string; featured?: boolean; page?: number; limit?: number } = {},
): Promise<ApiResult<StateSummary[]>> {
  return apiFetch<StateSummary[]>('/states', {
    query: {
      ...query,
      featured: query.featured === undefined ? undefined : String(query.featured),
    },
    revalidate: REVALIDATE_REFERENCE,
  });
}

export function getState(
  slug: string,
): Promise<
  ApiResult<{ state: StateDetail; cities: CitySummary[]; destinations: DestinationCard[] }>
> {
  return apiFetch(`/states/${slug}`, { revalidate: REVALIDATE_CONTENT });
}

export function getCities(
  query: { state?: string; featured?: boolean; page?: number; limit?: number } = {},
): Promise<ApiResult<CitySummary[]>> {
  return apiFetch<CitySummary[]>('/cities', {
    query: {
      ...query,
      featured: query.featured === undefined ? undefined : String(query.featured),
    },
    revalidate: REVALIDATE_REFERENCE,
  });
}

export function getCity(
  stateSlug: string,
  citySlug: string,
): Promise<ApiResult<{ city: CityDetail; destinations: DestinationCard[] }>> {
  return apiFetch(`/cities/${stateSlug}/${citySlug}`, { revalidate: REVALIDATE_CONTENT });
}

export function getCategories(): Promise<ApiResult<Category[]>> {
  return apiFetch<Category[]>('/categories', { revalidate: REVALIDATE_REFERENCE });
}

export function getCategory(
  slug: string,
  query: { page?: number; limit?: number } = {},
): Promise<ApiResult<{ category: Category; destinations: DestinationCard[] }>> {
  return apiFetch(`/categories/${slug}`, { query, revalidate: REVALIDATE_CONTENT });
}

export interface DestinationQuery {
  state?: string;
  city?: string;
  category?: string;
  featured?: boolean;
  lesserKnown?: boolean;
  sort?: 'name' | 'name-desc' | 'popular' | 'newest';
  page?: number;
  limit?: number;
}

export function getDestinations(
  query: DestinationQuery = {},
): Promise<ApiResult<DestinationCard[]>> {
  return apiFetch<DestinationCard[]>('/destinations', {
    query: {
      ...query,
      featured: query.featured === undefined ? undefined : String(query.featured),
      lesserKnown: query.lesserKnown === undefined ? undefined : String(query.lesserKnown),
    },
    revalidate: REVALIDATE_CONTENT,
  });
}

export function getDestination(
  stateSlug: string,
  citySlug: string,
  slug: string,
): Promise<ApiResult<DestinationDetail>> {
  return apiFetch<DestinationDetail>(`/destinations/${stateSlug}/${citySlug}/${slug}`, {
    revalidate: REVALIDATE_CONTENT,
  });
}

export function getNearby(
  id: string,
  limit = 6,
): Promise<ApiResult<DestinationCard[]> & { meta?: { strategy?: NearbyStrategy } }> {
  return apiFetch<DestinationCard[]>(`/destinations/${id}/nearby`, {
    query: { limit },
    revalidate: REVALIDATE_CONTENT,
  }) as Promise<ApiResult<DestinationCard[]> & { meta?: { strategy?: NearbyStrategy } }>;
}

export function search(query: {
  q: string;
  type?: string;
  page?: number;
  limit?: number;
}): Promise<ApiResult<SearchResults>> {
  // Never cached: results are per-query and users expect them to be current.
  return apiFetch<SearchResults>('/search', { query, revalidate: false });
}
