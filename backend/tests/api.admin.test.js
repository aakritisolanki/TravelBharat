import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

import { createApp } from '../src/app.js';
import env from '../src/config/env.js';
import { User, State, City, Category, Destination } from '../src/models/index.js';
import { connectTestDb, buildIndexes, clearCollections, dropTestDb } from './setup/testDb.js';
import { createFixtures, loginAs, ADMIN_PASSWORD, EDITOR_PASSWORD } from './helpers/fixtures.js';

const app = createApp();
const api = (path) => `/api/v1${path}`;

let fx;
let adminToken;
let editorToken;

const asAdmin = (req) => req.set('Authorization', `Bearer ${adminToken}`);
const asEditor = (req) => req.set('Authorization', `Bearer ${editorToken}`);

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
  adminToken = await loginAs(request, app, 'admin@test.local', ADMIN_PASSWORD);
  editorToken = await loginAs(request, app, 'editor@test.local', EDITOR_PASSWORD);
});

/* ------------------------------------------------------------------- Auth */

describe('POST /auth/login', () => {
  it('signs in and sets an httpOnly cookie', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: ADMIN_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user.email).toBe('admin@test.local');

    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/tb_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('never returns the password hash', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: ADMIN_PASSWORD });

    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
  });

  it('rejects a wrong password', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: 'wrong-password' });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, message: 'Invalid email or password' });
  });

  it('gives an identical response for an unknown email, so accounts cannot be enumerated', async () => {
    const unknown = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'nobody@test.local', password: 'wrong-password' });

    const known = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: 'wrong-password' });

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });

  it('refuses a deactivated account', async () => {
    await User.updateOne({ email: 'editor@test.local' }, { $set: { isActive: false } });

    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'editor@test.local', password: EDITOR_PASSWORD });

    expect(res.status).toBe(401);
  });

  it('422s on a malformed email', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'not-an-email', password: 'whatever' });

    expect(res.status).toBe(422);
  });

  it('rejects a NoSQL injection attempt in the email field', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: { $ne: null }, password: { $ne: null } });

    expect(res.status).toBe(422);
  });
});

describe('GET /auth/me', () => {
  it('returns the current user for a valid token', async () => {
    const res = await asAdmin(request(app).get(api('/auth/me')));

    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe('admin@test.local');
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });

  it('401s without a token', async () => {
    const res = await request(app).get(api('/auth/me'));
    expect(res.status).toBe(401);
  });

  it('401s for a malformed token', async () => {
    const res = await request(app)
      .get(api('/auth/me'))
      .set('Authorization', 'Bearer not.a.jwt');
    expect(res.status).toBe(401);
  });

  it('401s for a token signed with the wrong secret', async () => {
    const forged = jwt.sign({ sub: fx.users.admin._id.toString(), role: 'admin' }, 'wrong-secret');
    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('401s for an expired token', async () => {
    const expired = jwt.sign({ sub: fx.users.admin._id.toString() }, env.JWT_SECRET, {
      expiresIn: '-1s',
    });
    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
  });

  it('401s for a valid token whose user no longer exists', async () => {
    const orphan = jwt.sign({ sub: new mongoose.Types.ObjectId().toString() }, env.JWT_SECRET);
    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${orphan}`);
    expect(res.status).toBe(401);
  });

  it('403s immediately when the account is deactivated mid-session', async () => {
    await User.updateOne({ _id: fx.users.editor._id }, { $set: { isActive: false } });

    // The token is still cryptographically valid — the user is re-read per request.
    const res = await asEditor(request(app).get(api('/auth/me')));
    expect(res.status).toBe(403);
  });

  it('accepts the session cookie as well as a bearer token', async () => {
    const login = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: ADMIN_PASSWORD });

    const res = await request(app).get(api('/auth/me')).set('Cookie', login.headers['set-cookie']);
    expect(res.status).toBe(200);
  });
});

describe('POST /auth/logout', () => {
  it('clears the session cookie', async () => {
    const res = await request(app).post(api('/auth/logout'));

    expect(res.status).toBe(200);
    expect(res.headers['set-cookie'][0]).toMatch(/tb_session=;/);
  });
});

/* ------------------------------------------------------ Route protection */

describe('admin route protection', () => {
  const protectedRoutes = [
    ['get', '/admin/stats'],
    ['get', '/admin/destinations'],
    ['post', '/admin/destinations'],
    ['get', '/admin/states'],
    ['post', '/admin/states'],
    ['get', '/admin/cities'],
    ['post', '/admin/cities'],
    ['get', '/admin/categories'],
    ['post', '/admin/categories'],
  ];

  it.each(protectedRoutes)('401s on %s %s without a token', async (method, path) => {
    const res = await request(app)[method](api(path)).send({});
    expect(res.status).toBe(401);
  });

  it('403s when an editor calls an admin-only route', async () => {
    const res = await asEditor(request(app).get(api('/admin/states')));
    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/permission/i);
  });

  it('lets an editor reach editor-level routes', async () => {
    const res = await asEditor(request(app).get(api('/admin/destinations')));
    expect(res.status).toBe(200);
  });
});

/* -------------------------------------------------------------- Dashboard */

describe('GET /admin/stats', () => {
  it('exposes moderation metrics', async () => {
    const res = await asAdmin(request(app).get(api('/admin/stats')));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      totalDestinations: 4,
      publishedDestinations: 3,
      unpublishedDestinations: 1,
      verifiedDestinations: 0,
      unverifiedDestinations: 4,
    });
  });
});

/* ------------------------------------------------- Destination admin CRUD */

describe('admin destinations', () => {
  const payload = () => ({
    name: 'City Palace',
    city: fx.cities.jaipur._id.toString(),
    category: fx.categories.heritage._id.toString(),
    shortDescription: 'A palace complex.',
    description: 'A longer description.',
  });

  it('lists drafts, which the public API hides', async () => {
    const res = await asEditor(request(app).get(api('/admin/destinations?published=false')));
    expect(res.body.data.map((d) => d.slug)).toEqual(['nahargarh-fort']);
  });

  it('creates a destination and derives its slug and state', async () => {
    const res = await asEditor(request(app).post(api('/admin/destinations')).send(payload()));

    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe('city-palace');
    // `state` is never supplied by the client — it is derived from the city.
    expect(res.body.data.state.slug).toBe('rajasthan');
    // New destinations are drafts.
    expect(res.body.data.published).toBe(false);
    expect(res.body.data.verified).toBe(false);
  });

  it('suffixes the slug on a collision within the same city', async () => {
    await asEditor(request(app).post(api('/admin/destinations')).send(payload()));
    const second = await asEditor(request(app).post(api('/admin/destinations')).send(payload()));

    expect(second.status).toBe(201);
    expect(second.body.data.slug).toBe('city-palace-2');
  });

  it('refuses to let a client set `verified` at creation', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), verified: true }),
    );

    expect(res.status).toBe(422);
  });

  it('refuses to let a client set `state` directly', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), state: fx.states.kerala._id.toString() }),
    );

    expect(res.status).toBe(422);
  });

  it('rejects an image without alt text', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), images: [{ url: '/x.svg' }] }),
    );

    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toMatch(/alt/i);
  });

  it('400s when the referenced city does not exist', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), city: new mongoose.Types.ObjectId().toString() }),
    );

    expect(res.status).toBe(400);
  });

  it('accepts lat/lng and stores GeoJSON', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), coordinates: { latitude: 26.9258, longitude: 75.8237 } }),
    );

    expect(res.status).toBe(201);
    expect(res.body.data.coordinates.coordinates).toEqual([75.8237, 26.9258]);
  });

  it('rejects an out-of-range latitude', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...payload(), coordinates: { latitude: 200, longitude: 75 } }),
    );

    expect(res.status).toBe(422);
  });

  it('updates a destination and re-derives its slug on rename', async () => {
    const res = await asEditor(
      request(app)
        .put(api(`/admin/destinations/${fx.destinations.amerFort._id}`))
        .send({ name: 'Amber Fort' }),
    );

    expect(res.status).toBe(200);
    expect(res.body.data.slug).toBe('amber-fort');
  });

  it('422s on an empty update body', async () => {
    const res = await asEditor(
      request(app).put(api(`/admin/destinations/${fx.destinations.amerFort._id}`)).send({}),
    );
    expect(res.status).toBe(422);
  });

  it('404s when updating a destination that does not exist', async () => {
    const res = await asEditor(
      request(app)
        .put(api(`/admin/destinations/${new mongoose.Types.ObjectId()}`))
        .send({ name: 'Nope' }),
    );
    expect(res.status).toBe(404);
  });

  it('publishing updates the cached counters', async () => {
    await asEditor(
      request(app)
        .patch(api(`/admin/destinations/${fx.destinations.nahargarh._id}/publish`))
        .send({ published: true }),
    );

    const state = await State.findById(fx.states.rajasthan._id).lean();
    expect(state.destinationCount).toBe(3);
  });

  it('only an admin can verify', async () => {
    const denied = await asEditor(
      request(app)
        .patch(api(`/admin/destinations/${fx.destinations.amerFort._id}/verify`))
        .send({ verified: true }),
    );
    expect(denied.status).toBe(403);

    const allowed = await asAdmin(
      request(app)
        .patch(api(`/admin/destinations/${fx.destinations.amerFort._id}/verify`))
        .send({ verified: true }),
    );

    expect(allowed.status).toBe(200);
    expect(allowed.body.data.verified).toBe(true);
    expect(allowed.body.data.verifiedBy).toBe(fx.users.admin._id.toString());
    expect(allowed.body.data.verifiedAt).toEqual(expect.any(String));
  });

  it('clears the audit trail when unverifying', async () => {
    await asAdmin(
      request(app)
        .patch(api(`/admin/destinations/${fx.destinations.amerFort._id}/verify`))
        .send({ verified: true }),
    );
    const res = await asAdmin(
      request(app)
        .patch(api(`/admin/destinations/${fx.destinations.amerFort._id}/verify`))
        .send({ verified: false }),
    );

    expect(res.body.data.verified).toBe(false);
    expect(res.body.data.verifiedBy).toBeNull();
    expect(res.body.data.verifiedAt).toBeNull();
  });

  it('only an admin can delete, and deletion detaches nearby references', async () => {
    const denied = await asEditor(
      request(app).delete(api(`/admin/destinations/${fx.destinations.hawaMahal._id}`)),
    );
    expect(denied.status).toBe(403);

    const res = await asAdmin(
      request(app).delete(api(`/admin/destinations/${fx.destinations.hawaMahal._id}`)),
    );
    expect(res.status).toBe(204);

    // Amer Fort listed Hawa Mahal as nearby — that link must be gone, not dangling.
    const amer = await Destination.findById(fx.destinations.amerFort._id).lean();
    expect(amer.nearbyAttractions.map(String)).not.toContain(
      fx.destinations.hawaMahal._id.toString(),
    );
  });

  it('adds and removes gallery images, keeping exactly one primary', async () => {
    const id = fx.destinations.amerFort._id;

    const added = await asEditor(
      request(app)
        .post(api(`/admin/destinations/${id}/images`))
        .send({ url: '/placeholders/heritage-2.svg', alt: 'Second view', isPrimary: true }),
    );

    expect(added.status).toBe(201);
    expect(added.body.data.images.filter((i) => i.isPrimary)).toHaveLength(1);
    expect(added.body.data.images).toHaveLength(2);

    const primaryId = added.body.data.images.find((i) => i.isPrimary)._id;
    const removed = await asEditor(
      request(app).delete(api(`/admin/destinations/${id}/images/${primaryId}`)),
    );

    expect(removed.status).toBe(200);
    expect(removed.body.data.images).toHaveLength(1);
    // Removing the primary promotes another, so the gallery is never headless.
    expect(removed.body.data.images[0].isPrimary).toBe(true);
  });
});

/* --------------------------------------------- Referential integrity (409) */

describe('referential integrity on delete', () => {
  it('409s when deleting a state that still has cities or destinations', async () => {
    const res = await asAdmin(request(app).delete(api(`/admin/states/${fx.states.rajasthan._id}`)));

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/cannot delete/i);
    expect(res.body.details).toMatchObject({ cities: 1, destinations: 3 });
  });

  it('allows deleting an empty state', async () => {
    const res = await asAdmin(request(app).delete(api(`/admin/states/${fx.states.delhi._id}`)));
    expect(res.status).toBe(204);
  });

  it('409s when deleting a city that still has destinations', async () => {
    const res = await asAdmin(request(app).delete(api(`/admin/cities/${fx.cities.jaipur._id}`)));

    expect(res.status).toBe(409);
    expect(res.body.details).toMatchObject({ destinations: 3 });
  });

  it('409s when deleting a category still in use, and suggests disabling', async () => {
    const res = await asAdmin(
      request(app).delete(api(`/admin/categories/${fx.categories.heritage._id}`)),
    );

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/disable it instead/i);
  });

  it('disables a category in use instead of deleting it', async () => {
    const res = await asAdmin(
      request(app)
        .patch(api(`/admin/categories/${fx.categories.heritage._id}/active`))
        .send({ isActive: false }),
    );

    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(false);
    expect(res.body.meta.affectedDestinations).toBe(3);

    // It disappears from the public list but its destinations survive.
    const publicList = await request(app).get(api('/categories'));
    expect(publicList.body.data.map((c) => c.slug)).not.toContain('heritage');
    expect(await Destination.countDocuments({ category: fx.categories.heritage._id })).toBe(3);
  });
});

/* ------------------------------------------------------ Taxonomy admin CRUD */

describe('admin taxonomy CRUD', () => {
  it('creates a state and derives its slug', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/states'))
        .send({ name: 'Tamil Nadu', type: 'state', region: 'south' }),
    );

    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe('tamil-nadu');
  });

  it('409s on a duplicate state name', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/states'))
        .send({ name: 'Rajasthan', type: 'state', region: 'north' }),
    );

    expect(res.status).toBe(409);
  });

  it('422s on an invalid region', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/states'))
        .send({ name: 'Atlantis', type: 'state', region: 'underwater' }),
    );

    expect(res.status).toBe(422);
  });

  it('creates a city scoped to its state', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/cities'))
        .send({ name: 'Udaipur', state: fx.states.rajasthan._id.toString() }),
    );

    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe('udaipur');
  });

  it('400s when creating a city under a state that does not exist', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/cities'))
        .send({ name: 'Nowhere', state: new mongoose.Types.ObjectId().toString() }),
    );

    expect(res.status).toBe(400);
  });

  it('moving a city to another state moves its destinations too', async () => {
    const res = await asAdmin(
      request(app)
        .put(api(`/admin/cities/${fx.cities.jaipur._id}`))
        .send({ state: fx.states.kerala._id.toString() }),
    );

    expect(res.status).toBe(200);

    // Every destination in that city must follow, or state listings break.
    const stranded = await Destination.countDocuments({
      city: fx.cities.jaipur._id,
      state: fx.states.rajasthan._id,
    });
    expect(stranded).toBe(0);

    const rajasthan = await State.findById(fx.states.rajasthan._id).lean();
    expect(rajasthan.cityCount).toBe(0);
    expect(rajasthan.destinationCount).toBe(0);
  });

  it('creates a category', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/categories'))
        .send({ name: 'Wildlife', icon: 'paw', colorAccent: '#2F6B4F' }),
    );

    expect(res.status).toBe(201);
    expect(res.body.data.slug).toBe('wildlife');
  });

  it('422s on a malformed colour', async () => {
    const res = await asAdmin(
      request(app).post(api('/admin/categories')).send({ name: 'Beach', colorAccent: 'blue' }),
    );

    expect(res.status).toBe(422);
  });

  it('admin category listing includes disabled ones', async () => {
    const res = await asAdmin(request(app).get(api('/admin/categories')));
    expect(res.body.data.map((c) => c.slug)).toContain('retired');
  });
});

/* --------------------------------------------------------- Malformed input */

describe('malformed input handling', () => {
  it('400s on a malformed JSON body', async () => {
    const res = await asAdmin(
      request(app)
        .post(api('/admin/destinations'))
        .set('Content-Type', 'application/json')
        .send('{"name": '),
    );

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('422s on an invalid ObjectId in the path', async () => {
    const res = await asAdmin(request(app).get(api('/admin/destinations/not-an-id')));
    expect(res.status).toBe(422);
  });

  it('404s on an unknown route with the standard envelope', async () => {
    const res = await request(app).get(api('/nope'));

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});
