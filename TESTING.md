# TravelBharat — Testing

How the project is tested, what is covered, and what is not.

## Running the tests

```bash
npm --prefix backend test
```

**No database setup is required.** The suite uses a real MongoDB when one is
reachable on `localhost:27018`, and otherwise starts an in-memory server
automatically. This matters: the suite originally required a Docker container,
and when Docker stopped, all 160 tests failed for reasons unrelated to the
code — as they would in any CI environment without Docker Desktop.

Override the target with `MONGODB_TEST_URI`. The setup refuses to run against
any database whose name does not contain `test`, because teardown drops it.

| Command | Purpose |
|---|---|
| `npm --prefix backend test` | Full suite — 207 tests |
| `npm --prefix backend run perf` | API benchmark at 1,000 destinations |
| `npm --prefix backend run db:verify` | Data-integrity check against the dev database |
| `npm --prefix frontend run build` | Production build (also typechecks) |
| `npm --prefix frontend run lint` | ESLint, including React and a11y rules |

## Coverage

| Suite | Tests | What it protects |
|---|---:|---|
| `slugify.test.js` | 13 | URL slug generation — diacritics, apostrophes, non-Latin input, collision suffixes |
| `models.test.js` | 38 | Schema behaviour against a real database: compound uniqueness, geospatial `$near`, weighted text search, password handling, referential-integrity guards, cached-counter accuracy |
| `api.public.test.js` | 47 | Public endpoints: filtering, pagination, the nearby fallback chain, search, draft exclusion, error envelopes |
| `api.admin.test.js` | 62 | Authentication, role enforcement, admin CRUD, verification, 409-on-delete, image management |
| `security.test.js` | 43 | Hostile input — see below |
| `rate-limit.test.js` | 4 | Brute-force protection |
| **Total** | **207** | |

## Security testing

Each case maps to a control claimed in [ARCHITECTURE.md §10](ARCHITECTURE.md),
so a failure is a real weakening rather than a cosmetic break.

- **JWT** — `alg: none` forgery, algorithm confusion (HS512 against an HS256-only
  verifier), malformed subject, token passed as a query parameter, and
  **privilege escalation**: a validly-signed token claiming `role: admin` for an
  editor is ignored, because the server re-reads the stored role.
- **NoSQL injection** — operator objects (`$ne`, `$gt`, `$regex`, `$where`) in
  filters, pagination, search terms, login bodies and nested write payloads.
- **Prototype pollution** — `__proto__` and `constructor.prototype` in a request
  body do not reach `Object.prototype`.
- **Mass assignment** — `verified`, `verifiedBy`, `verifiedAt`, `state`,
  `viewCount`, `_id` and `createdAt` are all rejected on create and update.
- **Path handling** — traversal sequences, encoded traversal, null bytes and
  whitespace in slugs; error messages must not contain filesystem paths.
- **Payload limits** — bodies over 1 MB, oversized fields, too many relations,
  and page sizes above the cap.
- **Information leakage** — no stack traces, no `passwordHash` in any response,
  no framework advertisement.
- **CORS** — an allowed origin is reflected, an unlisted one is not, and the
  response is never a wildcard (which would defeat credentialed requests).

Rate limiting is disabled during most tests — it would otherwise trip within a
few login cases — which had left it as the one control with no coverage.
`RATE_LIMIT_TEST=1` re-enables it for its own suite, which verifies the 429
after five failures, the standard error envelope, `RateLimit` headers, and that
successful logins are not counted against the limit.

## Accessibility

Audited with **axe-core (WCAG 2.1 A/AA)** against a production build, page by
page: home, explore, categories, category detail, state, city, destination,
search (dropdown both closed and open) and the admin dashboard.

All fixable violations are resolved. Two findings were verified as tool
limitations rather than defects:

- White text over the hero scrim. axe cannot see through an absolutely
  positioned overlay and reports the page background. Measured properly — by
  sampling the brightest pixel of the real photograph and compositing the
  scrim — white text is 9.25:1 and `text-white/80` is 6.63:1.
- A button on the indigo call-to-action. Its nearest opaque ancestor gives
  14.4:1.

Keyboard operation is verified for the mobile menu, the gallery lightbox
(including Escape and focus restoration) and the search combobox
(`aria-activedescendant`, arrow keys, Escape).

## Performance

`npm --prefix backend run perf` seeds **1,000 destinations** — deliberately
larger than the 62-record real dataset, because unindexed sorts, unbounded
population and deep pagination only misbehave at scale — then measures each
endpoint over 40 iterations after a warm-up.

Most recent run (in-memory MongoDB, application layer only):

| Endpoint | p50 | p95 |
|---|---:|---:|
| List destinations (page 1) | 26.6ms | 31.9ms |
| List destinations (limit 60) | 32.0ms | 36.7ms |
| List destinations (deep page 40) | 23.9ms | 28.4ms |
| Filtered (state + city + category) | 14.2ms | 23.8ms |
| Text search | 34.6ms | 40.2ms |
| Destination detail (by path) | 24.6ms | 28.4ms |
| Nearby (geospatial) | 24.7ms | 27.2ms |
| Public stats | 9.0ms | 14.0ms |

Slowest p95: **41ms**. Deep pagination is no slower than page one, and the
`limit=60` payload is 45 KB — the field projection on list endpoints is doing
its job.

The benchmark reports the row count per endpoint and **fails if any returns
zero**, because timing an empty result set measures nothing. That check earned
its place immediately: the first run had a seeding bug where the draft pattern
shared a factor with the city count, so every destination in `city-1` was
unpublished and two benchmarks were silently timing empty responses.

Frontend, measured in-browser on the destination page (map and gallery
present): TTFB 52 ms, DOMContentLoaded 193 ms, load complete 396 ms,
**cumulative layout shift 0**.

### What the benchmark does not measure

It runs against an in-memory MongoDB, so there is no disk I/O and no network
latency. Treat the numbers as a regression baseline for application code, not
as a production SLA.

## Responsive

Verified at 375 px, 768 px and desktop: no horizontal overflow at any width,
the desktop navigation is replaced by a working hamburger with scroll lock, the
card grid reflows 1 → 2 → 4 columns, the destination sidebar stacks below the
content, and admin tables become card lists below `lg`.

## Build resilience

The production build must not depend on the API being reachable — a build
server should not fail because a backend blipped. This is tested by building
with the API stopped.

Getting there required a fix. `generateStaticParams` already caught fetch
errors, but its *results* are cached by Next: with the API down, the param list
was served from `.next/cache` while the per-page render (a different URL, so a
different cache entry) missed and threw, killing the build on
`/india/tamil-nadu`. The static-param functions now probe `/health` uncached
first and return `[]` when the API is unreachable, so a build either prerenders
pages it can actually render or prerenders none. Nothing is lost when it
returns `[]` — those routes render on demand and populate the ISR cache on
first request.

## Known gaps

- **No browser-automation suite.** Frontend behaviour was verified interactively
  through a real browser (accessibility, keyboard operation, responsive
  behaviour, admin flows) but is not yet scripted. Playwright plus `axe-core`
  would make the accessibility and keyboard checks repeatable in CI; the manual
  results are recorded above so they can be turned into assertions directly.
- **No load testing.** The benchmark measures single-request latency, not
  behaviour under concurrency.
- **File upload validation is untested.** The storage service exists but no
  endpoint accepts multipart uploads yet, so there is nothing to test; the
  admin image manager works with URLs.
