/**
 * Types mirroring the TravelBharat API contract (ARCHITECTURE.md §5).
 *
 * Hand-written rather than generated: the two apps deploy separately, and an
 * explicit contract here is what makes drift between them a compile error
 * instead of a runtime surprise.
 */

export interface ApiImage {
  _id?: string;
  url: string;
  alt: string;
  caption?: string;
  /** Attribution line — must be displayed wherever the image appears. */
  credit?: string;
  /** Link to the original file page. Required by CC BY-SA. */
  sourceUrl?: string;
  isPrimary?: boolean;
}

/** GeoJSON Point as stored: [longitude, latitude]. */
export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number];
}

export interface CategoryRef {
  _id: string;
  name: string;
  slug: string;
  icon?: string;
  colorAccent?: string;
}

export interface Category extends CategoryRef {
  description?: string;
  destinationCount: number;
  isActive: boolean;
  sortOrder: number;
}

export interface StateRef {
  _id: string;
  name: string;
  slug: string;
  type?: 'state' | 'union-territory';
}

export type Region = 'north' | 'south' | 'east' | 'west' | 'northeast' | 'central';

export interface StateSummary extends StateRef {
  type: 'state' | 'union-territory';
  region: Region;
  capital?: string;
  shortDescription?: string;
  heroImage?: ApiImage;
  cityCount: number;
  destinationCount: number;
  featured: boolean;
}

export interface StateDetail extends StateSummary {
  description?: string;
  bestTimeToVisit?: string;
  languages?: string[];
}

export interface CityRef {
  _id: string;
  name: string;
  slug: string;
}

export interface CitySummary extends CityRef {
  state: StateRef;
  shortDescription?: string;
  heroImage?: ApiImage;
  coordinates?: GeoPoint;
  destinationCount: number;
  featured: boolean;
}

export interface CityDetail extends CitySummary {
  description?: string;
}

export interface DestinationCard {
  _id: string;
  name: string;
  slug: string;
  shortDescription: string;
  state: StateRef;
  city: CityRef;
  category: CategoryRef;
  /** List endpoints return only the primary image. */
  images: ApiImage[];
  coordinates?: GeoPoint;
  featured: boolean;
  lesserKnown: boolean;
  verified: boolean;
  /**
   * Always true on public endpoints, which filter drafts out server-side.
   * Meaningful only on the admin endpoints, where drafts are returned.
   */
  published: boolean;
}

export interface DestinationDetail extends DestinationCard {
  description: string;
  historicalSignificance?: string;
  bestTimeToVisit?: { months?: string[]; note?: string };
  entryFee?: { indian?: string | null; foreign?: string | null; note?: string | null };
  timings?: {
    open?: string | null;
    close?: string | null;
    closedOn?: string[];
    note?: string | null;
  };
  location?: string;
  tags?: string[];
  sources?: { label: string; url?: string }[];
  nearbyAttractions?: DestinationCard[];
  updatedAt?: string;
}

export interface PublicStats {
  states: number;
  unionTerritories: number;
  cities: number;
  categories: number;
  destinations: number;
}

export interface SearchResults {
  destinations: DestinationCard[];
  cities: CitySummary[];
  states: StateSummary[];
  categories: Category[];
}

/** Which strategy the API used to build the nearby list (ARCHITECTURE.md R-8). */
export type NearbyStrategy = 'curated' | 'geo' | 'same-city';

/** Builds the canonical public URL for a destination (PRD §21). */
export function destinationHref(destination: {
  slug: string;
  state: { slug: string };
  city: { slug: string };
}): string {
  return `/india/${destination.state.slug}/${destination.city.slug}/${destination.slug}`;
}

export function stateHref(state: { slug: string }): string {
  return `/india/${state.slug}`;
}

export function cityHref(city: { slug: string; state: { slug: string } }): string {
  return `/india/${city.state.slug}/${city.slug}`;
}
