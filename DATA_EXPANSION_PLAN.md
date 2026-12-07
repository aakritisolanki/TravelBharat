# TravelBharat — Data Expansion Plan

**Status:** Plan and curation pipeline built. **No data imported, no application code modified.** Awaiting approval.

Companion to [DATA_COVERAGE.md](DATA_COVERAGE.md), which holds the audit and gap analysis.

---

## 1. Data source strategy

Layered, as instructed. Each tier has a defined role, and the tier a fact came
from is recorded on the record.

| Tier | Source | Role | Trust |
|---|---|---|---|
| **1** | ASI, Ministry of Tourism, state tourism departments, national park authorities, UNESCO | **Authority.** Confirms a place is a recognised destination and supplies official facts | Highest — overrides lower tiers on conflict |
| **2** | Wikidata | **Discovery and structure.** Entity list, coordinates, classes, alternate names, Commons image link | Structural data trusted; classification always filtered |
| **3** | Wikipedia | **Supplementary prose only.** Short summary extract | Lowest — never the sole basis for inclusion |

### How Tier 1 is used in practice

Tier 1 sources are not machine-readable APIs, so they are used as
**authoritative lists to cross-check against**, not as scrapers:

- **ASI Monuments of National Importance** — ~3,700 monuments, published per
  state/circle. Wikidata carries the ASI identifier (property `P4534`) on many
  of them, so an item bearing one is *confirmed by a government source* and is
  marked `sourceTier: 1` and prioritised.
- **UNESCO World Heritage** — Wikidata property `P757`. Same treatment.
- **National parks and tiger reserves** — official lists are short and stable;
  matched by name against discovered candidates.
- **State tourism department sites** — used during the human review pass to
  sanity-check that each state's top destinations are actually present. This is
  a coverage check, not an import path.

A destination is not *excluded* for lacking a Tier 1 identifier — most
legitimate attractions have none. It is **ranked lower** and reviewed sooner.

### What is deliberately not done

No scraping of tourism-department HTML. Thirty-six inconsistent sites, unclear
licensing, and no machine-readable coordinates — it would produce worse data
than Wikidata while looking more official.

---

## 2. Inclusion and exclusion rules

**Built from observed data, not guessed.** Every `P31` class occurring on
Indian items with coordinates + image + English article was enumerated: **924
distinct classes across 16,249 item-type pairs**. Implemented in
[`backend/src/import/taxonomy.js`](backend/src/import/taxonomy.js).

### Why this had to be evidence-based

The first hand-written allowlist was wrong in ways that would have been
invisible:

- It used `Q1128397` for gurdwara. The class actually in use is **`Q337986`** —
  all 29 gurdwaras would have been silently dropped.
- It matched `Q16970` "church building" but not `Q2977` cathedral or `Q163687`
  basilica — **Goa's two best-known sites** would have been missed.

### Exclusion (the important half)

The most common class in India is *village in India* (1,747), then *human
settlement* (1,213), then *railway station* (1,136). Frequency-based import
would be pure padding.

Excluded: settlements and administrative geography · transport infrastructure ·
schools, colleges and universities · hospitals · power stations, dams and
reservoirs · electoral constituencies · hotels, malls, stadiums, cemeteries ·
generic "building"/"architectural structure" · rivers and streams.

**The decisive rule:** an item carrying *both* a tourism class and an excluded
class is **rejected**. A village containing a temple is still a village. This
one rule is what keeps 1,747 villages out.

### Inclusion

Forts, palaces, archaeological sites, tombs, mausoleums, stepwells,
fortifications · Hindu/Jain temples, mosques, churches, cathedrals, basilicas,
gurdwaras, monasteries, gompas, stupas · national parks, wildlife refuges,
protected areas · waterfalls, lakes, caves, mountains, ranges, valleys, parks ·
beaches, islands · hill stations · mountain passes, ski resorts · museums.

### Quality gates

Every candidate must have coordinates, a Commons image, an English Wikipedia
article, and a coordinate inside India's bounding box — Wikidata does contain
sign-flipped and axis-swapped coordinates, and a destination placed in the
Indian Ocean is worse than one omitted.

---

## 3. Category taxonomy

Eight categories. Controlled deliberately — the brief warns against dozens of
overlapping ones.

| Category | Scope | New? |
|---|---|---|
| Heritage | Forts, palaces, monuments, archaeological sites, tombs, stepwells | existing |
| Nature | Waterfalls, lakes, caves, mountains, valleys, viewpoints, gardens | existing |
| Religious | Temples, mosques, churches, gurdwaras, monasteries, stupas, pilgrimage sites | existing |
| Adventure | Mountain passes, trekking, skiing, rafting | existing |
| **Wildlife** | National parks, sanctuaries, tiger and biosphere reserves | **new** |
| **Beach** | Beaches, islands, coastal attractions | **new** |
| **Hill Station** | Hill stations and mountain resort towns | **new** |
| **Museum** | Museums, galleries, science centres | **new** |

**Rejected as proposed:** *Cultural* (too vague — becomes a dumping ground),
*Architecture* and *Spiritual/Pilgrimage* (near-total overlap with Heritage and
Religious respectively). Those nuances are carried by `tags`, which already
exist and already feed search.

### Single category, deterministic precedence

The model holds one category per destination. When an item qualifies for
several, the most specific wins:

`wildlife → hill-station → beach → adventure → museum → religious → heritage → nature`

Nature is last, as the fallback for natural features nothing else describes.
Multi-category items are **flagged for review** so a human can check the call —
a temple that is also an archaeological site becomes Religious, which is right
for Virupaksha and arguable for Konark.

Categories remain database rows, manageable from the admin panel. No code
change is needed to add a ninth later.

---

## 4. Deduplication strategy

Implemented in [`backend/src/import/dedupe.js`](backend/src/import/dedupe.js)
and [`normalize.js`](backend/src/import/normalize.js), with 26 unit tests.

Four confidence levels, and **only the certain one acts automatically**:

| Level | Trigger | Action |
|---|---|---|
| `exact` | Same Wikidata id | Merge / enrich silently |
| `high` | Identical normalised name **and** within 600 m | Enrich existing record |
| `review` | Suggestive but not conclusive | **Flag for a human** |
| `none` | No evidence | Import as new |

### What the normaliser does — and honestly does not

Systematic romanisation differences *are* folded: doubled vowels, sibilant and
semivowel choices, doubled consonants, diacritics, punctuation, word order, and
generic type words (so "Mehrangarh" matches "Mehrangarh Fort").

It **does not** fold inserted or elided letters — "Amber"/"Amer",
"Qutb"/"Qutub". Those are not systematic patterns, and a bespoke rule would
merge unrelated names. They are caught instead by **edit distance ≤ 2 plus
colocation**, which raises them for review rather than merging them.

### Guards against over-merging

Same name at distance is *not* a duplicate — many Indian cities have a Jagdish
Temple, and merging them would delete real destinations. Beyond 5 km a name
collision is treated as two different places.

**Nothing is ever discarded by the deduplicator.** Every candidate ends up in
exactly one of: import, enrich, or review — asserted by a test.

### Protecting the existing 62

Before import, the 62 hand-written destinations get their **Wikidata ids
backfilled** from the Wikipedia articles already recorded in `images.json`.
That turns matching against them from a fuzzy judgement into an exact one. On
conflict the hand-written content always wins; the import may only *add* missing
fields.

---

## 5. Image strategy

Reuses the existing Commons pipeline unchanged — it already fetches, filters,
ranks and attributes.

- **Hero image** from Wikidata `P18`, which is the editor-chosen representative
  image for that entity, so it depicts the right subject by construction.
- **Gallery** from the article's images via the existing ranking (lead image,
  filename matching the subject, landscape orientation; interior details and
  diagrams penalised).
- **Attribution enforced**: artist, licence and source page per image, already
  checked by `db:verify`.
- Any image whose licence metadata cannot be read is **discarded, not used
  unattributed**.
- **One correct image beats five wrong ones** — a destination is never excluded
  for having only one, and never padded with images from another place.

Placeholders remain only as a last-resort fallback and are not the permanent
image for anything.

---

## 6. State/UT coverage plan

No per-state cap, per your instruction. Depth follows what each region actually
supports.

For every one of the 36 regions the pipeline reports, and the review pass
checks, coverage across: major destinations · heritage/cultural · natural ·
religious · adventure · wildlife · beaches/islands/hill stations ·
lesser-known · multiple cities.

Where a region cannot fill a category from reliable data, that is **reported as
a genuine gap rather than filled with something marginal**.

### Measured candidate volume

From the live probe across all 36 regions (this used the *narrower* first
allowlist and did not yet apply the settlement-exclusion rule, so final numbers
will shift in both directions):

| Region | Candidates | Region | Candidates |
|---|---:|---|---:|
| Kerala | 445 | Punjab | 26 |
| Maharashtra | 336 | Jharkhand | 25 |
| West Bengal | 171 | Haryana | 24 |
| Gujarat | 154 | Sikkim | 23 |
| Uttar Pradesh | 133 | Arunachal Pradesh | 16 |
| Odisha | 128 | Manipur | 13 |
| Madhya Pradesh | 126 | Mizoram | 10 |
| Rajasthan | 121 | Meghalaya | 9 |
| Andhra Pradesh | 91 | Tripura | 8 |
| Telangana | 90 | Nagaland | 5 |
| Uttarakhand | 81 | DNH & Daman and Diu | 5 |
| Jammu and Kashmir | 59 | Chandigarh | 1 |
| Assam | 49 | Karnataka | *query timed out* |
| Himachal Pradesh | 48 | Tamil Nadu | *query timed out* |
| Goa | 45 | | |
| Bihar | 37 | | |
| Chhattisgarh | 34 | | |

**~2,450 before Karnataka and Tamil Nadu**, both large tourism states.

### Expected outcome

I am not committing to a destination count, because a number would become a
target and targets get padded. Realistically the pipeline yields **roughly
1,200–2,000 curated destinations** after exclusions and deduplication, and the
first thing the dry run produces is the exact per-state × per-category table
for your inspection **before anything is written to the database**.

### Regions needing manual attention

Chandigarh (1 candidate), Nagaland (5), DNH & Daman and Diu (5), Tripura (8)
and Meghalaya (9) are genuinely thin in Wikidata. These get a hand-curated
top-up from state tourism sources rather than being left almost empty — this is
where Tier 1 earns its place.

---

## 7. Validation methodology

`npm run validate:data` — to be built, reporting:

- Missing states or UTs (must be 0 of 36)
- States, cities or categories with zero destinations
- Destinations without images, coordinates, or a source
- Coordinates outside India, or outside the claimed state
- Dangling state/city/category references
- Duplicate names within a city
- Unreachable image URLs (sampled)
- Category distribution per state, to catch a Heritage-only region
- Field completeness per state

Exits non-zero on failure so it can gate CI, like `db:verify` already does.

Plus a coverage report matching the table you specified: state/UT · cities ·
destinations · per-category counts · images · verified · unverified.

---

## 8. Import methodology

The pipeline you specified, with the important property that **raw results
never become published destinations**:

```
Source discovery (Wikidata SPARQL, per region)
      ↓
Candidate extraction        → candidates.raw.json
      ↓
Entity normalisation        (names, coordinates, transliteration keys)
      ↓
Tourism relevance filter    (taxonomy.js — excluded classes rejected)
      ↓
Quality gates               (coordinates in India, image, article)
      ↓
Deduplication               → import / enrich / review buckets
      ↓
Enrichment                  (Wikipedia summary, Commons images, Tier 1 ids)
      ↓
City resolution             (P131 chain → nearest city; unresolved held back)
      ↓
Validation                  → coverage + defect report
      ↓
HUMAN REVIEW                → reviewed JSON committed to git
      ↓
Seed                        → published: false, verified: false
```

Every stage writes **JSON to `seeds/data/`**, reviewable in a diff and
committed. Seeding stays a separate idempotent step. The import is **additive**:
it never deletes, and `--fresh` still never touches user accounts.

Everything imported arrives `verified: false`, exactly as the existing 62 do.
Nothing is auto-published without review.

---

## 9. Schema changes genuinely required

Kept to the minimum. All additive; no existing field changes meaning.

| Change | Why |
|---|---|
| `externalIds: { wikidata, wikipedia, asi, unesco }` | **Essential.** Without a stable external id, a re-run cannot tell "already imported" from "new", and deduplication against the existing 62 stays a guess. Also records Tier 1 confirmation. |
| `sources[].type` and `sources[].accessedAt`; rename `label` → `title` | Your specified shape. Lets a reader tell a government source from a Wikipedia article. |
| `images[].license` | Currently the licence is embedded in the `credit` string. A separate field makes licence-based filtering and compliance checking possible. |
| `popularity: 'popular' \| 'emerging' \| 'hidden-gem'` | Replaces the `lesserKnown` boolean with three states. `lesserKnown` is **derived from it in a pre-save hook**, so every existing query, filter, homepage section and admin control keeps working untouched. |
| `sourceTier: 1 \| 2 \| 3` | Records how authoritative the record's basis is; drives review ordering. |

**Deliberately not added:** `estimatedVisitDuration`, `howToReach`,
`officialWebsite`. None can be populated from available sources without
inventing them, and an always-null field is noise.

### Scale fixes needed alongside (from the audit)

1. `getCityBySlug` returns every destination in a city, unbounded — must paginate.
2. City dropdowns fetch `limit: 60`; with ~300 cities they would silently omit
   most, and an admin could not assign a destination to a missing city. Needs a
   searchable/paged picker.
3. Sitemap paging ceilings at 3,000 destinations.

---

## 10. What is already built

| Component | Status |
|---|---|
| `import/normalize.js` | Built — transliteration folding, coordinate parsing and India bounds checking, edit distance |
| `import/dedupe.js` | Built — four-level confidence matching, never discards |
| `import/taxonomy.js` | Built — evidence-based from 924 observed classes |
| Unit tests | **78 passing** across taxonomy and deduplication |
| Discovery CLI, enrichment, validator | Designed, not yet written |

Total suite is now **285 tests** (207 + 78).

---

## Approval requested

To proceed I need agreement on:

1. **The schema additions in §9** — particularly `externalIds`, without which
   safe re-runnable imports are not possible.
2. **The eight-category taxonomy in §3**, and dropping *Cultural*,
   *Architecture* and *Spiritual* as overlapping.
3. **Hand-curating the thin regions** (Chandigarh, Nagaland, Tripura,
   Meghalaya, DNH & DD) from Tier 1 sources rather than leaving them sparse.

**Database availability remains a blocker for the final steps.** Docker is
still down, so nothing can be seeded or integration-tested yet. The dry run,
the coverage table and the validator can all be produced without it.
