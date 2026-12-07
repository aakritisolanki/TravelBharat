# TravelBharat — Data Pipeline Checkpoint

**Status: nothing has been imported.** Every number below comes from a dry run that touches no
database. This is the report to review before authorising the import.

Generated from a complete 36-region run. Reproduce with:

```bash
npm run import:dry-run && npm run validate:iconic
```

---

## A. Coverage — all 36 regions

| | |
|---|---|
| Regions covered | **36 / 36** (28 states + 8 union territories) |
| Regions with incomplete data | 0 |
| Query failures logged | 0 |
| Raw candidates examined | 13,350 |
| Curated destinations | **2,199** |
| Backed by an official designation (Tier 1) | 818 (37%) |
| Flagged for human review | 451 (21%) |

The 36/36 guarantee is enforced in code, not just observed: `discoverAll` refuses to return a
result set that does not account for every state and union territory, and a region that fails
is reported as INCOMPLETE rather than as having no destinations.

## B. Category balance

| Category | Count | Share |
|---|---:|---:|
| Heritage | 675 | 30.7% |
| Religious | 588 | 26.7% |
| Nature | 390 | 17.7% |
| Wildlife | 227 | 10.3% |
| Museum | 177 | 8.0% |
| Beach | 86 | 3.9% |
| Hill station | 32 | 1.5% |
| Adventure | 24 | 1.1% |

Religious was **53%** of the first dry run. It is now 26.7%, and **not one major site was
removed to achieve that**. The correction came from raising the burden of proof where the noise
actually is, never from a cap — see section C.

## C. How the Religious skew was corrected

Every candidate is scored on evidence its own source already publishes: heritage designations,
the number of Wikipedia language editions covering it, article length, image count. No visitor
numbers, no invented popularity. The threshold is then applied per category, because the noise
is uneven — Wikidata's Indian coverage is saturated with small neighbourhood temples, while
there is no comparable long tail of spurious national parks.

| Category | Retained | To review | Excluded |
|---|---:|---:|---:|
| Religious | 466 | 122 | 1,385 |
| Heritage | 494 | 181 | 105 |
| Nature | 303 | 87 | 127 |
| Wildlife | 219 | 8 | 0 |
| Museum | 135 | 42 | 40 |
| Beach | 81 | 5 | 0 |
| Hill station | 30 | 2 | 0 |
| Adventure | 20 | 4 | 0 |

Three properties of this gate are deliberate and tested:

- **It is not a cap.** Ten qualifying temples all pass; nothing counts how many have already
  been admitted.
- **A near miss goes to review, not to the bin.** The signals are proxies, and a genuinely
  significant place with a thin Wikipedia presence is a real possibility.
- **The score is internal.** It orders review queues and gates admission. It is never rendered
  — a "significance: 43" badge would be meaningless to a visitor and quietly insulting on a
  place of worship.

## D. Iconic sanity check — `npm run validate:iconic`

Checked against a hand-written reference list of well-known destinations covering all 36
regions.

| | |
|---|---|
| Reference entries | 150 |
| City-layer entries (see G) | 16 |
| Scored | 134 |
| **Found** | **118 (88.1%)** |
| Missing | 16 (11.9%) |
| Tolerance | 15% — **PASS** |
| Regions with full coverage | 21 / 36 |

This check earned its place. It caught a bug that had silently truncated **every large region**:
discovery used a bare `LIMIT 1500` on an unordered SPARQL result, but SPARQL's LIMIT counts
rows rather than entities, and an item with three types and two designations occupies six rows.
Meenakshi, the Shore Temple, Srirangam, the Nataraja temple and eight other major Tamil Nadu
temples were never discovered at all. The run reported success and a plausible count throughout.

Every remaining miss is attributed to a cause rather than patched:

| Cause | Count |
|---|---:|
| Never discovered (source has no containment path) | 8 |
| Rejected by an exclusion rule | 6 |
| Taxonomy gap | 2 |

## E. Deduplication against the existing 62 hand-written destinations

| | |
|---|---|
| New destinations | 2,096 |
| Match an existing record → enrich, do not duplicate | 38 |
| Ambiguous → human review | 36 |
| Cross-region duplicates collapsed | 29 |
| **Accounted for** | **2,199 of 2,199** |

The four buckets are reconciled against the input count, so nothing can be silently discarded.
The existing 62 hand-written destinations are preserved and enriched; hand-written content wins
on conflict.

## F. Descriptions and images

| | |
|---|---|
| Records enriched | 2,096 |
| With a description | 2,092 (99.8%) |
| Flagged for a human to write | 4 |
| With at least one image | 2,096 (100%) |
| Distinct image files | 3,094 |
| Files with full attribution resolved | 3,086 |
| Files marked unusable (no establishable licence) | 8 |

**Nothing is written by the pipeline.** Every description is the lead section of the entity's own
English Wikipedia article, stored verbatim with its title, URL, licence (CC BY-SA 4.0) and
retrieval date. Where no extract exists the field stays null and the record is flagged — the
four affected records are Mahboob Chowk Clock Tower, Kolahoi Peak, Udayagiri Fort and Nanda
Devi.

Images carry the author, licence, licence URL and Commons file page. An image whose licence
cannot be established is marked `unusable` and is neither ingested nor published, because the
only alternative is inventing an attribution.

Licences actually present, which is why attribution is not optional:

| Licence | Image references |
|---|---:|
| CC BY-SA 4.0 | 1,315 |
| CC BY-SA 3.0 | 906 |
| Public domain | 221 |
| CC BY 2.0 | 144 |
| CC BY-SA 2.0 | 120 |
| CC BY 3.0 | 116 |
| CC BY 4.0 | 91 |
| CC0 | 78 |

The great majority carry a BY or BY-SA term, each of which **requires** naming the author and
the licence and linking to the source. `npm run db:verify` already fails when a stored image is
missing any of the three.

## F2. City layer — `npm run import:cities`

The hierarchy is India → State → City → Destination and the URL scheme depends on it, but
Wikidata's containment chain does not supply a city for most destinations: 1,025 candidates sit
directly under a **district** and 389 under the **state itself**. Only about a third have a city
or town as their immediate parent.

| | |
|---|---|
| Destinations | 2,096 |
| **Assigned a city** | **1,993 (95.1%)** |
| Left unassigned | 103 |
| Distinct cities | 945 |
| Flagged for review (> 15 km) | 231 |

Resolution method, recorded per record:

| Method | Count | Meaning |
|---|---:|---|
| `containment` | 454 | Read from the destination's own `P131` parent — a fact from the source |
| `nearest-town` | 872 | Nearest settlement of 20,000+ within 25 km |
| `nearest-documented` | 667 | Nearest settlement with an English article within 20 km |

"City" here means **the nearest settlement a visitor would base themselves in** — what a printed
guide means by it. Nothing is invented: a destination with no settlement within 30 km is left
**unassigned** rather than given a plausible-looking city. Those 103 cluster in exactly the
places you would expect — Uttarakhand's peaks, Sikkim, the Andamans, Ladakh, Lakshadweep — and
are the rule working rather than failing.

Selection is tiered because nearest-settlement alone gave technically-correct, useless answers:
Taragarh Fort and the Adhai Din Ka Jhonpra both resolved to "Bhawani Khera, Ajmer", a hamlet 2 km
away inside Ajmer's own urban area, when the city a visitor searches for is **Ajmer**. A
substantial town now outranks a closer hamlet. Spot-checked results: Hampi → Hampi, Gol Gumbaz →
Vijayapura, Jog Falls → Jog, Arna Jharna Museum → Jodhpur, Bandipur National Park → Gundlupet
(flagged at 16 km).

**One region needed a different strategy.** Karnataka's `P131*` closure is pathological — even a
bare `COUNT` with no label service returns 504 after 66 seconds, and the district split failed
because Karnataka's districts are not typed as "district of India" (`fetchDistricts` finds
exactly one). It is resolved by a bounding box derived from its own destinations' coordinates,
with membership then confirmed by fixed-depth `P131` paths: 15,196 settlements in the box →
2,364 verified inside Karnataka → 179 of 182 destinations assigned.

## F3. Images ingested

| | |
|---|---|
| Stored locally | 2,828 |
| Already present / reused | 161 |
| Rejected | 101 |
| **Failed** | **0** |
| Mapped total | 3,225 / 3,326 |

Rejections were 13 unsupported content types and 88 files over the 15 MB cap — all refused by
the storage service's own rules, none silently dropped.

**Note for deployment:** this is 9.15 GB of full-resolution originals, 666 of them over 5 MB.
`backend/uploads/` is gitignored so it never enters the repository, and production uses the
Cloudinary driver, so this is a local cache rather than a deploy blocker. The Cloudinary run
should still request width-bounded derivatives (~1600px) rather than originals — there is no
reason to store a 15 MB source image to serve an 800px card.

## G. Thin regions

Eight regions yielded fewer than ten destinations:

| Region | Kept |
|---|---:|
| Meghalaya | 9 |
| Chandigarh | 8 |
| Manipur | 8 |
| Lakshadweep | 7 |
| Mizoram | 6 |
| Dadra and Nagar Haveli and Daman and Diu | 4 |
| Tripura | 3 |
| Nagaland | 1 |

**These have not been padded.** The cause is measurable and upstream: of 1,474 Tripura entities
with coordinates, only 47 have a Commons image and 43 also have an English article. The
constraint is source coverage, not filtering. Nagaland at 1 is not acceptable for launch and
needs Tier 1 hand-curation from state tourism sources.

Separately, 16 reference entries are **cities, not destinations** — Rishikesh, Dharamshala,
Cherrapunji, Ooty, Kohima and others. The hierarchy is India → State → City → Destination, so
rejecting them as destinations is the settlement rule working correctly. They are owed to the
**city layer, which the discovery pipeline does not yet populate** — every candidate currently
has `city: null`.

## H. Known limitations, stated plainly

1. ~~**The city layer is not populated.**~~ **Resolved** — see F2. 1,993 of 2,096 assigned; the
   103 without a city are genuinely remote and must either be attached by hand or held back from
   publication, since the URL scheme needs a city segment.
2. **Wikidata's containment graph is incomplete.** Neermahal, a well-known Tripura palace, has
   no `P131` statement at all, so no amount of traversal reaches it. Eight iconic misses have
   this shape. Fixing it needs a second discovery strategy keyed on geography rather than
   administrative containment.
3. **Discovery requires a Wikidata `P18` image.** Radhanagar Beach is excluded for lacking one
   even though its Wikipedia article has images. Relaxing this to "P18 **or** article lead
   image" would recover real destinations.
4. **Adventure (24) and Hill Station (32) remain thin** and still need Tier 1 hand-curation from
   official tourism sources, as agreed. They have not been manufactured to look fuller.
5. **No database work has been possible.** Docker/MongoDB is unavailable in this environment, so
   the import itself, `db:verify` and the admin verification flow are untested against real data.
6. **Description attribution is stored but not yet displayed.** The Mongoose schema now carries
   `descriptionSource` (title, URL, licence, retrieval date) and the detail page already renders
   a Sources section, but that section reads `sources[]` and does not yet include the
   description's own CC BY-SA credit. This must ship **with** the import, not after it —
   publishing Wikipedia text without the credit is a licence breach on day one.

## I. What "discovered" does and does not mean

These stay strictly distinct, and the pipeline sets none of the later ones:

| State | Meaning |
|---|---|
| discovered | The source returned it |
| curated | It passed classification, relevance and significance |
| enriched | It has a description and images with attribution |
| verified | **A human checked it against the sources** — not set by any script |
| published | **A human published it** — not set by any script |

Every record the pipeline produces is `verified: false, published: false`. Acceptance by the
pipeline is not verification, and 2,199 curated candidates is not 2,199 publishable pages.

## J. Decision requested

**The pipeline is now ready to import.** The city layer is resolved, images are ingested with
attribution, and MongoDB is running locally with the original 62 destinations intact and all
integrity checks passing.

What the import would do:

- Create ~945 cities and attach 1,993 destinations to them
- Leave 103 remote destinations without a city — unpublishable until attached by hand
- Write every record as `verified: false, published: false`, so nothing appears on the public
  site until a human acts
- Enrich rather than duplicate the 38 records that match the existing 62

Remaining before a public launch, in order:

1. **Import** behind the draft/unverified defaults *(needs your go-ahead)*
2. Render the description's CC BY-SA credit on the detail page (H6) — licence-blocking
3. Fix the two scale limits: unbounded `getCityBySlug` and the 60-item admin city dropdown, both
   of which break at 945 cities
4. Decide the publication policy for 2,199 unverified records (see I)
5. Hand-curate Nagaland, Adventure and Hill Station from Tier 1 sources
6. Phase 9 deployment — no config exists yet: no Dockerfile, no CI, no `vercel.json`

**No import has been attempted, and none will be without explicit authorisation.**
