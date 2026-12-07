import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

import { createApp } from '../src/app.js';
import env from '../src/config/env.js';
import { User, State, City, Category, Destination } from '../src/models/index.js';
import { connectTestDb, buildIndexes, clearCollections, dropTestDb } from './setup/testDb.js';
import { createFixtures, loginAs, ADMIN_PASSWORD, EDITOR_PASSWORD } from './helpers/fixtures.js';

/**
 * Security and hostile-input tests (PRD §34, Phase 8).
 *
 * These are deliberately separate from the functional API suites: those check
 * that the happy path works, these check that the application refuses things
 * it should refuse. Each case corresponds to a specific control claimed in
 * ARCHITECTURE.md §10, so a regression in any of them is a real weakening
 * rather than a cosmetic failure.
 */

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

/* ------------------------------------------------------- Token forgery */

describe('JWT hardening', () => {
  it('rejects the "none" algorithm, which would let anyone mint a token', async () => {
    // Hand-built unsigned token: {"alg":"none","typ":"JWT"}
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: fx.users.admin._id.toString(), role: 'admin' }),
    ).toString('base64url');
    const token = `${header}.${payload}.`;

    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token signed with a different algorithm than the server accepts', async () => {
    // Correct secret, wrong algorithm. `algorithms: ['HS256']` must refuse it.
    const token = jwt.sign({ sub: fx.users.admin._id.toString() }, env.JWT_SECRET, {
      algorithm: 'HS512',
    });

    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('ignores a role claim in the token and uses the stored role', async () => {
    // A validly-signed token for the EDITOR that claims admin. If the server
    // trusted the claim, this would be privilege escalation. It re-reads the
    // user, so the stored role wins.
    const escalated = jwt.sign(
      { sub: fx.users.editor._id.toString(), role: 'admin' },
      env.JWT_SECRET,
      { algorithm: 'HS256' },
    );

    const me = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${escalated}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.role).toBe('editor');

    const adminOnly = await request(app)
      .get(api('/admin/states'))
      .set('Authorization', `Bearer ${escalated}`);
    expect(adminOnly.status).toBe(403);
  });

  it('rejects a token whose subject is not a valid ObjectId', async () => {
    const token = jwt.sign({ sub: 'not-an-object-id' }, env.JWT_SECRET, { algorithm: 'HS256' });
    const res = await request(app).get(api('/auth/me')).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it('does not accept the token as a query parameter', async () => {
    // Tokens in URLs leak through logs, referrers and browser history.
    const res = await request(app).get(api(`/auth/me?token=${adminToken}`));
    expect(res.status).toBe(401);
  });
});

/* --------------------------------------------------------- NoSQL injection */

describe('NoSQL injection', () => {
  const operatorPayloads = [
    { label: '$ne in a filter', path: '/destinations?state[$ne]=null' },
    { label: '$gt in a filter', path: '/destinations?category[$gt]=' },
    { label: '$regex in a filter', path: '/destinations?city[$regex]=.*' },
    { label: '$where in a query', path: '/destinations?$where=1' },
    { label: 'operator in search term', path: '/search?q[$ne]=null' },
    { label: 'operator in pagination', path: '/destinations?page[$ne]=1' },
  ];

  it.each(operatorPayloads)('rejects $label', async ({ path }) => {
    const res = await request(app).get(api(path));
    expect(res.status).toBe(422);
  });

  it('rejects operator objects in a login body', async () => {
    const res = await request(app)
      .post(api('/auth/login'))
      .send({ email: { $ne: null }, password: { $gt: '' } });

    expect(res.status).toBe(422);
  });

  it('rejects operator objects nested inside an admin write', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: { $ne: null },
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: 'x',
          description: 'y',
        }),
    );

    expect(res.status).toBe(422);
  });
});

/* ------------------------------------------------------ Prototype pollution */

describe('prototype pollution', () => {
  it('does not let a request pollute Object.prototype', async () => {
    await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: 'Pollution Test',
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: 'x',
          description: 'y',
          __proto__: { polluted: 'yes' },
          constructor: { prototype: { polluted: 'yes' } },
        }),
    );

    expect({}.polluted).toBeUndefined();
    expect(Object.prototype.polluted).toBeUndefined();
  });
});

/* ------------------------------------------------------------ Mass assignment */

describe('mass assignment', () => {
  const base = () => ({
    name: 'Mass Assignment Test',
    city: fx.cities.jaipur._id.toString(),
    category: fx.categories.heritage._id.toString(),
    shortDescription: 'x',
    description: 'y',
  });

  const forbidden = [
    ['verified', { verified: true }],
    ['verifiedBy', { verifiedBy: '507f1f77bcf86cd799439011' }],
    ['verifiedAt', { verifiedAt: new Date().toISOString() }],
    ['state', { state: '507f1f77bcf86cd799439011' }],
    ['viewCount', { viewCount: 99999 }],
    ['_id', { _id: '507f1f77bcf86cd799439011' }],
    ['createdAt', { createdAt: '2000-01-01T00:00:00.000Z' }],
  ];

  it.each(forbidden)('refuses to let a client set %s on create', async (_label, extra) => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({ ...base(), ...extra }),
    );
    expect(res.status).toBe(422);
  });

  it('refuses to let a client set verified on update', async () => {
    const res = await asEditor(
      request(app)
        .put(api(`/admin/destinations/${fx.destinations.amerFort._id}`))
        .send({ verified: true }),
    );
    expect(res.status).toBe(422);

    const unchanged = await Destination.findById(fx.destinations.amerFort._id).lean();
    expect(unchanged.verified).toBe(false);
  });
});

/* ------------------------------------------------------------- Path handling */

describe('path and slug handling', () => {
  const hostileSlugs = [
    '../../../etc/passwd',
    '..%2f..%2fetc%2fpasswd',
    'a/../../b',
    '%00null',
    'UPPERCASE',
    'has spaces',
    'semi;colon',
  ];

  it.each(hostileSlugs)('rejects or 404s the hostile slug %s', async (slug) => {
    const res = await request(app).get(api(`/states/${encodeURIComponent(slug)}`));
    // Either shape is acceptable; what matters is that it never 200s.
    expect([400, 404, 422]).toContain(res.status);
  });

  it('does not leak filesystem paths in an error message', async () => {
    const res = await request(app).get(api('/states/..%2f..%2fetc%2fpasswd'));
    expect(JSON.stringify(res.body)).not.toMatch(/[A-Za-z]:\\|\/(etc|home|usr)\//);
  });
});

/* ---------------------------------------------------------- Payload limits */

describe('payload limits', () => {
  it('rejects a body larger than the 1MB cap', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: 'Huge',
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: 'x',
          description: 'y'.repeat(2 * 1024 * 1024),
        }),
    );

    // 413, not 500: an oversized body is the client's fault, and a 500 would
    // hide deliberate attempts among genuine server errors in monitoring.
    expect(res.status).toBe(413);
  });

  it('rejects field values beyond their schema maximum', async () => {
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: 'x'.repeat(200),
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: 'x',
          description: 'y',
        }),
    );
    expect(res.status).toBe(422);
  });

  it('caps the number of nearby attractions', async () => {
    const ids = Array.from({ length: 20 }, () => new mongoose.Types.ObjectId().toString());
    const res = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: 'Too Many Links',
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: 'x',
          description: 'y',
          nearbyAttractions: ids,
        }),
    );
    expect(res.status).toBe(422);
  });

  it('caps the page size so a client cannot request the whole collection', async () => {
    expect((await request(app).get(api('/destinations?limit=100000'))).status).toBe(422);
    expect((await request(app).get(api('/destinations?limit=-1'))).status).toBe(422);
  });
});

/* -------------------------------------------------------------------- XSS */

describe('stored XSS handling', () => {
  it('stores a script payload verbatim without executing or mangling it', async () => {
    const payload = '<script>alert(1)</script>';

    const created = await asEditor(
      request(app)
        .post(api('/admin/destinations'))
        .send({
          name: `XSS ${payload}`,
          city: fx.cities.jaipur._id.toString(),
          category: fx.categories.heritage._id.toString(),
          shortDescription: payload,
          description: payload,
        }),
    );

    expect(created.status).toBe(201);
    // The API is a JSON API: it stores text as text. Escaping is the renderer's
    // job, and React escapes by default — the point here is that the value is
    // neither silently stripped (which would corrupt legitimate content) nor
    // returned as executable HTML.
    expect(created.body.data.shortDescription).toBe(payload);
    expect(created.headers['content-type']).toMatch(/application\/json/);
  });

  it('never returns HTML content-type for an API error', async () => {
    const res = await request(app).get(api('/destinations/<script>alert(1)</script>'));
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });
});

/* ------------------------------------------------------- Information leakage */

describe('information leakage', () => {
  it('does not expose a stack trace on an unexpected error', async () => {
    const res = await request(app).get(api('/destinations/rajasthan/jaipur/does-not-exist'));
    const body = JSON.stringify(res.body);
    expect(body).not.toMatch(/at .+\(.+:\d+:\d+\)/);
    expect(body).not.toMatch(/node_modules/);
  });

  it('never returns a password hash from any user-bearing endpoint', async () => {
    const login = await request(app)
      .post(api('/auth/login'))
      .send({ email: 'admin@test.local', password: ADMIN_PASSWORD });
    const me = await asAdmin(request(app).get(api('/auth/me')));

    for (const res of [login, me]) {
      expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$/);
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    }
  });

  it('does not advertise the server framework', async () => {
    const res = await request(app).get(api('/health'));
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('sets the security headers helmet is configured for', async () => {
    const res = await request(app).get(api('/health'));
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-dns-prefetch-control']).toBeDefined();
  });
});

/* ------------------------------------------------------------------- CORS */

describe('CORS', () => {
  it('reflects an allowed origin', async () => {
    const res = await request(app).get(api('/health')).set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  it('does not grant access to an unlisted origin', async () => {
    const res = await request(app).get(api('/health')).set('Origin', 'https://evil.example.com');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('never responds with a wildcard origin, which would defeat credentials', async () => {
    const res = await request(app).get(api('/health')).set('Origin', 'http://localhost:3000');
    expect(res.headers['access-control-allow-origin']).not.toBe('*');
  });
});
