import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { User, State, City, Category, Destination } from '../src/models/index.js';
import { connectTestDb, buildIndexes, clearCollections, dropTestDb } from './setup/testDb.js';
import { createFixtures } from './helpers/fixtures.js';

const app = createApp();
let fx;

beforeAll(async () => {
  await connectTestDb();
  await buildIndexes([User, State, City, Category, Destination]);
}, 30_000);

afterAll(async () => {
  await dropTestDb();
});

beforeEach(async () => {
  await clearCollections();
  fx = await createFixtures();
});

/* ------------------------------------------------------------------ Shape */

describe('response envelope', () => {
  it('wraps success responses consistently', async () => {
    const res = await request(app).get('/api/v1/states');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, message: expect.any(String) });
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toMatchObject({
      page: 1,
      limit: expect.any(Number),
      total: expect.any(Number),
      totalPages: expect.any(Number),
    });
  });

  it('wraps errors without leaking internals', async () => {
    const res = await request(app).get('/api/v1/states/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, message: 'State not found' });
    expect(res.body.stack).toBeUndefined();
    expect(res.body.data).toBeUndefined();
  });
});

/* ----------------------------------------------------------------- States */

describe('GET /states', () => {
  it('lists published states with cached counts', async () => {
    const res = await request(app).get('/api/v1/states');

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    const rajasthan = res.body.data.find((s) => s.slug === 'rajasthan');
    expect(rajasthan).toMatchObject({ cityCount: 1, destinationCount: 2, type: 'state' });
  });

  it('filters by type', async () => {
    const res = await request(app).get('/api/v1/states?type=union-territory');
    expect(res.body.data.map((s) => s.slug)).toEqual(['delhi']);
  });

  it('filters by region', async () => {
    const res = await request(app).get('/api/v1/states?region=south');
    expect(res.body.data.map((s) => s.slug)).toEqual(['kerala']);
  });

  it('filters by featured', async () => {
    const res = await request(app).get('/api/v1/states?featured=true');
    expect(res.body.data.map((s) => s.slug)).toEqual(['rajasthan']);
  });

  it('paginates', async () => {
    const res = await request(app).get('/api/v1/states?page=2&limit=2');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toMatchObject({ page: 2, totalPages: 2, hasPrevPage: true, hasNextPage: false });
  });

  it('rejects an unknown query parameter', async () => {
    const res = await request(app).get('/api/v1/states?bogus=1');
    expect(res.status).toBe(422);
  });

  it('rejects an invalid region rather than ignoring it', async () => {
    const res = await request(app).get('/api/v1/states?region=atlantis');
    expect(res.status).toBe(422);
  });
});

describe('GET /states/:slug', () => {
  it('returns the state with its cities and destinations', async () => {
    const res = await request(app).get('/api/v1/states/rajasthan');

    expect(res.status).toBe(200);
    expect(res.body.data.state.name).toBe('Rajasthan');
    expect(res.body.data.cities.map((c) => c.slug)).toEqual(['jaipur']);
    // The unpublished Nahargarh Fort must not appear.
    expect(res.body.data.destinations.map((d) => d.slug).sort()).toEqual([
      'amer-fort',
      'hawa-mahal',
    ]);
  });

  it('404s for an unknown slug', async () => {
    const res = await request(app).get('/api/v1/states/narnia');
    expect(res.status).toBe(404);
  });

  it('422s for a malformed slug', async () => {
    const res = await request(app).get('/api/v1/states/Not_A_Slug');
    expect(res.status).toBe(422);
  });
});

/* ----------------------------------------------------------------- Cities */

describe('cities', () => {
  it('lists cities scoped by state slug', async () => {
    const res = await request(app).get('/api/v1/cities?state=rajasthan');
    expect(res.body.data.map((c) => c.slug)).toEqual(['jaipur']);
  });

  it('returns an empty list for a state that does not exist', async () => {
    const res = await request(app).get('/api/v1/cities?state=narnia');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });

  /**
   * The catalogue holds 948 cities and the page cap is 60, so five states
   * cannot be fully listed. Search is what makes a city reachable at all.
   */
  describe('search filter', () => {
    it('finds a city by a name prefix', async () => {
      const res = await request(app).get('/api/v1/cities?search=Jai');
      expect(res.status).toBe(200);
      expect(res.body.data.map((c) => c.slug)).toContain('jaipur');
    });

    it('is case-insensitive', async () => {
      const res = await request(app).get('/api/v1/cities?search=jAiPuR');
      expect(res.body.data.map((c) => c.slug)).toContain('jaipur');
    });

    it('anchors to the start of the name rather than matching anywhere', async () => {
      // "aipur" is a substring of Jaipur but not a prefix; an unanchored regex
      // would match it and scan the whole collection to do so.
      const res = await request(app).get('/api/v1/cities?search=aipur');
      expect(res.body.data).toEqual([]);
    });

    it('combines with the state filter', async () => {
      const res = await request(app).get('/api/v1/cities?state=rajasthan&search=Jai');
      expect(res.body.data.map((c) => c.slug)).toEqual(['jaipur']);
    });

    it('returns an empty list rather than everything for no match', async () => {
      const res = await request(app).get('/api/v1/cities?search=Zzzzz');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('treats regex metacharacters as literal text', async () => {
      // Unescaped, ".*" would match every city and defeat the filter entirely.
      const res = await request(app).get('/api/v1/cities?search=.*');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });

    it('does not crash on an unbalanced bracket', async () => {
      const res = await request(app).get('/api/v1/cities?search=%5B');
      expect(res.status).toBe(200);
    });

    it('rejects a search term beyond the length bound', async () => {
      const res = await request(app).get(`/api/v1/cities?search=${'a'.repeat(101)}`);
      expect(res.status).toBe(422);
    });
  });

  it('returns a city with its published destinations', async () => {
    const res = await request(app).get('/api/v1/cities/rajasthan/jaipur');

    expect(res.status).toBe(200);
    expect(res.body.data.city.name).toBe('Jaipur');
    expect(res.body.data.destinations.map((d) => d.slug).sort()).toEqual([
      'amer-fort',
      'hawa-mahal',
    ]);
  });

  it('404s when the city exists but under a different state', async () => {
    const res = await request(app).get('/api/v1/cities/kerala/jaipur');
    expect(res.status).toBe(404);
  });
});

/* ------------------------------------------------------------- Categories */

describe('categories', () => {
  it('lists only active categories', async () => {
    const res = await request(app).get('/api/v1/categories');
    expect(res.body.data.map((c) => c.slug).sort()).toEqual(['heritage', 'nature']);
  });

  it('404s for a disabled category', async () => {
    const res = await request(app).get('/api/v1/categories/retired');
    expect(res.status).toBe(404);
  });

  it('returns a category with paginated destinations', async () => {
    const res = await request(app).get('/api/v1/categories/heritage');

    expect(res.status).toBe(200);
    expect(res.body.data.category.name).toBe('Heritage');
    expect(res.body.data.destinations.map((d) => d.slug).sort()).toEqual([
      'amer-fort',
      'hawa-mahal',
    ]);
  });
});

/* ----------------------------------------------------------- Destinations */

describe('GET /destinations', () => {
  it('excludes unpublished destinations', async () => {
    const res = await request(app).get('/api/v1/destinations');
    const slugs = res.body.data.map((d) => d.slug);

    expect(slugs).not.toContain('nahargarh-fort');
    expect(slugs.sort()).toEqual(['alappuzha-backwaters', 'amer-fort', 'hawa-mahal']);
  });

  it('returns only the primary image on cards, not the full gallery', async () => {
    const res = await request(app).get('/api/v1/destinations');
    for (const d of res.body.data) expect(d.images.length).toBeLessThanOrEqual(1);
  });

  it('omits heavy fields from card payloads', async () => {
    const res = await request(app).get('/api/v1/destinations');
    expect(res.body.data[0].description).toBeUndefined();
    expect(res.body.data[0].historicalSignificance).toBeUndefined();
  });

  it('composes state + city + category filters', async () => {
    const res = await request(app).get(
      '/api/v1/destinations?state=rajasthan&city=jaipur&category=heritage',
    );
    expect(res.body.data.map((d) => d.slug).sort()).toEqual(['amer-fort', 'hawa-mahal']);
  });

  it('returns nothing when filters do not intersect', async () => {
    const res = await request(app).get('/api/v1/destinations?state=kerala&category=heritage');
    expect(res.body.data).toEqual([]);
  });

  it('returns an empty list — not everything — for a non-existent filter value', async () => {
    const res = await request(app).get('/api/v1/destinations?category=does-not-exist');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('filters by featured and lesserKnown', async () => {
    const featured = await request(app).get('/api/v1/destinations?featured=true');
    expect(featured.body.data.map((d) => d.slug)).toEqual(['amer-fort']);

    const lesser = await request(app).get('/api/v1/destinations?lesserKnown=true');
    expect(lesser.body.data.map((d) => d.slug)).toEqual(['alappuzha-backwaters']);
  });

  it('sorts by name descending', async () => {
    const res = await request(app).get('/api/v1/destinations?sort=name-desc');
    expect(res.body.data[0].slug).toBe('hawa-mahal');
  });

  it('rejects a NoSQL injection attempt in a filter', async () => {
    const res = await request(app).get('/api/v1/destinations?state[$ne]=null');
    expect(res.status).toBe(422);
  });

  it('rejects a limit above the cap', async () => {
    const res = await request(app).get('/api/v1/destinations?limit=1000');
    expect(res.status).toBe(422);
  });
});

describe('GET /destinations/:stateSlug/:citySlug/:slug', () => {
  it('returns full detail with populated references', async () => {
    const res = await request(app).get('/api/v1/destinations/rajasthan/jaipur/amer-fort');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: 'Amer Fort',
      description: expect.any(String),
    });
    expect(res.body.data.state.slug).toBe('rajasthan');
    expect(res.body.data.city.slug).toBe('jaipur');
    expect(res.body.data.category.slug).toBe('heritage');
  });

  it('omits unpublished destinations from the curated nearby list', async () => {
    const res = await request(app).get('/api/v1/destinations/rajasthan/jaipur/amer-fort');

    const nearbySlugs = res.body.data.nearbyAttractions.map((d) => d.slug);
    expect(nearbySlugs).toContain('hawa-mahal');
    // Nahargarh Fort is curated but unpublished — the Phase 3 flagged case.
    expect(nearbySlugs).not.toContain('nahargarh-fort');
  });

  it('404s for an unpublished destination', async () => {
    const res = await request(app).get('/api/v1/destinations/rajasthan/jaipur/nahargarh-fort');
    expect(res.status).toBe(404);
  });

  it('404s when the city in the URL is wrong', async () => {
    const res = await request(app).get('/api/v1/destinations/kerala/kochi/amer-fort');
    expect(res.status).toBe(404);
  });

  it('increments the view counter', async () => {
    await request(app).get('/api/v1/destinations/rajasthan/jaipur/amer-fort');

    // The increment is fire-and-forget, so poll briefly rather than assume.
    let viewCount = 0;
    for (let i = 0; i < 20 && viewCount === 0; i += 1) {
      const doc = await Destination.findById(fx.destinations.amerFort._id)
        .select('viewCount')
        .lean();
      viewCount = doc.viewCount;
      if (viewCount === 0) await new Promise((r) => setTimeout(r, 25));
    }
    expect(viewCount).toBe(1);
  });
});

describe('GET /destinations/:id/nearby', () => {
  it('prefers curated links and reports the strategy', async () => {
    const res = await request(app).get(
      `/api/v1/destinations/${fx.destinations.amerFort._id}/nearby`,
    );

    expect(res.status).toBe(200);
    expect(res.body.meta.strategy).toBe('curated');
    expect(res.body.data.map((d) => d.slug)).toEqual(['hawa-mahal']);
  });

  it('falls back to a geospatial search when there are no curated links', async () => {
    const res = await request(app).get(
      `/api/v1/destinations/${fx.destinations.hawaMahal._id}/nearby`,
    );

    expect(res.status).toBe(200);
    expect(res.body.meta.strategy).toBe('geo');
    expect(res.body.data.map((d) => d.slug)).toEqual(['amer-fort']);
  });

  it('falls back to same-city when there are no coordinates', async () => {
    const res = await request(app).get(
      `/api/v1/destinations/${fx.destinations.backwaters._id}/nearby`,
    );

    expect(res.status).toBe(200);
    expect(res.body.meta.strategy).toBe('same-city');
    expect(res.body.data).toEqual([]);
  });

  it('422s for a malformed id', async () => {
    const res = await request(app).get('/api/v1/destinations/not-an-id/nearby');
    expect(res.status).toBe(422);
  });
});

/* ----------------------------------------------------------------- Search */

describe('GET /search', () => {
  it('finds destinations by name', async () => {
    const res = await request(app).get('/api/v1/search?q=Amer');

    expect(res.status).toBe(200);
    expect(res.body.data.destinations.map((d) => d.slug)).toEqual(['amer-fort']);
  });

  it('finds destinations by tag', async () => {
    const res = await request(app).get('/api/v1/search?q=unesco');
    expect(res.body.data.destinations).toHaveLength(2);
  });

  it('finds cities and states by name prefix', async () => {
    const res = await request(app).get('/api/v1/search?q=Jaipur');
    expect(res.body.data.cities.map((c) => c.slug)).toContain('jaipur');

    const state = await request(app).get('/api/v1/search?q=Raj');
    expect(state.body.data.states.map((s) => s.slug)).toContain('rajasthan');
  });

  it('scopes results by type', async () => {
    const res = await request(app).get('/api/v1/search?q=Jaipur&type=cities');
    expect(res.body.data.cities).toHaveLength(1);
    expect(res.body.data.destinations).toEqual([]);
  });

  it('returns a helpful empty state', async () => {
    const res = await request(app).get('/api/v1/search?q=zzzznothing');

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/no results/i);
    expect(res.body.data.destinations).toEqual([]);
  });

  it('does not crash on regex metacharacters', async () => {
    const res = await request(app).get(`/api/v1/search?q=${encodeURIComponent('a(*)[')}`);
    expect(res.status).toBe(200);
  });

  it('excludes unpublished destinations from results', async () => {
    const res = await request(app).get('/api/v1/search?q=Nahargarh');
    expect(res.body.data.destinations).toEqual([]);
  });

  it('422s when q is missing', async () => {
    const res = await request(app).get('/api/v1/search');
    expect(res.status).toBe(422);
  });
});

/* ------------------------------------------------------------------ Stats */

describe('GET /stats', () => {
  it('returns public counts only', async () => {
    const res = await request(app).get('/api/v1/stats');

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      states: 2,
      unionTerritories: 1,
      cities: 2,
      categories: 2,
      destinations: 3,
    });
    // Moderation metrics must not be exposed publicly.
    expect(res.body.data.unverifiedDestinations).toBeUndefined();
  });
});
