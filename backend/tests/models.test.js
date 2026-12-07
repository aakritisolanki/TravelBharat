import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';

import { User, State, City, Category, Destination, USER_ROLES } from '../src/models/index.js';
import { toGeoPoint, fromGeoPoint } from '../src/models/schemas/geoPoint.schema.js';
import { connectTestDb, buildIndexes, clearCollections, dropTestDb } from './setup/testDb.js';

/**
 * Integration tests for the data layer, run against a real MongoDB.
 *
 * These deliberately exercise behaviour that only exists at the database
 * level — unique compound indexes, geospatial queries, text search — because
 * none of it can be verified from the schema definitions alone.
 */

/** Builds a state/city/category triple for tests that need valid references. */
async function seedFixtures() {
  const state = await State.create({
    name: 'Rajasthan',
    type: 'state',
    region: 'north',
    capital: 'Jaipur',
  });
  const otherState = await State.create({
    name: 'Kerala',
    type: 'state',
    region: 'south',
    capital: 'Thiruvananthapuram',
  });
  const city = await City.create({ name: 'Jaipur', state: state._id });
  const otherCity = await City.create({ name: 'Kochi', state: otherState._id });
  const category = await Category.create({ name: 'Heritage' });

  return { state, otherState, city, otherCity, category };
}

function destinationPayload(overrides = {}) {
  return {
    name: 'Amer Fort',
    shortDescription: 'A hill fort above Maota Lake.',
    description: 'A longer description of the fort.',
    ...overrides,
  };
}

beforeAll(async () => {
  await connectTestDb();
  await buildIndexes([User, State, City, Category, Destination]);
}, 30_000);

afterAll(async () => {
  await dropTestDb();
});

beforeEach(async () => {
  await clearCollections();
});

/* ------------------------------------------------------------------ User */

describe('User', () => {
  it('hashes the password via the write-only virtual', async () => {
    const user = await User.create({
      name: 'Admin',
      email: 'Admin@TravelBharat.Local',
      password: 'a-strong-password',
      role: USER_ROLES.ADMIN,
    });

    const stored = await User.findById(user._id).select('+passwordHash');
    expect(stored.passwordHash).toBeTruthy();
    expect(stored.passwordHash).not.toBe('a-strong-password');
    // bcrypt hashes are identifiable by their prefix and length.
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
  });

  it('lowercases the email on save', async () => {
    const user = await User.create({
      name: 'Admin',
      email: 'Admin@TravelBharat.Local',
      password: 'a-strong-password',
    });
    expect(user.email).toBe('admin@travelbharat.local');
  });

  it('rejects a password under 8 characters', async () => {
    await expect(
      User.create({ name: 'Admin', email: 'short@example.com', password: 'abc' }),
    ).rejects.toThrow(/at least 8 characters/i);
  });

  it('rejects a duplicate email', async () => {
    await User.create({ name: 'A', email: 'dupe@example.com', password: 'a-strong-password' });
    await expect(
      User.create({ name: 'B', email: 'dupe@example.com', password: 'a-strong-password' }),
    ).rejects.toThrow();
  });

  it('does not return passwordHash by default', async () => {
    await User.create({ name: 'Admin', email: 'a@example.com', password: 'a-strong-password' });
    const found = await User.findOne({ email: 'a@example.com' });
    expect(found.passwordHash).toBeUndefined();
  });

  it('strips passwordHash from toJSON even when explicitly selected', async () => {
    await User.create({ name: 'Admin', email: 'a@example.com', password: 'a-strong-password' });
    const found = await User.findOne({ email: 'a@example.com' }).select('+passwordHash');

    expect(found.passwordHash).toBeTruthy(); // present on the document
    expect(JSON.parse(JSON.stringify(found)).passwordHash).toBeUndefined(); // absent in output
  });

  it('compares passwords correctly', async () => {
    await User.create({ name: 'Admin', email: 'a@example.com', password: 'a-strong-password' });
    const found = await User.findOne({ email: 'a@example.com' }).select('+passwordHash');

    await expect(found.comparePassword('a-strong-password')).resolves.toBe(true);
    await expect(found.comparePassword('wrong-password')).resolves.toBe(false);
    await expect(found.comparePassword('')).resolves.toBe(false);
  });

  it('fails closed when passwordHash was not selected', async () => {
    await User.create({ name: 'Admin', email: 'a@example.com', password: 'a-strong-password' });
    const found = await User.findOne({ email: 'a@example.com' }); // hash NOT selected

    // Must deny rather than throw or accidentally allow.
    await expect(found.comparePassword('a-strong-password')).resolves.toBe(false);
  });

  it('defaults to the editor role', async () => {
    const user = await User.create({
      name: 'Editor',
      email: 'e@example.com',
      password: 'a-strong-password',
    });
    expect(user.role).toBe(USER_ROLES.EDITOR);
    expect(user.isAdmin()).toBe(false);
  });
});

/* ----------------------------------------------------------------- Slugs */

describe('slug derivation', () => {
  it('derives slugs for state, city, category and destination', async () => {
    const { city, category } = await seedFixtures();

    const destination = await Destination.create(
      destinationPayload({ city: city._id, category: category._id }),
    );

    expect((await State.findOne({ name: 'Rajasthan' })).slug).toBe('rajasthan');
    expect(city.slug).toBe('jaipur');
    expect(category.slug).toBe('heritage');
    expect(destination.slug).toBe('amer-fort');
  });

  it('does not overwrite an explicitly supplied slug', async () => {
    const state = await State.create({
      name: 'Odisha',
      slug: 'orissa',
      type: 'state',
      region: 'east',
    });
    expect(state.slug).toBe('orissa');
  });
});

/* ------------------------------------------------------- Unique compounds */

describe('compound uniqueness', () => {
  it('rejects two destinations with the same slug in the same city', async () => {
    const { city, category } = await seedFixtures();
    await Destination.create(destinationPayload({ city: city._id, category: category._id }));

    await expect(
      Destination.create(destinationPayload({ city: city._id, category: category._id })),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('allows the same destination slug in different cities', async () => {
    const { city, otherCity, category } = await seedFixtures();
    await Destination.create(
      destinationPayload({ name: 'City Palace', city: city._id, category: category._id }),
    );

    const second = await Destination.create(
      destinationPayload({ name: 'City Palace', city: otherCity._id, category: category._id }),
    );

    expect(second.slug).toBe('city-palace');
  });

  it('allows the same city slug in different states', async () => {
    const { state, otherState } = await seedFixtures();
    await City.create({ name: 'Springfield', state: state._id });

    const second = await City.create({ name: 'Springfield', state: otherState._id });
    expect(second.slug).toBe('springfield');
  });

  it('rejects the same city slug within one state', async () => {
    const { state } = await seedFixtures();
    await City.create({ name: 'Springfield', state: state._id });

    await expect(City.create({ name: 'Springfield', state: state._id })).rejects.toMatchObject({
      code: 11000,
    });
  });
});

/* ------------------------------------------------ Denormalisation guards */

describe('destination consistency hooks', () => {
  it('derives state from the city rather than trusting the supplied value', async () => {
    const { otherState, city, category } = await seedFixtures();

    // Deliberately pass the WRONG state — the hook must correct it.
    const destination = await Destination.create(
      destinationPayload({ city: city._id, category: category._id, state: otherState._id }),
    );

    expect(destination.state.toString()).toBe(city.state.toString());
    expect(destination.state.toString()).not.toBe(otherState._id.toString());
  });

  it('re-derives state when the destination moves to a city in another state', async () => {
    const { otherCity, city, category } = await seedFixtures();
    const destination = await Destination.create(
      destinationPayload({ city: city._id, category: category._id }),
    );

    destination.city = otherCity._id;
    await destination.save();

    expect(destination.state.toString()).toBe(otherCity.state.toString());
  });

  it('rejects a destination referencing a non-existent city', async () => {
    const { category } = await seedFixtures();

    await expect(
      Destination.create(
        destinationPayload({ city: new mongoose.Types.ObjectId(), category: category._id }),
      ),
    ).rejects.toThrow(/city does not exist/i);
  });

  it('strips self-references from nearbyAttractions', async () => {
    const { city, category } = await seedFixtures();
    const destination = await Destination.create(
      destinationPayload({ city: city._id, category: category._id }),
    );

    destination.nearbyAttractions = [destination._id];
    await destination.save();

    expect(destination.nearbyAttractions).toHaveLength(0);
  });
});

/* --------------------------------------------------- Referential integrity */

describe('referential integrity guards', () => {
  it('reports dependents that a state delete would orphan', async () => {
    const { state, city, category } = await seedFixtures();
    await Destination.create(destinationPayload({ city: city._id, category: category._id }));

    expect(await State.countDependents(state._id)).toMatchObject({
      cities: 1,
      destinations: 1,
      total: 2,
    });
  });

  it('reports zero dependents for an unused state', async () => {
    const state = await State.create({ name: 'Sikkim', type: 'state', region: 'northeast' });
    expect(await State.countDependents(state._id)).toMatchObject({ total: 0 });
  });

  it('reports dependents for city and category', async () => {
    const { city, category } = await seedFixtures();
    await Destination.create(destinationPayload({ city: city._id, category: category._id }));

    expect((await City.countDependents(city._id)).destinations).toBe(1);
    expect((await Category.countDependents(category._id)).destinations).toBe(1);
  });

  it('counts destinations referencing another as a nearby attraction', async () => {
    const { city, category } = await seedFixtures();
    const target = await Destination.create(
      destinationPayload({ name: 'Hawa Mahal', city: city._id, category: category._id }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Amer Fort',
        city: city._id,
        category: category._id,
        nearbyAttractions: [target._id],
      }),
    );

    expect((await Destination.countDependents(target._id)).referencedBy).toBe(1);
  });

  it('detaches a destination from every nearby list', async () => {
    const { city, category } = await seedFixtures();
    const target = await Destination.create(
      destinationPayload({ name: 'Hawa Mahal', city: city._id, category: category._id }),
    );
    const referrer = await Destination.create(
      destinationPayload({
        name: 'Amer Fort',
        city: city._id,
        category: category._id,
        nearbyAttractions: [target._id],
      }),
    );

    const modified = await Destination.detachFromNearby(target._id);
    expect(modified).toBe(1);

    const reloaded = await Destination.findById(referrer._id);
    expect(reloaded.nearbyAttractions).toHaveLength(0);
  });
});

/* --------------------------------------------------------- Cached counters */

describe('cached counters', () => {
  it('counts only published destinations', async () => {
    const { state, city, category } = await seedFixtures();

    await Destination.create(
      destinationPayload({
        name: 'Published Fort',
        city: city._id,
        category: category._id,
        published: true,
      }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Draft Fort',
        city: city._id,
        category: category._id,
        published: false,
      }),
    );

    await State.recomputeCounts(state._id);
    await City.recomputeCounts(city._id);
    await Category.recomputeCounts(category._id);

    expect((await State.findById(state._id)).destinationCount).toBe(1);
    expect((await City.findById(city._id)).destinationCount).toBe(1);
    expect((await Category.findById(category._id)).destinationCount).toBe(1);
  });

  it('repairs drift when recomputed', async () => {
    const { state, city } = await seedFixtures();

    // Corrupt the cached value directly, bypassing the model.
    await State.updateOne({ _id: state._id }, { $set: { cityCount: 99 } });
    expect((await State.findById(state._id)).cityCount).toBe(99);

    await State.recomputeCounts(state._id);
    expect((await State.findById(state._id)).cityCount).toBe(1);
    expect(city).toBeTruthy();
  });
});

/* ------------------------------------------------------------- Validation */

describe('validation', () => {
  it('requires alt text on every image', async () => {
    const { city, category } = await seedFixtures();

    await expect(
      Destination.create(
        destinationPayload({
          city: city._id,
          category: category._id,
          images: [{ url: '/placeholders/heritage-1.svg' }],
        }),
      ),
    ).rejects.toThrow(/alt text is required/i);
  });

  it('rejects a shortDescription over 300 characters', async () => {
    const { city, category } = await seedFixtures();

    await expect(
      Destination.create(
        destinationPayload({
          city: city._id,
          category: category._id,
          shortDescription: 'x'.repeat(301),
        }),
      ),
    ).rejects.toThrow(/cannot exceed 300/i);
  });

  it('rejects an invalid month in bestTimeToVisit', async () => {
    const { city, category } = await seedFixtures();

    await expect(
      Destination.create(
        destinationPayload({
          city: city._id,
          category: category._id,
          bestTimeToVisit: { months: ['Smarch'] },
        }),
      ),
    ).rejects.toThrow(/not a valid month/i);
  });

  it('rejects an out-of-range longitude', async () => {
    const { city, category } = await seedFixtures();

    await expect(
      Destination.create(
        destinationPayload({
          city: city._id,
          category: category._id,
          coordinates: { type: 'Point', coordinates: [200, 26.9] },
        }),
      ),
    ).rejects.toThrow(/longitude/i);
  });

  it('rejects an invalid region', async () => {
    await expect(
      State.create({ name: 'Atlantis', type: 'state', region: 'underwater' }),
    ).rejects.toThrow(/region/i);
  });
});

/* -------------------------------------------------------------- GeoJSON */

describe('geo point helpers', () => {
  it('stores coordinates in GeoJSON [lng, lat] order', async () => {
    const { city, category } = await seedFixtures();
    const destination = await Destination.create(
      destinationPayload({
        city: city._id,
        category: category._id,
        coordinates: toGeoPoint(26.9855, 75.8513), // (lat, lng) in
      }),
    );

    // Longitude first in storage.
    expect(destination.coordinates.coordinates).toEqual([75.8513, 26.9855]);
    // And converts back to human order.
    expect(fromGeoPoint(destination.coordinates)).toEqual({
      latitude: 26.9855,
      longitude: 75.8513,
    });
  });

  it('returns undefined for missing coordinates rather than a broken point', () => {
    expect(toGeoPoint(undefined, undefined)).toBeUndefined();
    expect(toGeoPoint(26.9, null)).toBeUndefined();
    expect(fromGeoPoint(null)).toBeNull();
  });
});

/* ----------------------------------------------------- Index-backed queries */

describe('index-backed queries', () => {
  it('creates every declared index on the destinations collection', async () => {
    const indexes = await Destination.collection.indexes();
    const names = indexes.map((i) => i.name);

    expect(names).toContain('destination_text_search');
    expect(names).toContain('city_1_slug_1');
    expect(names).toContain('coordinates_2dsphere');
    expect(names).toContain('state_1_city_1_category_1_published_1');

    const unique = indexes.find((i) => i.name === 'city_1_slug_1');
    expect(unique.unique).toBe(true);
  });

  it('finds destinations by weighted text search', async () => {
    const { city, category } = await seedFixtures();
    await Destination.create(
      destinationPayload({
        name: 'Amer Fort',
        city: city._id,
        category: category._id,
        tags: ['unesco'],
      }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Hawa Mahal',
        city: city._id,
        category: category._id,
        shortDescription: 'A screen of latticed windows.',
      }),
    );

    const results = await Destination.find({ $text: { $search: 'Amer' } });
    expect(results).toHaveLength(1);
    expect(results[0].name).toBe('Amer Fort');
  });

  it('ranks a name match above a description match', async () => {
    const { city, category } = await seedFixtures();
    await Destination.create(
      destinationPayload({
        name: 'Palace Museum',
        city: city._id,
        category: category._id,
      }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Old Stepwell',
        city: city._id,
        category: category._id,
        shortDescription: 'Located near the palace.',
      }),
    );

    const results = await Destination.find(
      { $text: { $search: 'palace' } },
      { score: { $meta: 'textScore' } },
    ).sort({ score: { $meta: 'textScore' } });

    expect(results).toHaveLength(2);
    expect(results[0].name).toBe('Palace Museum');
  });

  it('finds nearby destinations with a $near geospatial query', async () => {
    const { city, category } = await seedFixtures();

    // Amer Fort and Hawa Mahal are roughly 8 km apart; Kochi is ~1,700 km away.
    await Destination.create(
      destinationPayload({
        name: 'Amer Fort',
        city: city._id,
        category: category._id,
        coordinates: toGeoPoint(26.9855, 75.8513),
      }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Hawa Mahal',
        city: city._id,
        category: category._id,
        coordinates: toGeoPoint(26.9239, 75.8267),
      }),
    );
    await Destination.create(
      destinationPayload({
        name: 'Fort Kochi',
        city: city._id,
        category: category._id,
        coordinates: toGeoPoint(9.9658, 76.2422),
      }),
    );

    const near = await Destination.find({
      coordinates: {
        $near: {
          $geometry: toGeoPoint(26.9855, 75.8513),
          $maxDistance: 25_000, // 25 km
        },
      },
      name: { $ne: 'Amer Fort' },
    });

    expect(near.map((d) => d.name)).toEqual(['Hawa Mahal']);
  });

  it('excludes documents without coordinates from the 2dsphere index', async () => {
    const { city, category } = await seedFixtures();
    await Destination.create(
      destinationPayload({ name: 'No Coords', city: city._id, category: category._id }),
    );

    const near = await Destination.find({
      coordinates: { $near: { $geometry: toGeoPoint(26.9, 75.8), $maxDistance: 1_000_000 } },
    });

    expect(near).toHaveLength(0);
  });
});
