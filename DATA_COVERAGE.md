# TravelBharat — Data Coverage Audit & Expansion Strategy

**Status:** Audit and gap analysis. No data or code changed yet — awaiting approval.
**Audited:** `backend/src/seeds/data/*.json`, the reproducible source of truth for the database.

> The development database was not queried directly because Docker Desktop is
> currently down on this machine and the MongoDB container will not start. The
> seed files are what `npm run seed` writes, so they are an accurate picture of
> the catalogue — but the live database also contains a small amount of drift
> from Phase 6/8 testing (one state created through the admin UI, one
> destination verified, one editor account). That drift is not in the seed
> files and is not counted below.

---

## 1. Current coverage

| | Count |
|---|---:|
| States | **9 of 28** |
| Union Territories | **2 of 8** |
| Cities | 25 |
| Categories | 4 |
| Destinations | 62 (60 published, 2 draft) |
| Images | 236 (avg 3.8 per destination, 100% coverage) |
| Verified | 0 seeded — verification is a human action |

### Per state/UT

| State / UT | Type | Cities | Destinations | Categories present |
|---|---|---:|---:|---|
| Rajasthan | State | 4 | 12 | Heritage 9, Nature 1, Religious 1, Adventure 1 |
| Uttar Pradesh | State | 2 | 7 | Heritage 4, Religious 3 |
| Kerala | State | 3 | 6 | Heritage 3, Nature 3 |
| Maharashtra | State | 2 | 5 | Heritage 5 |
| Tamil Nadu | State | 3 | 5 | Heritage 2, Nature 1, Religious 2 |
| Karnataka | State | 3 | 5 | Heritage 2, Nature 1, Religious 2 |
| Himachal Pradesh | State | 2 | 5 | Heritage 1, Religious 2, Adventure 2 |
| West Bengal | State | 2 | 5 | Heritage 3, Nature 1, Religious 1 |
| Delhi | UT | 1 | 5 | Heritage 4, Religious 1 |
| Ladakh | UT | 1 | 4 | Heritage 1, Nature 1, Religious 1, Adventure 1 |
| Goa | State | 2 | 3 | Nature 1, Religious 2 |

### Category balance

| Category | Destinations | Share |
|---|---:|---:|
| Heritage | 34 | 55% |
| Religious | 15 | 24% |
| Nature | 9 | 15% |
| Adventure | 4 | 6% |

Heritage is over-represented and Adventure barely exists. Several states have
only one category represented at all (Maharashtra is 100% Heritage).

### Field completeness across the 62 destinations

| Field | Populated |
|---|---:|
| coordinates | 62 (100%) |
| tags | 62 |
| bestTimeToVisit | 62 |
| sources | 62 |
| images | 62 |
| nearbyAttractions | 58 |
| historicalSignificance | 30 (48%) |
| timings (any real value) | 7 |
| entryFee (any real value) | **0** — deliberately null, never guessed |

---

## 2. Gap analysis

### Missing states (19 of 28)

Andhra Pradesh · Arunachal Pradesh · Assam · Bihar · Chhattisgarh · Gujarat ·
Haryana · Jharkhand · Madhya Pradesh · Manipur · Meghalaya · Mizoram ·
Nagaland · Odisha · Punjab · Sikkim · Telangana · Tripura · Uttarakhand

### Missing Union Territories (6 of 8)

Andaman and Nicobar Islands · Chandigarh ·
Dadra and Nagar Haveli and Daman and Diu · Jammu and Kashmir · Lakshadweep ·
Puducherry

**68% of India is absent**, including states with very large tourism footprints —
Madhya Pradesh (Khajuraho, Sanchi, Bandhavgarh), Odisha (Konark, Puri),
Gujarat (Rann of Kutch, Gir), Uttarakhand (Char Dham, Jim Corbett),
Punjab (Amritsar) and Jammu and Kashmir.

### Depth gaps within states already present

Even the covered states are thin. Rajasthan has 12 destinations across 4
cities; a genuine encyclopedia entry for Rajasthan would cover Bikaner, Pushkar,
Ajmer, Chittorgarh, Bundi, Ranthambore, Mount Abu and Alwar as well. Delhi has
one "city" and five destinations.

---

## 3. What the current architecture already supports

The audit found the schema and API broadly ready for a much larger catalogue.
Nothing here needs rebuilding.

| Requirement | Status |
|---|---|
| Data lives in the database, not components | Already true — no hard-coded destination arrays exist in the frontend |
| Dynamic state / city / destination routes | Already dynamic (`/india/[state]/[city]/[destination]`) |
| Counts derived from the database | Already derived — cached counters recomputed on write |
| Indexes on slug, state, city, category, verified, published | Already present, including compound and text indexes |
| Pagination everywhere | Already enforced, page size capped at 60 |
| Search across the whole dataset | Already a weighted `$text` index query |
| Composable filtering | Already URL-driven and server-side |
| Reproducible seeding | `npm run seed` exists and is idempotent |
| Categories as data, not code | Already true — new categories need no code change |
| Image attribution | Already stored per image (`credit`, `sourceUrl`) and enforced by `db:verify` |

### What genuinely needs work at scale

These are real defects that only appear once the dataset grows:

1. **`getCityBySlug` is unbounded.** It returns *every* destination in a city
   with no limit — the only unpaginated query in the public API. Fine at 23
   destinations, wrong at 200.
2. **City dropdowns are capped at 60.** The public filter bar, the admin city
   list and both admin destination forms fetch `limit: 60`. With ~300 cities the
   pickers would silently omit most of them, and an admin could not assign a
   destination to a city that did not appear.
3. **`generateStaticParams` prerenders every state.** At 36 that is fine; worth
   confirming build time stays reasonable.
4. **Sitemap paging is capped at 50 pages** (3,000 destinations). Adequate for
   the target, but it is a ceiling worth knowing about.
5. **No `popularity` classification.** There is a `lesserKnown` boolean, which
   is already wired through the homepage, filters and admin form.

---

## 4. Proposed data source

The binding constraint is Rule 18 and §7 of the brief: **no fabricated
destinations, facts, coordinates or images.** I cannot write 1,000 destinations
from memory without inventing things. The data has to come from a source that
is authoritative, machine-readable and reproducible.

### Recommendation: Wikidata as the spine, Wikipedia for prose, Commons for images

**This was tested, not assumed.** A live SPARQL probe against
`query.wikidata.org` returned, per state, items that have all of:

- `P131*` — located within the state or UT (transitively, so district-level
  items are included)
- `P625` — coordinate location
- `P18` — an image on Wikimedia Commons
- an English Wikipedia article

Timings were 1.3–4.7s per state. Sikkim returned 101 candidates, Meghalaya 40,
Lakshadweep 16, Rajasthan hit the 400-row probe limit.

### Measured volume, with the curated allowlist applied

A second probe ran the type-filtered query against every state and UT.
Candidate counts (items passing coordinates + image + article + type):

| Region | Candidates | | Region | Candidates |
|---|---:|---|---|---:|
| Kerala | 445 | | Punjab | 26 |
| Maharashtra | 336 | | Jharkhand | 25 |
| West Bengal | 171 | | Haryana | 24 |
| Gujarat | 154 | | Sikkim | 23 |
| Uttar Pradesh | 133 | | Arunachal Pradesh | 16 |
| Odisha | 128 | | Manipur | 13 |
| Madhya Pradesh | 126 | | Mizoram | 10 |
| Rajasthan | 121 | | Meghalaya | 9 |
| Andhra Pradesh | 91 | | Tripura | 8 |
| Telangana | 90 | | Nagaland | 5 |
| Uttarakhand | 81 | | Dadra & Nagar Haveli and Daman & Diu | 5 |
| Jammu and Kashmir (UT) | 59 | | Chandigarh | 1 |
| Assam | 49 | | Karnataka | *timed out* |
| Himachal Pradesh | 48 | | Tamil Nadu | *timed out* |
| Goa | 45 | | | |
| Bihar | 37 | | | |
| Chhattisgarh | 34 | | | |

**~2,450 candidates** across the regions that completed, before Karnataka and
Tamil Nadu — both large tourism states likely to add several hundred more.
Comfortably enough for a genuine encyclopedia, and far more than we would
import after per-state capping.

### Three defects the probe exposed in its own query

Finding these now is the point of probing rather than assuming:

1. **Historical states pollute the region list.** Wikidata's
   `P31 = state of India` matches *former* states too — the probe picked up
   Bombay State, Mysore State, Madras State, Hyderabad State, Vindhya Pradesh
   and nine others. The importer must exclude any region carrying a dissolution
   date (`P576`), or it will create defunct states.
2. **Karnataka and Tamil Nadu time out** even with the lean query. Those two
   need splitting by district and merging, rather than one query per state.
3. **The type allowlist is too narrow.** It matches `P31` exactly, with no
   subclass walk, so *basilica* and *cathedral* do not match *church building* —
   Goa's two best-known sites would have been missed. The fix is a bounded
   `P31/P279{0,2}` walk, or an explicitly widened allowlist. A full `P279*`
   walk is what caused the first probe to 504, so this needs to be measured,
   not assumed.

One caution about reading these numbers: the probe's own summary line joined
region names with commas, which made "Goa, Daman and Diu" — a historical
entity with 0 — look like modern Goa had none. Goa in fact returned 45.

### What the probe also proved — and why curation is mandatory

Unfiltered, the results are **not** a tourist-destination list. The most common
types returned for Rajasthan were *village in India* (51), *human settlement*
(44), *city* (28), *river* (21) and *railway station* (14). Importing that
directly would be exactly the "random villages to inflate the number" the brief
forbids.

So the importer needs a **curated type allowlist** that both selects genuine
destinations and maps them onto our category system:

| Our category | Wikidata classes (P31) |
|---|---|
| Heritage | fort, palace, archaeological site, museum, historic building, cultural property, monument, stepwell |
| Nature | national park, wildlife sanctuary, lake, waterfall, beach, mountain, valley, cave, island, hot spring |
| Religious | Hindu temple, mosque, church, monastery, gurdwara, Jain temple, stupa, pilgrimage site |
| Adventure | mountain pass, ski resort, trekking route |

Everything else — settlements, railway stations, schools, airports, district
entities — is excluded.

### Quality gates before a record is imported

- Must have coordinates, an image, and an English Wikipedia article
- Must match the type allowlist
- Must not be an administrative entity (the probe returned "Lakshadweep" and
  "Meghalaya" themselves as items)
- Deduplicated by Wikidata QID (items with multiple `P31` values returned twice)
- `shortDescription` from the Wikipedia summary extract, kept short, with the
  article stored in `sources[]` and its CC BY-SA licence recorded
- Anything that fails a gate is skipped, not padded with invented text
- Every record imported as `verified: false`, exactly as today

### Honest limitations of this source

- **City assignment is the hard part.** `P131` often points at a district
  rather than a city. The importer will resolve the parent chain to the nearest
  entity that is a city/town, and fall back to nearest-city-by-coordinates,
  with anything unresolved held back for review rather than guessed.
- **Wikipedia extracts are CC BY-SA**, so attribution and licence must be
  stored — the image pipeline already does exactly this, so the pattern exists.
- **Coverage is uneven.** North-eastern states and smaller UTs have far fewer
  Wikidata items than Rajasthan. Comprehensive will not mean equal.
- **Entry fees and opening hours are not in Wikidata** and will stay null, as
  they are today. This is correct: a wrong price is worse than an absent one.

### Rejected alternatives

| Source | Why not |
|---|---|
| Writing records from model knowledge | Fabrication risk. Coordinates and dates would be plausible-looking guesses. Explicitly forbidden. |
| Scraping state tourism websites | Unclear licensing, brittle HTML, 36 different site structures, no machine-readable coordinates. |
| A commercial tourism API | Cost, licensing, and none was provided. |
| Wikipedia category scraping | Unstructured; no coordinates or type signal without Wikidata anyway. |

---

## 5. Proposed expansion strategy

### Target

Not a fixed number. The brief is explicit that volume should follow the
availability of reliable information, and the probe confirms availability
varies enormously by region. The plan is:

- **Every one of the 28 states and 8 UTs present**, with a real description
- **Depth proportional to available data**, with a per-state cap so that
  Rajasthan does not drown out Mizoram in listings
- **All four categories represented in every state where the data allows**,
  correcting today's 55% Heritage skew
- A hard quality floor: no record without coordinates, an image and a source

I will report the actual totals after the import rather than committing to a
number now — a promise of "1,000 destinations" would be a promise to pad.

### Work plan

| Step | Work |
|---|---|
| 1 | Extend the seed data model: add the 36 states/UTs with regions and descriptions |
| 2 | Build `npm run import:wikidata` — SPARQL fetch, type allowlist, quality gates, city resolution, writes to versioned JSON under `seeds/data/` |
| 3 | Enrich with Wikipedia summaries and Commons images, reusing the existing `images:fetch` pipeline |
| 4 | **Human review pass** over the generated JSON before it is seeded — spot-check category mapping and city assignment |
| 5 | Fix the four scale defects in §3 (unbounded city query, capped dropdowns, and the two ceilings) |
| 6 | Add `popularity` as an additive field, deriving `lesserKnown` from it so existing queries and UI keep working |
| 7 | Build `npm run validate:data` — the coverage checker the brief asks for |
| 8 | Re-run the full test suite, benchmark at the real dataset size, and re-audit |

### Safety

The import writes **JSON files**, which are reviewable in a diff and committed
to git. Seeding stays a separate, idempotent step. Nothing overwrites the
database implicitly, `--fresh` still never touches user accounts, and the
existing 62 curated destinations are kept — the import adds to them rather
than replacing them.

---

## 6. Decisions needed before I start

| # | Question | My recommendation |
|---|---|---|
| **E-1** | Wikidata/Wikipedia/Commons as the source, with CC BY-SA attribution stored per record? | **Yes** — it is the only option that is comprehensive, verifiable and non-fabricated |
| **E-2** | Per-state cap on imported destinations | **Around 40.** The measured spread is 1 (Chandigarh) to 445 (Kerala); uncapped, Kerala and Maharashtra alone would be a third of the catalogue. A cap keeps every state browsable and stops listings being dominated by whichever state Wikipedia editors covered most |
| **E-3** | Add categories beyond the current four (Wildlife, Beach, Hill Station, Museum)? | **Yes, a small number** — categories are already data, so this costs nothing and improves the Heritage skew |
| **E-4** | Keep the 62 hand-written destinations, or regenerate everything uniformly? | **Keep them** — they are richer than generated records and already reviewed |
| **E-5** | Docker is down, so I cannot seed or verify against the real database | Needs fixing before Step 4; the import and validation scripts can be built and unit-tested without it |
