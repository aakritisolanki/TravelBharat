# TravelBharat — Architecture & Implementation Plan

**Status:** Phase 1 (Analysis) — awaiting owner approval
**Date:** 2026-08-08
**Author:** Engineering

---

## 0. Workspace Findings

| Check | Result |
|---|---|
| `D:\TravelBharat` exists | Yes |
| Existing project code | **None.** Only `.claude/settings.local.json` (tooling config) |
| Git repository | **Not initialised** |
| Node.js | v22.16.0 |
| npm | v11.6.0 |
| Git | v2.41.0 |
| Docker | Installed (Docker Desktop) |
| Local MongoDB (`mongod`) | Not on PATH |
| Local PostgreSQL (`psql`) | Not on PATH |

**Conclusion:** This is a clean greenfield build. Nothing to preserve, nothing to overwrite. No local database server is installed — see Risk R-1 for how we handle this.

---

## 1. Recommended Frontend Framework — **Next.js 16 (App Router)**

> **Amended in Phase 2.** This section originally said Next.js 15. `create-next-app@latest`
> installed **Next.js 16.3.0 / React 19.2.8 / Tailwind v4**, which are the current stable
> releases. Accepted rather than pinned back — the reasoning below is unchanged by the
> major version, and pinning to 15 would mean fighting the toolchain for no benefit.
> The concrete deltas are recorded in **§18 (Phase 2 Amendments)**.

### Decision
Use **Next.js (App Router) with React 19 and TypeScript**, not a plain React SPA.

### Why

The PRD makes SEO a *major requirement* (§22) and targets sub-2s loads (§26). TravelBharat is a read-heavy content encyclopedia where nearly every page is public, indexable, and slow-changing. That profile maps almost exactly onto server-rendered React.

| Requirement | Plain React (Vite SPA) | Next.js App Router |
|---|---|---|
| Indexable destination/state/city pages | Needs prerender service or SSR bolt-on | Native — server components render HTML |
| Dynamic `<title>`, meta description, Open Graph, canonical | Manual, client-side, often missed by crawlers | `generateMetadata()` per route |
| Sitemap + robots | Hand-rolled | `sitemap.ts` / `robots.ts` conventions |
| SEO-friendly nested URLs | Router config | File-system routing matches the URL hierarchy 1:1 |
| Image optimisation (§16, §26) | Manual / third-party | `next/image` — resize, AVIF/WebP, lazy-load, CLS-safe |
| Code splitting, route-level loading | Manual `React.lazy` | Automatic + `loading.tsx` convention |
| Caching content that rarely changes | Client cache only | ISR / `revalidate` — pages served from cache, regenerated on a timer |
| Minimal client JS (§26) | Whole app ships to client | Server components ship **zero** JS for static content |

The URL hierarchy required by §21 — `/india/rajasthan/jaipur/amer-fort` — maps directly to the App Router file tree, which keeps routing declarative instead of configured.

**Both options are in the company's allowed list** ("React.js OR Next.js"), so this is a selection within the mandated stack, not a deviation.

### Cost of this choice
Next.js has a steeper mental model (server vs. client components, caching semantics) and a heavier build. Accepted — the SEO and performance requirements are non-negotiable in the PRD, and hand-rolling SSR onto a React SPA is strictly more work for a worse result.

### Related decision: does Next.js replace Express?
**No.** The PRD mandates Node.js + Express.js as the backend (§5). We keep them as **two separate applications**:

- **Next.js** — presentation only. Server components `fetch()` from the Express API during render.
- **Express** — the single source of truth for all data access, business logic, auth, and validation.

Next.js API routes are deliberately **not** used for business logic. They are used only for two narrow purposes: the admin BFF proxy (§7.3) and `sitemap.ts`/`robots.ts`.

This is honest about a trade-off: server-side rendering introduces one extra network hop (Next server → Express). We mitigate it with ISR — most public pages are rendered once per revalidation window, not per request. See §12.

---

## 2. Recommended Database — **MongoDB (with Mongoose)**

### Decision
**MongoDB Atlas**, accessed through **Mongoose** for schema enforcement.

### Why

The core entity — Destination — is a document with genuinely variable shape:

- `images[]` — a nested array of `{ url, caption, alt, credit }` objects
- `timings` / `entryFee` — present for Amer Fort, absent for a beach or a hill station
- `historicalSignificance` — meaningful for heritage, meaningless for nature
- `coordinates` — geospatial, and we want radius queries for "Nearby Attractions"

In PostgreSQL this is either a JSONB column (which forfeits the relational benefit anyway) or four extra join tables for what is conceptually one document. Reading one destination page becomes a 5-table join; in MongoDB it is a single indexed document read plus one populate.

Two specific capabilities settle it:

1. **`$text` index across name / city / state / category / description** gives us §14's global search with relevance scoring, no extra search infrastructure. Postgres `tsvector` is comparable but requires more setup and a trigger to stay current.
2. **`2dsphere` index on coordinates** gives us `$near` for §12's "Nearby Attractions" as a first-class query rather than a hand-written haversine.

Deployment also favours it: **MongoDB Atlas has a genuinely usable free tier (M0)**, whereas managed Postgres generally does not. That matters for a Phase-1 build.

### The counter-argument, stated fairly
Our data *is* relational: `State 1—N City 1—N Destination`, plus `Category 1—N Destination`. MongoDB does not enforce those foreign keys. A deleted state can orphan cities.

**Mitigation (not hand-waving):**
- All cross-entity references are Mongoose `ObjectId` refs with `ref:` declared.
- The **service layer** performs explicit referential-integrity checks before every delete — `deleteState()` counts dependent cities and destinations and returns **409 Conflict** if any exist. This satisfies §18's "do not allow deletion if it would violate relationships."
- Every create/update validates that the referenced `stateId` / `cityId` / `categoryId` actually exists, and that `city.state === destination.state`.

This is ~40 lines of service code and is enforced in exactly one place. Acceptable in exchange for the document-modelling and search benefits.

### Denormalisation policy
Destinations store **refs**, not copies, for state/city/category. The one deliberate exception is a small set of **cached counters** (`State.destinationCount`, `State.cityCount`, `City.destinationCount`) recomputed on write, so listing pages don't run N aggregate queries. This is a bounded, well-understood trade and is documented in the model files.

---

## 3. Backend Architecture

Strict layering, per §7. No business logic in route files.

```
HTTP Request
  ↓
routes/          Express Router. Path + HTTP verb + middleware chain only.
  ↓
middleware/      auth (JWT verify) → requireRole → validate(zodSchema) → rateLimit
  ↓
controllers/     Parse validated req → call service → shape the JSON envelope.
                 No DB access. No business rules. Thin.
  ↓
services/        ALL business logic. Referential integrity. Slug generation.
                 Counter recomputation. Query building. Throws typed AppError.
  ↓
models/          Mongoose schemas, indexes, virtuals, hooks.
  ↓
MongoDB (Atlas)
```

Every route's error path terminates in a **single centralised error handler** (`middleware/errorHandler.js`) which:
- maps `AppError` subclasses to status codes (400/401/403/404/409/422/500),
- maps Mongoose `ValidationError` → 422 and `CastError` → 400,
- maps duplicate-key (E11000) → 409,
- logs the full error server-side,
- returns **only** `{ success: false, message }` to the client — never a stack trace, never a driver message (§29, §34).

### Response envelope (§27)

```jsonc
// Success
{ "success": true, "data": { }, "message": "Destination retrieved successfully" }

// Success, paginated
{ "success": true, "data": [ ], "meta": { "page": 1, "limit": 12, "total": 143, "totalPages": 12 } }

// Error
{ "success": false, "message": "Destination not found" }
```

Produced by two helpers (`sendSuccess`, `sendError`) so the shape cannot drift.

---

## 4. Database Schema

### 4.1 `User`
Admins only in Phase 1. No public user accounts (§4 — user accounts are out of scope).

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | required |
| `email` | String | required, unique, lowercase, **indexed** |
| `passwordHash` | String | bcrypt, cost 12. `select: false` — never returned by default |
| `role` | String | enum `['admin','editor']`, default `'editor'` |
| `isActive` | Boolean | default `true` — disable without deleting |
| `lastLoginAt` | Date | |
| `createdAt` / `updatedAt` | Date | `timestamps: true` |

A `toJSON` transform strips `passwordHash` and `__v` unconditionally — defence in depth against §19's "never expose password hashes."

**Roles:** `admin` = full access including user/state/category management and destroys. `editor` = create/edit destinations, cannot verify or delete. Gives us real role-based authorization (§18) rather than a single hardcoded account.

### 4.2 `State`
Covers both States and Union Territories.

| Field | Type | Notes |
|---|---|---|
| `name` | String | required, unique |
| `slug` | String | required, unique, **indexed** — e.g. `rajasthan` |
| `type` | String | enum `['state','union-territory']` |
| `capital` | String | |
| `region` | String | enum `['north','south','east','west','northeast','central']` — powers "Explore India" grouping |
| `shortDescription` | String | max 300 |
| `description` | String | |
| `heroImage` | `Image` subdoc | |
| `bestTimeToVisit` | String | |
| `languages` | [String] | |
| `cityCount` | Number | cached counter |
| `destinationCount` | Number | cached counter |
| `featured` | Boolean | drives the homepage "Featured States" section |
| `published` | Boolean | default `true` |

### 4.3 `City`

| Field | Type | Notes |
|---|---|---|
| `name` | String | required |
| `slug` | String | required, **unique compound with `state`** |
| `state` | ObjectId → State | required, **indexed** |
| `shortDescription` / `description` | String | |
| `heroImage` | `Image` subdoc | |
| `coordinates` | `{ type:'Point', coordinates:[lng,lat] }` | GeoJSON, **2dsphere index** |
| `destinationCount` | Number | cached counter |
| `featured` / `published` | Boolean | |

`slug` is unique *within* a state — so `hyderabad` under Telangana and a same-named city elsewhere cannot collide globally. Index: `{ state: 1, slug: 1 }` unique.

### 4.4 `Category`
**Not hardcoded anywhere in the frontend** (§13). Categories are data.

| Field | Type | Notes |
|---|---|---|
| `name` | String | required, unique |
| `slug` | String | required, unique, **indexed** |
| `description` | String | |
| `icon` | String | icon key, resolved via a lookup map with a safe fallback |
| `colorAccent` | String | hex, for card badges |
| `isActive` | Boolean | default `true` — disable rather than delete (§18) |
| `sortOrder` | Number | |
| `destinationCount` | Number | cached counter |

Seeded with Heritage, Nature, Religious, Adventure. Adding Wildlife/Beach/Hill Station later is a database insert, no code change.

### 4.5 `Destination` — the core entity

| Field | Type | Notes |
|---|---|---|
| `name` | String | required |
| `slug` | String | required, **unique compound with `city`** |
| `state` | ObjectId → State | required, **indexed** (denormalised ref for direct state-level queries without a join through City) |
| `city` | ObjectId → City | required, **indexed** |
| `category` | ObjectId → Category | required, **indexed** |
| `shortDescription` | String | required, max 300 — used on cards and as the meta description |
| `description` | String | required — full overview |
| `historicalSignificance` | String | optional |
| `bestTimeToVisit` | `{ months: [String], note: String }` | structured, not free text, so it can be filtered later |
| `entryFee` | `{ indian: String, foreign: String, note: String }` | strings, because real fees are "₹100 (₹50 for students)" |
| `timings` | `{ open: String, close: String, closedOn: [String], note: String }` | |
| `location` | String | human-readable address |
| `coordinates` | `{ type:'Point', coordinates:[lng,lat] }` | optional; **2dsphere index** |
| `images` | [`Image`] | see 4.6 |
| `nearbyAttractions` | [ObjectId → Destination] | explicit curated links |
| `tags` | [String] | free-form, feeds search |
| `sources` | [`{ label, url }`] | **provenance for §31 data accuracy** |
| `verified` | Boolean | default `false` |
| `verifiedBy` / `verifiedAt` | ObjectId / Date | audit trail |
| `published` | Boolean | default `false` |
| `featured` / `lesserKnown` | Boolean | drive the homepage sections |
| `viewCount` | Number | for "Popular Destinations" ordering |

### 4.6 `Image` (embedded subdocument, reused everywhere)

```js
{ url: String, publicId: String, caption: String, alt: String, credit: String, isPrimary: Boolean }
```

`alt` is **required** — enforced at the schema level so §25's accessibility requirement cannot be skipped by an admin in a hurry. `publicId` is the Cloudinary handle needed for deletion.

### 4.7 Indexes

```js
// Destination
{ slug: 1, city: 1 }              // unique
{ state: 1, published: 1 }
{ city: 1, published: 1 }
{ category: 1, published: 1 }
{ state: 1, city: 1, category: 1, published: 1 }   // composable filters (§15)
{ coordinates: '2dsphere' }                         // nearby
{ featured: 1, published: 1 }
{ verified: 1, published: 1 }                       // admin dashboard metrics
{ name:'text', shortDescription:'text', tags:'text', location:'text' }  // §14 search
  // weights: name 10, tags 5, location 3, shortDescription 1
```

The public query layer **always** applies `{ published: true }`. That filter is added inside the service, not the controller, so no endpoint can forget it.

### 4.8 Rejected entity
`DestinationImages` as a separate collection (offered as optional in §20) is **not** used. Images are embedded — they are always read with their parent, never queried independently, and the array is small (< 20). A separate collection would add a join for zero benefit.

---

## 5. API Architecture

Base: `/api/v1` — versioned from day one so future phases can evolve without breaking deployed clients.

### Public — no auth

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/states` | List states/UTs. `?type=&region=&featured=&page=&limit=` |
| `GET` | `/states/:slug` | One state + cities + top destinations |
| `GET` | `/cities` | `?state=&featured=&page=&limit=` |
| `GET` | `/cities/:stateSlug/:citySlug` | One city + its destinations |
| `GET` | `/categories` | Active categories with counts |
| `GET` | `/categories/:slug` | One category + its destinations |
| `GET` | `/destinations` | **The workhorse.** `?state=&city=&category=&featured=&lesserKnown=&sort=&page=&limit=` |
| `GET` | `/destinations/:stateSlug/:citySlug/:slug` | Full detail + populated nearby |
| `GET` | `/destinations/:id/nearby` | Geo `$near`, falls back to same-city if no coords |
| `GET` | `/search` | `?q=&type=&page=&limit=` — `$text` across destinations, cities, states |
| `GET` | `/stats` | Public counts for the homepage |

### Auth

| Method | Path | |
|---|---|---|
| `POST` | `/auth/login` | Rate-limited: 5 attempts / 15 min / IP |
| `POST` | `/auth/logout` | Clears the cookie |
| `GET` | `/auth/me` | Current admin |

No public registration endpoint. Admins are created by the seed script and by an existing `admin` via `/admin/users`. This removes an entire class of attack surface.

### Admin — `authenticate` + `requireRole` on every route

| Method | Path | Role |
|---|---|---|
| `GET` | `/admin/stats` | any |
| `GET/POST/PUT/DELETE` | `/admin/destinations[/:id]` | editor / **delete: admin** |
| `PATCH` | `/admin/destinations/:id/verify` | **admin** |
| `PATCH` | `/admin/destinations/:id/publish` | editor |
| `POST/DELETE` | `/admin/destinations/:id/images[/:imageId]` | editor |
| `GET/POST/PUT/DELETE` | `/admin/states[/:id]` | **admin** |
| `GET/POST/PUT/DELETE` | `/admin/cities[/:id]` | **admin** |
| `GET/POST/PUT/PATCH` | `/admin/categories[/:id]` | **admin** (`PATCH` = toggle active; no hard delete) |
| `GET/POST/PATCH` | `/admin/users[/:id]` | **admin** |

Admin listing endpoints deliberately return **unpublished and unverified** records — that is their purpose — and are the only place that bypass the `published: true` filter.

### Status codes
`200` OK · `201` Created · `204` No Content (delete) · `400` malformed id/query · `401` missing/invalid JWT · `403` wrong role · `404` not found · `409` slug conflict *or* delete blocked by dependents · `422` schema validation failure · `429` rate limited · `500` unexpected.

---

## 6. Frontend Route Structure

```
/                                          Homepage
/explore                                   Explore India — states & UTs, grouped by region
/india/[state]                             State page          → /india/rajasthan
/india/[state]/[city]                      City page           → /india/rajasthan/jaipur
/india/[state]/[city]/[destination]        Destination detail  → /india/rajasthan/jaipur/amer-fort
/categories                                All categories
/categories/[slug]                         Destinations in a category
/search?q=&state=&city=&category=&page=    Search + filter results
/about                                     Static
/not-found, /error                         Convention files
```

This satisfies §21 exactly: no `?id=` URLs anywhere in the public surface.

### Rendering strategy per route

| Route | Strategy | Why |
|---|---|---|
| `/` | ISR, `revalidate: 3600` | Content changes hourly at most |
| `/explore`, `/categories` | Static + ISR | Near-immutable |
| `/india/[state]` | ISR + `generateStaticParams` | ~36 states — prerender all at build |
| `/india/[state]/[city]` | ISR, on-demand | Too many to prerender; cached after first hit |
| `/india/[state]/[city]/[dest]` | ISR, on-demand | Same |
| `/search` | Dynamic (server component reading `searchParams`) | Query-dependent, but still server-rendered so results are indexable and JS-light |
| `/admin/*` | Client, `dynamic = 'force-dynamic'`, `noindex` | Auth-gated, never cached |

**Filters use URL search params as the single source of truth** (§15). No client state library. Changing a filter is a shallow `router.push` → the server component re-renders with new data. Filters become shareable/bookmarkable URLs for free, and the back button works correctly.

Only four things are client components: the search box (debounced typeahead), the filter controls, the gallery lightbox, and the Leaflet map. Everything else ships zero JavaScript.

---

## 7. Admin Route Structure

```
/admin/login                     Public. Redirects to /admin if already authed.
/admin                           Dashboard — metrics from GET /admin/stats
/admin/destinations              Table: search, filter, paginate, bulk verify/publish
/admin/destinations/new          Create form
/admin/destinations/[id]         Edit form + image manager + nearby-attraction picker
/admin/states                    List + inline create/edit
/admin/states/[id]               Edit
/admin/cities                    List + inline create/edit (state-scoped)
/admin/cities/[id]               Edit
/admin/categories                List + create/edit + enable/disable toggle
/admin/users                     admin role only
```

### 7.1 Route protection — three layers

1. **Next.js proxy** (`proxy.ts` — the `middleware.ts` convention is deprecated in Next 16) — checks for the session cookie on `/admin/*` and redirects to `/admin/login` if absent. *UX only. Not security.*
2. **Server-side check** in the admin layout — calls `/auth/me`; a valid cookie that fails verification redirects out.
3. **Express** — `authenticate` + `requireRole` on every `/api/v1/admin/*` route. **This is the actual security boundary.** Layers 1 and 2 exist to avoid flashing an empty dashboard, and are assumed bypassable.

### 7.2 Auth mechanism
JWT (HS256, 8h expiry, `{ sub, role }`) in an **httpOnly, Secure, SameSite cookie**. Not `localStorage` — that is XSS-readable.

### 7.3 The cross-origin problem, and the chosen solution
The frontend (`travelbharat.vercel.app`) and API (`api.travelbharat.…`) are different origins. A cookie usable across them needs `SameSite=None`, which re-opens CSRF.

**Chosen: a thin BFF proxy.** Admin browser calls Next.js route handlers at `/api/admin/*`; those handlers run server-side, attach the JWT, and forward to Express. The session cookie is then **same-origin** (`SameSite=Lax`, which blocks CSRF by construction) and the JWT never reaches the browser at all.

Cost: one small generic proxy handler (~50 lines), used only by admin. Public pages call Express directly and are unaffected. I judged this worth it over `SameSite=None` + a custom-header CSRF guard, because it removes the class of bug rather than mitigating it.

---

## 8. Folder Structure

```
travelbharat/
├── ARCHITECTURE.md
├── README.md
├── .gitignore
├── .env.example
│
├── backend/
│   ├── src/
│   │   ├── config/          db.js · env.js (validated at boot) · cloudinary.js · logger.js
│   │   ├── models/          User · State · City · Category · Destination · schemas/image.js
│   │   ├── routes/          index.js · public/ · auth.routes.js · admin/
│   │   ├── controllers/     one per resource
│   │   ├── services/        destination · state · city · category · auth · search · stats · storage
│   │   ├── middleware/      authenticate · requireRole · validate · rateLimit · errorHandler · notFound
│   │   ├── validators/      Zod schemas, one file per resource
│   │   ├── utils/           AppError · apiResponse · slugify · pagination · asyncHandler
│   │   ├── seeds/           seed.js · data/{states,cities,categories,destinations}.json
│   │   ├── app.js           Express app — testable without listening
│   │   └── server.js        Boot + graceful shutdown
│   ├── tests/               Vitest + Supertest
│   ├── .env.example · .eslintrc · package.json
│
└── frontend/
    ├── src/
    │   ├── app/
    │   │   ├── layout.tsx · page.tsx · sitemap.ts · robots.ts · not-found.tsx
    │   │   ├── explore/ · categories/ · search/
    │   │   ├── india/[state]/[city]/[destination]/
    │   │   ├── admin/(auth)/login/ · admin/(dashboard)/{...}
    │   │   └── api/admin/[...path]/route.ts     ← BFF proxy
    │   ├── components/
    │   │   ├── ui/          Button · Card · Input · Select · Badge · Skeleton · EmptyState · Pagination
    │   │   ├── layout/      Header · Footer · MobileNav · Breadcrumbs
    │   │   ├── destination/ DestinationCard · Gallery · QuickInfo · NearbyGrid · MapView
    │   │   ├── search/      SearchBar · FilterPanel · ActiveFilters
    │   │   └── admin/       DataTable · DestinationForm · ImageManager · StatCard
    │   ├── lib/             api.ts (typed fetch wrapper) · seo.ts · format.ts · cn.ts
    │   ├── types/           Shared TS interfaces mirroring the API contract
    │   ├── hooks/           useDebounce · useMediaQuery
    │   └── styles/          globals.css + design tokens
    ├── public/              logo.svg · favicon · og-default.jpg
    ├── proxy.ts · next.config.ts · package.json
    │                        (No tailwind.config.ts — Tailwind v4 is configured
    │                         CSS-first via @theme in src/styles/globals.css)
```

Two `package.json` files, no monorepo tooling. Turborepo/pnpm workspaces would be overhead for two apps that share only a types file (§6 — prefer the simplest professional solution).

---

## 9. Required Dependencies — every one justified

### Backend
| Package | Why it is necessary |
|---|---|
| `express` (v5) | Mandated by the PRD |
| `mongoose` | Schema enforcement, indexes, population, hooks over MongoDB |
| `zod` | Server-side validation of body/params/query (§28). Chosen over Joi/express-validator because the same schemas give us TypeScript types for free |
| `bcryptjs` | Password hashing — the bcrypt algorithm, explicitly required (§19). **Amended in Phase 2:** the native `bcrypt` package needs node-gyp + Visual Studio Build Tools on Windows and a compile step in every deployment image. `bcryptjs` v3 is a pure-JS implementation of the same algorithm producing interoperable `$2b$` hashes, with the same `hash`/`compare` API. Same security property, one fewer build-toolchain dependency |
| `jsonwebtoken` | JWT signing/verification — explicitly required (§19) |
| `helmet` | Secure HTTP headers (§19) |
| `cors` | Origin allowlist (§19) |
| `express-rate-limit` | Login brute-force + general API throttling (§19) |
| `cookie-parser` | Read the httpOnly auth cookie |
| `dotenv` | Env loading |
| `cloudinary` | Image storage + transformation (see §11) |
| `multer` | Multipart parsing for admin uploads, with size/MIME limits |
| `pino` + `pino-http` | Structured logs. `console.log` is not a production logging strategy |
| **dev:** `nodemon`, `vitest`, `supertest`, `eslint`, `prettier` | |

### Frontend
| Package | Why it is necessary |
|---|---|
| `next`, `react`, `react-dom` | Framework |
| `typescript`, `@types/*` | See §14 R-5 |
| `tailwindcss` | Allowed by the PRD; utility-first suits a bespoke design system better than Bootstrap's opinionated components (§24 explicitly warns against a generic Bootstrap look) |
| `leaflet` + `react-leaflet` | Maps (§17). Free, no API key, no billing |
| `lucide-react` | Icon set — tree-shaken SVG components. Avoids hand-maintaining ~40 inline SVGs |
| `clsx` + `tailwind-merge` | Conditional class composition without string-concat bugs |
| **dev:** `eslint`, `eslint-config-next`, `prettier`, `prettier-plugin-tailwindcss` | |

### Deliberately NOT installed
- **Redux / Zustand / Jotai** — URL search params + server components cover all our state needs (§6).
- **TanStack Query** — server components handle public data fetching; admin CRUD is simple enough for `fetch` + `router.refresh()`. Revisit only if it becomes painful.
- **Axios** — native `fetch` is universal in Node 22 and integrates with Next's caching layer. Axios would bypass it.
- **express-mongo-sanitize** — largely unmaintained and incompatible with Express 5's immutable `req.query`. We prevent NoSQL injection more reliably by Zod-coercing every input to a primitive before it reaches Mongoose, so an object like `{$ne: null}` never survives validation.
- **Framer Motion** — §24 warns against excessive animation. CSS transitions are enough.
- **A component library (MUI/shadcn/Chakra)** — §24 explicitly wants a non-generic look; we build ~10 small primitives instead.

---

## 10. Security Considerations (§19, §34)

| Control | Implementation |
|---|---|
| Password storage | bcrypt cost 12; `passwordHash` is `select: false` + stripped in `toJSON` |
| Auth | JWT HS256, 8h expiry, httpOnly + Secure + SameSite=Lax cookie via BFF |
| Authorization | `requireRole` middleware; destructive + verify actions are `admin`-only |
| Route protection | Enforced in Express — the frontend guard is UX, not security |
| Input validation | Zod on body, params, **and** query for every route. Server-side is authoritative |
| NoSQL injection | Zod primitive coercion + `mongoose.isValidObjectId` on every id |
| XSS | React auto-escapes; **no `dangerouslySetInnerHTML` anywhere**; admin rich text is stored and rendered as plain text in Phase 1 |
| CSRF | Structurally eliminated by same-origin `SameSite=Lax` cookie (§7.3) |
| Headers | `helmet` with a CSP allowing only self + the Cloudinary/OSM tile hosts |
| CORS | Explicit origin allowlist from env. Never `*` with credentials |
| Rate limiting | Login 5/15min/IP; global 100/15min/IP; admin writes 30/min |
| File uploads | Multer: 5 MB cap, MIME allowlist (jpeg/png/webp/avif), **magic-byte check** not just extension, filename never trusted |
| Secrets | `.env` gitignored from the first commit; `.env.example` has placeholder values only; env schema validated at boot so a missing `JWT_SECRET` fails fast rather than silently signing with `undefined` |
| Error leakage | Centralised handler returns a sanitised message; stack traces logged server-side only |
| Dependencies | `npm audit` in CI; no unmaintained packages |

---

## 11. Image Strategy

**Cloudinary**, behind a `services/storage.js` interface with two drivers:
- `cloudinary` (production) — signed server-side uploads, auto format/quality transforms
- `local` (development) — writes to `backend/uploads/`, gitignored

Driver selected by `STORAGE_DRIVER` env var. This is one small interface, and it means development needs no Cloudinary account while production gets a CDN. Uploads always go **through Express** (never a browser→Cloudinary unsigned upload) so the API key never leaves the server and every file passes our validation.

Delivery uses `next/image` with Cloudinary hosts in `next.config.ts` `remotePatterns` — giving responsive `srcset`, AVIF/WebP, lazy loading, and blur placeholders (§16, §26).

**Open item (D-2):** seed data needs real photographs. I will not invent image URLs. See §14 R-3.

---

## 12. SEO & Performance Strategy

### SEO (§22)
- `generateMetadata()` on every dynamic route → title, description (from `shortDescription`), canonical, Open Graph image (primary destination image), Twitter card.
- Root `metadata` with `metadataBase`, title template `%s | TravelBharat`.
- `app/sitemap.ts` generates entries for all published states, cities, and destinations from the API, cached.
- `app/robots.ts` allows all public routes, **disallows `/admin` and `/api`**.
- JSON-LD structured data: `TouristAttraction` on destination pages, `BreadcrumbList` on all nested routes, `Place` on city/state pages. This is what actually earns rich results.
- Semantic HTML: one `<h1>` per page, correct heading order, `<nav>`/`<main>`/`<article>`/`<footer>`, `<time>` where relevant.
- Every image `alt` is schema-required, so no destination can ship without it.

### Performance (§26) — target ≤ 2s
- **ISR** — public pages served from cache; a destination page hit is usually zero database queries. *Next 16 offers two caching models — see decision **D-5** in §15.*
- **Server components** — content pages ship no React runtime for the content itself.
- **`next/image`** — AVIF/WebP, correct `sizes`, `priority` on the hero only, lazy everywhere else.
- **Pagination everywhere** — default 12/page. No endpoint returns an unbounded array (§26: "do not load all Indian destinations on the homepage").
- **Field projection** — list endpoints return only card fields, not full `description`/`images[]`.
- **Compound indexes** matched to the exact filter combinations of §15.
- **`lean()`** on all read-only Mongoose queries — skips hydration.
- **Dynamic import** for Leaflet (`ssr: false`) — the map bundle loads only on destination pages that have coordinates.
- **Debounced** search input (300ms) with request cancellation.

---

## 13. UI / Design Direction (§24, §41)

A restrained, editorial design — closer to a museum publication than a travel-deals site.

- **Palette:** warm sandstone / terracotta as the primary accent (drawn from Rajasthani and Mughal architecture), deep indigo as the secondary, generous warm-neutral backgrounds. Two accents total. No gradients.
- **Type:** a humanist serif for display headings (editorial authority), a clean geometric sans for UI and body. Two families, strict scale.
- **Motif:** a single subtle jaali/arch-derived divider and card corner treatment, used sparingly as punctuation — never as wallpaper.
- **Layout:** photography-forward, generous whitespace, 8pt spacing scale, `max-w-7xl` content column, cards with restrained radii and a single soft shadow level.
- **Motion:** opacity/transform transitions under 200ms only, all wrapped in `prefers-reduced-motion`.
- **Accessibility (§25):** WCAG AA contrast verified on the palette before build, visible focus rings (never `outline: none` without a replacement), full keyboard operability including the gallery lightbox and mobile nav, labelled form controls, skip-to-content link, ARIA only where semantics are genuinely absent.
- **Mobile-first**, built at 375px and enhanced upward. Admin tables become card lists below `md` rather than horizontally-scrolling tables.

---

## 14. Risks, Ambiguities & Trade-offs

| # | Risk / Ambiguity | Impact | Proposal |
|---|---|---|---|
| **R-1** | **No local database installed.** Neither `mongod` nor `psql` is on PATH. | Blocks Phase 3 | Two options: (a) **MongoDB Atlas M0 free tier** — recommended, matches production exactly, needs a free signup; (b) **Docker** — `mongo:7` container, works fully offline, Docker Desktop is already installed. **I recommend (b) for development + (a) for production.** *Needs your decision — D-1.* |
| **R-2** | **Content accuracy vs. §31's ≥95% target.** §18 forbids fabricating tourism facts, but no verified dataset has been supplied. | Data quality | Seed only widely-documented, uncontroversial facts (Amer Fort is in Jaipur, Rajasthan; it is a hill fort; UNESCO-listed 2013). **Every seeded record ships `verified: false` with a `sources[]` array**, and volatile fields (exact entry fees, current timings) are seeded as `null` with an admin-facing note rather than guessed. The 95% target is met by *admin verification*, not by generation. Flagging plainly: **I cannot certify 95% accuracy on generated content.** |
| **R-3** | **No image assets.** A tourism site is unusable without photographs, and I will not invent image URLs. | Blocks visual work | Options: (a) you supply an image set; (b) Wikimedia Commons URLs with a populated `credit` field (correct licensing, but hotlinking is discouraged — we'd re-upload to Cloudinary); (c) build with a designed SVG placeholder system and swap real images in later. **Recommend (c) for Phases 2–6, then (a) or (b) before deployment.** *Needs your decision — D-2.* |
| **R-4** | **Backend deployment target.** §5 allows AWS/Vercel/Netlify. Vercel/Netlify are frontend-oriented; a persistent Express server fits AWS best, but AWS costs money and takes setup. | Phase 9 | Recommend **Vercel (frontend) + AWS App Runner or Elastic Beanstalk (Express) + MongoDB Atlas**. If AWS is unavailable, Render/Railway free tiers work identically — but that would be a stack deviation needing your sign-off. *Flag for Phase 9 — D-3.* |
| **R-5** | **TypeScript is not named in the PRD** (§5 says "JavaScript"). | Process | TypeScript is a superset of JavaScript, not a different technology, and Next.js defaults to it. It catches the exact class of bug that hurts most here — API contract drift between two separately-deployed apps. **Recommend TypeScript for the frontend and JavaScript for the backend** (backend gains less; Mongoose typing adds real friction). If you prefer plain JS throughout, say so and I will use JSDoc types instead. *Needs your decision — D-4.* |
| **R-6** | **Two-app deployment adds a network hop** for server-rendered pages. | Latency | Mitigated by ISR (most requests never reach Express) and by co-locating both in the same region. Accepted consequence of the mandated Express requirement. |
| **R-7** | **MongoDB does not enforce referential integrity.** | Data integrity | Service-layer guards + 409 on constrained deletes (§2). Real but bounded. |
| **R-8** | **"Nearby Attractions" is ambiguous** — curated links (§20 lists a `nearbyAttractions` field) or geographic proximity (§12 implies a radius)? | Feature | Implement **both**: the curated `nearbyAttractions[]` array renders first; if empty, fall back to a `2dsphere` `$near` query within 25 km; if there are still no coordinates, fall back to same-city destinations. Never an empty section. Proceeding on this reading unless you object. |
| **R-9** | **Bulk import** (§33) is "not necessarily Phase 1". | Scope | **Deferring it.** The seed script already parses validated JSON through the same service layer, so a future admin CSV upload reuses that path with no restructuring. |
| **R-10** | **Git is not initialised** and §38 requires meaningful commits. | Process | `git init` + `.gitignore` (with `.env` excluded) will be the **first action of Phase 2**, before any dependency is installed, so no secret can ever enter history. |

---

## 15. Decisions I Need From You

| ID | Question | My recommendation |
|---|---|---|
| **D-1** | Development database: Docker MongoDB, or Atlas M0 free tier? | **Docker for dev, Atlas for production** |
| **D-2** | ~~Images for seed data~~ — **RESOLVED**: use real photographs from an online source | **Wikimedia**, implemented — see §19 |
| **D-3** | Backend host — do you have an AWS account available? | Decide at Phase 9, not now |
| **D-4** | TypeScript on the frontend? | **Yes — TS frontend, JS backend** |
| **D-5** | *(added in Phase 2)* Next 16 caching model: the established `export const revalidate` ISR model, or the new opt-in **Cache Components** (`use cache` / `cacheLife` / `cacheTag`)? | **Established ISR model.** Our caching need is plain time-based revalidation of public content. Cache Components adds `use cache` scopes, cacheLife profiles and dynamic-hole semantics for benefits we don't need — §6 says prefer the simplest professional solution. Not enabling `cacheComponents` in `next.config.ts`. Revisitable at Phase 7 without restructuring |

**Resolution:** D-1 through D-4 were **not answered before Phase 2 began**. Per the note below,
Phase 2 proceeded on the recommended defaults: **Docker MongoDB for development** (on port
**27018** — see §18), **TypeScript frontend / JavaScript backend**, image decision still open,
AWS still deferred. Say the word if you want any of these reversed; D-2 and D-3 are not yet
load-bearing, and D-1 is a one-line `.env` change.

If you approve without answering these, I will proceed on my recommendations and flag it clearly in the Phase 2 report.

---

## 16. Phase-by-Phase Implementation Plan

| Phase | Scope | Exit criteria |
|---|---|---|
| **1** ✅ | Analysis, decisions, this document | Owner approval |
| **2** | `git init`, `.gitignore`, both apps scaffolded, dependencies installed, ESLint + Prettier, `.env.example`, env validation | Both apps start clean; `/api/v1/health` returns 200; Next.js renders a placeholder homepage |
| **3** | DB connection, 5 Mongoose models, all indexes, seed script, referential-integrity guards | Seed runs idempotently; indexes verified via `getIndexes()`; every model CRUD-tested against a real database |
| **4** | Auth, all public APIs, search, filtering, admin CRUD, verification, validation, error handling | **Every endpoint tested with Supertest** — including 401/403/404/409/422 paths. Not "it compiles" |
| **5** | Design system, layout, homepage, explore, state, city, destination pages, search, filters, gallery, map, loading/empty/error states | Every public flow walked in a real browser at 375 / 768 / 1440 px |
| **6** | Admin login, dashboard, all four management surfaces, image manager, verification | Auth **and authorization** tested: expired JWT, tampered JWT, no JWT, editor attempting an admin-only action |
| **7** | Responsive audit, a11y audit, SEO metadata + JSON-LD + sitemap, performance pass | Lighthouse ≥ 90 across all four categories on key pages; keyboard-only walkthrough passes |
| **8** | Functional, responsive, security, and performance testing | Documented results, not assertions |
| **9** | Production builds, env config, deployment docs, README | `next build` and a production backend start both succeed |

Phases 3 and 4 can partially overlap; everything else is sequential. **I will stop and report after each phase** per §45 and Rule 20.

---

## 17. Definition of Done — Traceability

Every item in §46 maps to a phase above: Frontend→5, Backend→4, Database→3, Admin auth→6, Admin CRUD→6, States/Cities/Categories/Destinations→3+4+5, Search/Filters→4+5, Detail pages→5, Gallery→5, Nearby→4+5, Maps→5, Responsive/SEO/A11y→7, Error+loading states→4+5, Security→4+6+8, Performance→7, Seed→3, Production build+deployment+README→9, Testing→8.

---

## 18. Phase 2 Amendments

Everything that diverged from the Phase 1 plan during initialization, and why. Nothing here
was changed silently (Rule 16).

### 18.1 Framework versions
`create-next-app@latest` installed **Next.js 16.3.0, React 19.2.8, Tailwind v4** — all current
stable. Next 16 carries breaking changes that were read from the version guide bundled at
`frontend/node_modules/next/dist/docs/` **before** any frontend code was written. The ones that
affect this design:

| Next 16 change | Effect on TravelBharat |
|---|---|
| `middleware.ts` → **`proxy.ts`** | Admin route guard filename (§7.1, §8) |
| Async Request APIs are **fully async** — sync access removed | `params`, `searchParams`, `cookies()`, `headers()` are Promises in every dynamic route (Phase 5/6) |
| `sitemap` `id` parameter is now async | `app/sitemap.ts` (Phase 7) |
| `images.domains` **removed** | Already using `remotePatterns` — no change |
| `next lint` and the `eslint` key in `NextConfig` removed | ESLint runs directly; the `eslint` config block was removed after it failed typecheck |
| Turbopack is the default bundler | No webpack config to migrate |
| `revalidateTag` now requires a `cacheLife` second argument | Phase 6 admin mutations |
| **Cache Components** (`use cache`) introduced as opt-in | New decision **D-5** in §15 — not enabling it |

Tailwind v4 is **CSS-first**: no `tailwind.config.ts`. The Phase 5 design tokens go in an
`@theme` block in `globals.css` instead. §8 updated.

### 18.2 Development database port — **27018**, not 27017
Port 27017 on this machine is already bound by an unrelated project's container
(`syncchat-mongo-1`, mongo:8). That container was left untouched. TravelBharat runs its own
`mongo:7` container mapped to **27018 → 27017** with a dedicated named volume
(`travelbharat-mongo-data`), so the two projects share nothing.

```bash
docker run -d --name travelbharat-mongo -p 27018:27017 -v travelbharat-mongo-data:/data/db --restart unless-stopped mongo:7
```

### 18.3 `bcrypt` → `bcryptjs`
See §9. Same algorithm, same hash format, no native build toolchain.

### 18.4 Root `package.json` with `concurrently`
One dev-only dependency at the repo root so `npm run dev` starts both apps. This is **not**
monorepo tooling — there are no workspaces, and each app still installs and builds
independently. It exists purely so the two-process dev loop is one command.

Consequence: two lockfiles exist (root + frontend), which made Turbopack infer the wrong
workspace root. Fixed explicitly via `turbopack.root` in `next.config.ts`.

### 18.5 Deferred to later phases (not built in Phase 2)
`services/storage.js`, `middleware/authenticate.js`, `middleware/validate.js`, the models, and
all resource routers are **not** stubbed out. Phase 2 shipped only infrastructure that is
complete and working; empty placeholder files would violate Rule 9.

---

## 19. Image Sourcing — D-2 Resolved

Decision D-2 was resolved in favour of **real photographs sourced from Wikimedia**, replacing
the interim placeholder graphics. This supersedes §11 and risk R-3.

### Why Wikimedia rather than a stock-photo API

| | Wikimedia | Unsplash / Pexels / Pixabay |
|---|---|---|
| API key | Not required | Required, with per-key rate limits |
| Subject accuracy | Photographs **of the specific monument** | Generic travel imagery that merely matches a keyword |
| Licensing | Explicit per file, machine-readable | Varies; often permissive but less traceable |
| Coverage of Indian heritage sites | Extensive | Patchy for lesser-known sites |

For an encyclopedia of specific named places, subject accuracy decides it. A generic
"Indian fort" stock photo on the Amer Fort page would be a factual misrepresentation — the
same class of problem as fabricating a fact, which Rule 18 forbids.

### How images are selected

`npm run images:fetch` resolves each destination to its Wikipedia article and takes the images
**used in that article**, rather than running an image search. Article images have been chosen
by editors as depicting the subject, which is a far stronger guarantee than keyword matching.

Candidates are then filtered (no SVG/audio/PDF, no icons, maps, flags or logos, nothing under
400px) and **ranked**, because the first image becomes the card thumbnail and detail-page hero:
the article's own lead image scores highest, then a filename naming the subject, then landscape
orientation; interior details and diagrams are penalised.

Six articles resolved incorrectly by search — "Munnar Tea Gardens" landed on a road article,
"Vittala Temple" on a survey of Karnataka architecture. Those are pinned in an
`ARTICLE_OVERRIDES` map, each title verified against the live API before being added.

Results are cached to `seeds/data/images.json`, so seeding is offline, deterministic, and does
not hit Wikimedia on every run.

### Attribution is enforced, not assumed

Nearly every image is CC BY or CC BY-SA, which requires naming the author, stating the licence
and linking to the source. All three are stored per image (`credit`, `sourceUrl`), an image
whose licence metadata cannot be read is **discarded rather than used unattributed**, and
`npm run db:verify` fails the build if any photograph is missing a credit or source link.

`sourceUrl` was added to the image subdocument for this: a credit string alone does not satisfy
CC BY-SA, which expects a link back to the original.

### Runtime behaviour and the production path

Wikimedia rate-limits repeated fetches (429), and hotlinking at scale is discouraged. This is
handled by `next/image`: the **Next.js server** fetches each source image rarely and serves its
own optimised, resized copies from our origin, with `minimumCacheTTL` set to 30 days. Visitors
never contact `upload.wikimedia.org`.

**Before production**, images should be re-hosted through the backend's existing Cloudinary
storage driver so the site has no runtime dependency on Wikimedia at all. The seeded records
already carry everything needed to re-upload and preserve attribution.

The generated SVG placeholders are retained as a fallback for any destination with no usable
photograph. Currently 62/62 have real images, so none are in use.

---

**End of Phase 4. Awaiting approval to begin Phase 5 (Frontend).**
