# TravelBharat

**Explore India, one destination at a time.**

A centralized tourism information platform providing state-wise and city-wise information about
tourist destinations across India — heritage sites, natural attractions, religious landmarks and
adventure destinations, organised as `India → State/UT → City → Destination`.

> **Project status: Phase 8 of 9 complete (Testing).**
> The data layer, REST API, public site and admin dashboard are built, audited and covered by
> 207 automated tests. Remaining: deployment configuration and final documentation (Phase 9).

---

## Technology Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 |
| Backend | Node.js 22, Express 5 (JavaScript, ESM) |
| Database | MongoDB 7 via Mongoose 8 |
| Auth | JWT (httpOnly cookie) + bcrypt password hashing |
| Maps | Leaflet + OpenStreetMap |
| Images | Cloudinary (production) / local disk (development) |
| Tooling | ESLint 9, Prettier 3, Vitest, Supertest |

The reasoning behind every one of these choices — including Next.js vs. React and MongoDB vs.
PostgreSQL — is in **[ARCHITECTURE.md](ARCHITECTURE.md)**.

---

## Project Structure

```
travelbharat/
├── ARCHITECTURE.md      Architecture, schema, API design, decisions, risks
├── package.json         Dev convenience scripts only (runs both apps)
│
├── backend/             Express REST API
│   ├── src/
│   │   ├── config/      env validation · database · logger
│   │   ├── routes/      Express routers
│   │   ├── controllers/ Request → service → response
│   │   ├── services/    Business logic (added in Phase 4)
│   │   ├── models/      Mongoose schemas (added in Phase 3)
│   │   ├── middleware/  auth · validation · rate limiting · error handling
│   │   └── utils/       AppError · response envelope · async wrapper
│   └── .env.example
│
└── frontend/            Next.js application
    ├── src/
    │   ├── app/         App Router routes
    │   └── lib/         API client · environment access
    └── .env.example
```

---

## Prerequisites

- **Node.js ≥ 20** (developed on 22.16)
- **Docker** — for the local MongoDB, or a **MongoDB Atlas** connection string instead

---

## Installation

```bash
npm run install:all
```

That installs the root, backend and frontend dependencies.

---

## Database Setup

TravelBharat uses its own MongoDB container on **port 27018**, deliberately not the 27017
default, so it cannot collide with any other MongoDB already running on your machine.

```bash
docker run -d --name travelbharat-mongo -p 27018:27017 -v travelbharat-mongo-data:/data/db --restart unless-stopped mongo:7
```

Afterwards, start and stop it with:

```bash
npm run db:up
```

```bash
npm run db:down
```

To use MongoDB Atlas instead, set `MONGODB_URI` in `backend/.env` to your connection string —
nothing else changes.

---

## Environment Variables

Each application has its own template. Copy them and fill in real values:

```bash
cp backend/.env.example backend/.env
```

```bash
cp frontend/.env.example frontend/.env.local
```

Generate a `JWT_SECRET` (minimum 32 characters):

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

`backend/src/config/env.js` validates every variable at boot and refuses to start if one is
missing or malformed — so a misconfigured environment fails immediately and loudly rather
than at the first request.

### Backend (`backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `NODE_ENV` | | `development` \| `test` \| `production` |
| `PORT` | | API port (default `5000`) |
| `MONGODB_URI` | **Yes** | MongoDB connection string |
| `JWT_SECRET` | **Yes** | Min. 32 characters |
| `JWT_EXPIRES_IN` | | Token lifetime (default `8h`) |
| `CORS_ORIGINS` | | Comma-separated browser origin allowlist |
| `STORAGE_DRIVER` | | `local` \| `cloudinary` |
| `CLOUDINARY_*` | Conditional | Required only when `STORAGE_DRIVER=cloudinary` |
| `LOG_LEVEL` | | pino level (default `info`) |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | | Request throttling |

### Frontend (`frontend/.env.local`)

| Variable | Description |
|---|---|
| `API_BASE_URL` | Server-side API base, used by server components |
| `NEXT_PUBLIC_API_BASE_URL` | Browser-visible API base — must appear in `CORS_ORIGINS` |
| `NEXT_PUBLIC_SITE_URL` | Canonical origin for metadata, canonicals and sitemap |

**No secret may ever carry the `NEXT_PUBLIC_` prefix** — those values are inlined into the
browser bundle.

---

## Running Locally

Start the database, then both applications:

```bash
npm run dev
```

| Service | URL |
|---|---|
| Frontend | http://localhost:3000 |
| API | http://localhost:5000/api/v1 |
| Health check | http://localhost:5000/api/v1/health |

To run them separately, use `npm run dev:api` and `npm run dev:web`.

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run both applications |
| `npm run build` | Production build of the frontend |
| `npm run lint` | Lint both applications |
| `npm run format` | Format both applications with Prettier |
| `npm test` | Backend test suite — 207 tests, no database setup needed ([TESTING.md](TESTING.md)) |
| `npm run db:up` / `db:down` | Start / stop the MongoDB container |

Backend-only (run from `backend/`):

| Command | Description |
|---|---|
| `npm run seed` | Populate the database. Idempotent — safe to re-run |
| `npm run seed:fresh` | Drop content collections and re-seed. Never deletes the admin user |
| `npm run db:verify` | Data integrity report: referential integrity, counter accuracy, index presence, content-quality and image-attribution invariants. Exits non-zero on failure |
| `npm run images:fetch` | Re-fetch destination photographs from Wikimedia into `seeds/data/images.json` |
| `npm run images:ingest` | Download every source image once and store it under our own control |

### National data pipeline

Covering all 28 states and 8 union territories is a curation problem, not a scraping one, so
it runs as a sequence of auditable stages. Every stage writes to `src/seeds/generated/` and
**none of them touch the database**.

| Command | Stage |
|---|---|
| `npm run import:dry-run` | Discover and curate candidates for all 36 regions. Writes the coverage report, the candidate list, and every rejection with its reason |
| `npm run taxonomy:resolve` | Walk unrecognised Wikidata classes up the `P279` subclass chain and inherit the nearest accepted category. Output is committed, so imports stay offline and deterministic |
| `npm run validate:iconic` | Check the run against a per-region list of well-known destinations, attributing each miss to a cause. Exits non-zero past the tolerance |
| `npm run import:enrich` | Fetch descriptions and article images for every candidate |
| `npm run images:licences` | Resolve each Commons file's author, licence and source page. Files whose licence cannot be established are marked unusable rather than published unattributed |
| `npm run images:ingest` | Download every usable image once and store it under our own control |

Two rules hold throughout. **Nothing is invented**: descriptions are quoted from Wikipedia
with source, licence and retrieval date attached, and a record with no available extract is
flagged for a human rather than given plausible-sounding prose. And **discovered is not
verified**: the pipeline produces candidates that are neither `verified` nor `published`
until a human reviews them in the admin interface.

`validate:iconic` exists because a missing landmark is a symptom, not an incident. When
Meenakshi, the Shore Temple and Srirangam disappeared together, the cause was a SPARQL
`LIMIT` counting rows instead of entities and silently truncating every large region — one
query bug behind twelve missing temples. Fix the mechanism the check points at; do not add
the missing record by hand.

### Photography and attribution

Destination photographs come from **Wikimedia**, sourced by resolving each destination to its
Wikipedia article and taking the images used in that article — so the photo on the Amer Fort
page is actually Amer Fort, not a keyword-matched stock image. The cache is committed, so
seeding works offline.

Nearly all of these images are CC BY or CC BY-SA and **require attribution**. Every record
stores the author, the licence and a link to the source file page, and `npm run db:verify`
fails if any photograph is missing them. The UI must display the credit wherever an image
appears.

Before production, re-host the images through the Cloudinary storage driver rather than
depending on Wikimedia at runtime — see [ARCHITECTURE.md §19](ARCHITECTURE.md).

### First-run seeding

```bash
npm --prefix backend run seed
```

This creates 11 states/UTs, 25 cities, 4 categories and 62 destinations, plus
the initial admin account. The admin password comes from `SEED_ADMIN_PASSWORD`
in `backend/.env`; if that is blank, a strong random password is generated and
printed **once**. Re-seeding never modifies an existing admin account.

**Seeded content is deliberately unverified.** Every destination is stored with
`verified: false` and a `sources` array, and volatile values (entry fees,
opening hours) are stored as `null` rather than guessed. Verification is a human
action performed through the admin dashboard — see
[ARCHITECTURE.md R-2](ARCHITECTURE.md).

---

## API Documentation

Base path: `/api/v1`. All responses use a consistent envelope:

```jsonc
{ "success": true,  "data": { }, "message": "Success", "meta": { "page": 1, "total": 60 } }
{ "success": false, "message": "Destination not found" }
```

### Public (no authentication)

| Method | Endpoint | Notes |
|---|---|---|
| `GET` | `/health` | Liveness + database connectivity. `503` when the database is down |
| `GET` | `/states` | `?type=&region=&featured=&page=&limit=` |
| `GET` | `/states/:slug` | State with its cities and top destinations |
| `GET` | `/cities` | `?state=<stateSlug>&featured=&page=&limit=` |
| `GET` | `/cities/:stateSlug/:citySlug` | Scoped by state — city slugs are unique per state |
| `GET` | `/categories` | Active categories only |
| `GET` | `/categories/:slug` | Category with paginated destinations |
| `GET` | `/destinations` | `?state=&city=&category=&featured=&lesserKnown=&sort=&page=&limit=` — filters compose |
| `GET` | `/destinations/:stateSlug/:citySlug/:slug` | Full detail with populated references |
| `GET` | `/destinations/:id/nearby` | Curated → geospatial → same-city fallback; `meta.strategy` says which was used |
| `GET` | `/search` | `?q=&type=all\|destinations\|cities\|states\|categories` |
| `GET` | `/stats` | Public counts |

Public endpoints only ever return `published` content. Unpublished records 404 and are
excluded from listings, search, and other destinations' nearby lists.

### Authentication

| Method | Endpoint | Notes |
|---|---|---|
| `POST` | `/auth/login` | Sets an httpOnly cookie and returns a bearer token. Rate limited to 5 failures / 15 min |
| `POST` | `/auth/logout` | Clears the cookie |
| `GET` | `/auth/me` | Current user |

There is no registration endpoint. Admin accounts are created by the seed script or by an
existing admin.

### Admin (authentication required)

Roles: **editor** may create/edit destinations, publish, and manage images. **admin** may do
all of that plus verify, delete, and manage states, cities and categories.

| Method | Endpoint | Role |
|---|---|---|
| `GET` | `/admin/stats` | editor |
| `GET` `POST` | `/admin/destinations` | editor |
| `GET` `PUT` | `/admin/destinations/:id` | editor |
| `DELETE` | `/admin/destinations/:id` | **admin** |
| `PATCH` | `/admin/destinations/:id/verify` | **admin** |
| `PATCH` | `/admin/destinations/:id/publish` | editor |
| `POST` | `/admin/destinations/:id/images` | editor |
| `DELETE` | `/admin/destinations/:id/images/:imageId` | editor |
| `GET` `POST` `PUT` `DELETE` | `/admin/states[/:id]` | **admin** |
| `GET` `POST` `PUT` `DELETE` | `/admin/cities[/:id]` | **admin** |
| `GET` `POST` `PUT` `DELETE` | `/admin/categories[/:id]` | **admin** |
| `PATCH` | `/admin/categories/:id/active` | **admin** — disable instead of deleting |

### Status codes

`200` OK · `201` Created · `204` No Content · `400` malformed reference or JSON ·
`401` missing/invalid session · `403` wrong role · `404` not found ·
`409` duplicate, or delete blocked by dependent records · `422` validation failure ·
`429` rate limited · `500` unexpected

Deleting a state, city or category that still has dependent records returns **409** with the
counts, rather than orphaning them.

---

## Admin Dashboard

Sign in at [`/admin`](http://localhost:3000/admin) with the account created by the seed script.

| Section | Purpose |
|---|---|
| Dashboard | Catalogue totals, moderation queue, verification progress |
| Destinations | Filterable table; create, edit, publish, verify, delete, manage images |
| States / Cities / Categories | Reference data management (**admin** role only) |

### Roles

| | editor | admin |
|---|---|---|
| Create and edit destinations | Yes | Yes |
| Publish / unpublish | Yes | Yes |
| Manage images | Yes | Yes |
| **Verify content** | No | Yes |
| Delete destinations | No | Yes |
| Manage states, cities, categories | No | Yes |

Verification is deliberately withheld from the role that authors content — the check that
PRD §31's accuracy target depends on is performed by someone other than the writer.

### Creating additional accounts

There is no sign-up page and no user-management UI; PRD §18 does not scope one, and leaving
account creation out of the application removes it as an attack surface entirely. Provision
accounts from the command line instead:

```bash
node src/seeds/create-user.js --email=someone@example.com --name="Some One" --role=editor
```

Run it from `backend/`. Omit `--password` to have a strong one generated and printed once.
An existing account is never modified.

### How the admin session works

The JWT is held in a **same-origin httpOnly cookie** set by the Next.js server, never by
client JavaScript. Mutations run as Server Actions, which read that cookie server-side and
forward a Bearer token to the API — so the token never reaches the browser, and Next's
Origin/Host check on every action makes CSRF structurally impossible.

Three layers guard the admin, and only the last one is a security boundary:

1. `proxy.ts` — redirects when no session cookie is present. Convenience only; a forged
   cookie passes it.
2. The dashboard layout — calls `/auth/me`, so an invalid, expired or revoked token and any
   deactivated account are caught here.
3. **The Express API** — authenticates and authorises every `/admin` request. This is the
   boundary that actually enforces access.

## Security

`.env` files are gitignored and were excluded **before the first dependency was installed**, so
no secret has ever entered git history. Passwords are hashed with bcrypt, admin routes are
protected server-side with JWT plus role checks, all input is validated server-side with Zod,
and errors are sanitised before reaching a client. The full checklist is in
[ARCHITECTURE.md §10](ARCHITECTURE.md).

---

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Analysis & architecture | Complete |
| 2 | Project initialization | Complete |
| 3 | Database models, indexes, seed data | Complete |
| 4 | Backend APIs, auth, search, admin CRUD | Complete |
| 5 | Public frontend pages | Complete |
| 6 | Admin dashboard | Complete |
| 7 | Responsive, accessibility, SEO, performance | Complete |
| 8 | Testing | Complete |
| 9 | Deployment & documentation | Not started |

Post-launch enhancements are listed in [ARCHITECTURE.md](ARCHITECTURE.md); the Phase 1
architecture is designed so they can be added without restructuring.
