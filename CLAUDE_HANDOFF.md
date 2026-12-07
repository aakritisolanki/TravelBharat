# TravelBharat — Session Handoff

**Last updated:** 2026-08-09 · commit `a62a86b`

This file did not exist before now. It was reconstructed from the repository
and git history, which are the source of truth — not from memory of a previous
session. Where something could not be verified against the repo, it says so.

Read this, then verify against the repo before acting.

---

## 1. What the project is

A tourism encyclopedia of India. Next.js 16 frontend + Express/Mongoose API +
MongoDB, deployed as two separate apps. Full reasoning in
[ARCHITECTURE.md](ARCHITECTURE.md); do not re-litigate decisions recorded there.

## 2. Build status

Phases 1–8 complete and committed. Phase 9 (deployment & documentation) not
started. Per-phase table is in [README.md](README.md).

Verified working: public site (home, explore, state, city, destination,
search, categories), admin dashboard with RBAC, JWT auth, search, filtering,
maps, galleries, SEO, security headers.

**Test suite: 9 files.** `npm --prefix backend test`. No database setup needed —
it uses a real MongoDB if one is reachable on `localhost:27018`, otherwise
starts an in-memory server automatically. See [TESTING.md](TESTING.md).

## 3. Work currently in flight: the India data expansion

The catalogue holds **62 hand-curated destinations across 11 of 36 regions**.
The goal is comprehensive coverage of all 28 states and 8 union territories.

Approved plan: [DATA_EXPANSION_PLAN.md](DATA_EXPANSION_PLAN.md).
Audit and gap analysis: [DATA_COVERAGE.md](DATA_COVERAGE.md).

### Built and committed

| Module | Role |
|---|---|
| `backend/src/import/sources/wikidata.js` | Discovery. Excludes dissolved states via `P576`; splits by district on timeout; refuses to return fewer than 36 regions |
| `backend/src/import/taxonomy.js` | Tourism-relevance filtering, category mapping, tag derivation. **Derived from 924 observed classes, not guessed** |
| `backend/src/import/normalize.js` | Name folding, coordinate parsing, India bounds check, edit distance |
| `backend/src/import/dedupe.js` | Four-confidence matching; only certainty auto-merges |
| `backend/src/import/pipeline.js` | Curation, with recorded rejection reasons |
| `backend/scripts/dry-run-import.js` | `npm run import:dry-run` — touches no database |
| `backend/src/services/storage.service.js` | Image storage, local + cloudinary drivers |
| `backend/scripts/ingest-images.js` | `npm run images:ingest` — sequential, backoff, dedup, resumable |

### Dry-run result (full 36-region run, before the latest taxonomy fixes)

11,487 raw discovered → **3,015 curated**. Zero query failures, zero incomplete
regions. Karnataka and Tamil Nadu complete as whole-region queries.

> **Warning:** the committed files under `backend/src/seeds/generated/` are from
> a later **2-region** verification run (`regionsCovered: 2`), not the full
> country. Do not read them as the current national picture. A full re-run is
> the next task.

## 4. Decisions already made — do not reopen

- Sources are tiered: **Tier 1** official/government, **Tier 2** Wikidata,
  **Tier 3** Wikipedia. Higher tier wins on conflict; recorded in `sourceTier`.
- **Eight categories**: Heritage, Nature, Religious, Adventure, Wildlife,
  Beach, Hill Station, Museum. *Cultural*, *Architecture* and *Spiritual* were
  rejected as categories and are carried as **tags** instead.
- **No per-state cap.** Depth follows available data.
- The existing 62 destinations are **kept and enriched**, never replaced.
- Nothing is auto-verified. `discovered → curated → enriched → verified →
  published` are distinct; the pipeline only ever produces
  `verified: false, published: false`.
- **No fabrication.** Missing data stays null and is flagged, never invented.
- Images are **ingested once** into our own storage; the frontend never hits
  Wikimedia at request time.

## 5. Known blockers

1. **MongoDB is unavailable.** Docker Desktop's WSL engine will not start.
   This blocks seeding, the real import, and integration testing. It does *not*
   block the test suite. **Do not attempt the database import until this is
   resolved.**
2. Anything listening on **port 5000** is likely a throwaway static-file
   harness from image testing, not the real API — the API cannot start without
   Mongo. Kill it to avoid confusion.
3. Only **28 of 236** existing images are ingested; the rest still point at
   Wikimedia. `npm run images:ingest` completes the job (~2 minutes).

## 6. Open data-quality problems

| Problem | Detail |
|---|---|
| **Religious skew** | 1,603 of 3,015 (53%). Must be curated by tourism significance, not capped crudely. The designation override may worsen it, since many temples carry ASI listings. |
| **Adventure / Hill Station** | 23 and 29 records. Wikidata does not classify Indian trekking or hill stations usefully. Needs Tier-1. |
| **Thin regions** | Chandigarh 6, DNH&DD 4, Lakshadweep 6, Nagaland 7, Tripura 8, Meghalaya 11. Genuine sparseness — supplement from Tier-1, do **not** pad. |
| **Source gaps no taxonomy can fix** | Radhanagar Beach has no image on Wikidata; Living Root Bridges have no coordinates. Both fail the quality gates. Tier-1 only. |
| **Category precedence** | Cellular Jail classified Museum rather than Heritage. Defensible, but ambiguous records need human review. |

---

## NEXT CLAUDE SESSION — START HERE

Work in this order. Do not skip to the import.

### Step 1 — Religious tourism-significance curation
Add a derived `tourismScore` (internal, not user-facing) in the import pipeline.
Signals available without fabricating anything: official designation
(`P1435`), Wikipedia article length/backlinks, presence of a heritage
identifier, image count. Retain religious sites with a meaningful signal;
down-rank ordinary local places of worship. **Report retained / excluded /
flagged with reasons — do not silently drop.**

### Step 2 — Commit the iconic sanity check as a script
`npm run validate:iconic`. A curated per-region list of high-confidence
destinations from authoritative sources, checked against pipeline output.
Its purpose is **detecting classification blind spots**, not building the
catalogue by hand. It already found Gateway of India, Khajuraho, Sanchi and
Cellular Jail being silently dropped. When something is missing, classify the
cause: taxonomy gap · source gap · exclusion rule · query issue · duplicate
handling · insufficient metadata — and fix the mechanism, not the instance.

### Step 3 — Tier-1 curation
Adventure, Hill Stations, and the six thin regions, from official tourism
sources. Only established destinations. No padding.

### Step 4 — One full 36-region re-run
`npm run import:dry-run`. Produces the coverage table and validation report.

### Step 5 — Deliver the A–J checkpoint report
Coverage table · category distribution · religious curation results ·
adventure/hill-station additions · Andaman fix · iconic results · thin-region
additions · final count · image strategy · residual risks.

**Then stop and wait for approval before enrichment and import.**

### Still outstanding after that
- `npm run validate:data` — the validator described in DATA_EXPANSION_PLAN §7
- Schema additions from DATA_EXPANSION_PLAN §9 (`externalIds`, `sources[].type`,
  `sources[].accessedAt`, `images[].license`, `popularity`, `sourceTier`) —
  approved but **not yet implemented on the Mongoose models**
- Scale fixes: unbounded `getCityBySlug`, city dropdowns capped at 60
- Phase 9: deployment and final documentation
- `priority` prop is deprecated in Next 16 in favour of `preload`
