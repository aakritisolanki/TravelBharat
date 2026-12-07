/**
 * Tourism relevance filtering and category mapping.
 *
 * THIS LIST IS DERIVED FROM DATA, NOT GUESSED.
 * It was built by enumerating every `P31` class that actually occurs on Indian
 * Wikidata items carrying coordinates, an image and an English article — 924
 * distinct classes across 16,249 item-type pairs — and then classifying the
 * ones that matter. Guessing QIDs does not work: an earlier hand-written
 * allowlist used Q1128397 for "gurdwara" when the class actually in use is
 * Q337986, which would have silently dropped every gurdwara in the country.
 *
 * The counts in comments are observed frequencies across all 36 states and UTs
 * and are what justify each entry's presence.
 */
import { readFileSync } from 'node:fs';

/**
 * Classes that are emphatically NOT tourist destinations.
 *
 * This matters more than the allowlist. Unfiltered, the single most common
 * class in India is "village in India" (1,747), followed by human settlements
 * (1,213) and railway stations (1,136). Importing on frequency alone would
 * produce exactly the padding the brief forbids.
 */
/**
 * Settlements and administrative divisions.
 *
 * Kept SEPARATE from hard exclusions because of a real conflict: Calangute is
 * simultaneously a beach and a village, and Mahabalipuram is a town and a
 * World Heritage site. A blanket "also excluded, therefore reject" rule
 * removed Goa's beaches along with the 1,747 villages.
 *
 * These are rejected unless the item also carries a STRONG tourism class —
 * see `classify`.
 */
export const SETTLEMENT_CLASSES = new Set([
  'Q56436498', // village in India (1747)
  'Q486972', // human settlement (1213)
  'Q3957', // town (429)
  'Q515', // city (380)
  'Q123705', // neighborhood (341)
  'Q1149652', // district of India (217)
  'Q1549591', // big city (167)
  'Q58339518', // town in India (150)
  'Q16830604', // census town of India (87)
  'Q188509', // suburb (83)
  'Q18918041', // municipality of West Bengal (81)
  'Q122987710', // mandal of Andhra Pradesh (76)
  'Q122987717', // taluk of Goa
  'Q15642541', // human-geographic territorial entity (71)
  'Q2732840', // gram panchayat (59)
  'Q2322432', // Nagar Panchayat government (28)
  'Q5084', // hamlet
  'Q82794', // region (28)
  'Q618123', // geographical feature (40) — too vague to be an attraction
]);

/**
 * Classes that are never a destination, whatever else the item may be.
 * A railway station named after a fort is still a railway station.
 */
export const EXCLUDED_CLASSES = new Set([
  // Transport infrastructure
  'Q55488', // railway station (1136)
  'Q22808404', // station located on surface (728)
  'Q928830', // metro station (239)
  'Q11670533', // elevated station (183)
  'Q22808403', // underground station (63)
  'Q1248784', // airport (123)
  'Q94993988', // commercial traffic aerodrome (100)
  'Q644371', // international airport (26)
  'Q34442', // road (58)
  'Q12280', // bridge (26)

  // Education
  'Q3914', // school (166)
  'Q189004', // college (149)
  'Q1663017', // engineering college (133)
  'Q3918', // university (111)
  'Q7603893', // state public university (105)
  'Q64062731', // higher secondary school (75)
  'Q4671277', // academic institution (72)
  'Q47531586', // Institute of National Importance (57)
  'Q67388747', // urban school (57)
  'Q9826', // high school (47)
  'Q17072837', // medical college in India (47)
  'Q131389368', // state private university (42)
  'Q494230', // medical school (38)
  'Q1713379', // boys' school (36)
  'Q31855', // research institute (34)
  'Q1371037', // institute of technology (29)
  'Q233324', // seminary
  'Q732948', // society of apostolic life — an organisation, not a place
  'Q1137809', // courthouse
  'Q7075', // library — a handful are attractions, but most are not

  // Health, industry, utilities, politics, commerce
  'Q16917', // hospital (105)
  'Q6558431', // coal-fired power station (38)
  'Q15911738', // hydroelectric power station (33)
  'Q12323', // dam (145) — infrastructure; the few that are attractions are curated by hand
  'Q131681', // reservoir (25)
  'Q54375514', // Telangana assembly constituency (118)
  'Q47481352', // Lok Sabha constituency (37)
  'Q27686', // hotel (36)
  'Q11315', // shopping center (28)
  'Q483110', // stadium (33)
  'Q682943', // cricket field (26)
  'Q39614', // cemetery (29)

  /**
   * Roots added to stop bad subclass inheritance.
   *
   * These two came out of auditing `npm run taxonomy:resolve`, which walks
   * unrecognised classes up the P279 chain. "Business park" inherited the
   * `nature` category from "park", and "destroyed mosque" inherited `religious`
   * from "mosque". Both are correct as graph traversals and wrong as tourism
   * judgements. Excluding the generic root fixes the whole branch — every
   * industrial or science park, every destroyed structure — rather than the two
   * QIDs that happened to surface first.
   */
  'Q140429241', // industrial site — business parks, SEZs, industrial estates
  'Q19860854', // destroyed building or structure — not visitable

  // Watercourses. Rivers are rarely the attraction; the ghat, dam or valley is.
  'Q4022', // river (297)
  'Q47521', // stream (30)
  'Q158555', // cable-stayed bridge
]);

/**
 * Generic structural classes — too vague to admit, too vague to veto.
 *
 * These were originally hard exclusions, on the reasoning that a real
 * attraction always carries a more specific class. The reasoning is sound; the
 * implementation inverted it. `classify` checks hard exclusions BEFORE looking
 * for a specific class, so Bekal Fort — typed as both "building" and "fort",
 * and carrying an ASI Monument of National Importance designation — was
 * rejected because of the vaguer of its two classes. This is the same conflict
 * that once removed Goa's beaches for also being villages.
 *
 * So they behave like settlements instead: they cannot admit a record on their
 * own, but they never override a specific tourism class or an official
 * designation. An item typed ONLY as "building" is still rejected — as
 * unrecognised rather than excluded, which is the honest description.
 */
export const GENERIC_STRUCTURE_CLASSES = new Set([
  'Q41176', // building (112)
  'Q811979', // architectural structure (53)
]);

/**
 * Tourism classes specific enough to override a settlement classification.
 *
 * A place that is a village AND a beach is a beach destination. A place that
 * is a village AND merely a "protected area" or "hill" is still just a
 * village — those weak classes are not listed here.
 */
export const STRONG_TOURISM_CLASSES = new Set([
  // Coast
  'Q40080', // beach
  'Q23442', // island
  // Heritage
  'Q1785071', // fort
  'Q57831', // fortress
  'Q57821', // fortification
  'Q16560', // palace
  'Q23413', // castle
  'Q839954', // archaeological site
  'Q162875', // mausoleum
  'Q381885', // tomb
  'Q1473950', // stepwell
  'Q109607', // ruins
  // Religious
  'Q842402', // Hindu temple
  'Q44539', // temple
  'Q2613100', // Jain temple
  'Q32815', // mosque
  'Q16970', // church building
  'Q2977', // cathedral
  'Q163687', // basilica
  'Q337986', // gurdwara
  'Q44613', // monastery
  'Q54074585', // Tibetan Buddhist monastery
  'Q844619', // vihara
  'Q1559394', // Gompa
  // Nature and wildlife
  'Q46169', // national park
  'Q1377575', // wildlife refuge
  'Q34038', // waterfall
  'Q35509', // cave
  'Q35666', // glacier
  // Settlements that are themselves the destination
  'Q2393184', // hill station
  // Museums
  'Q33506', // museum
  'Q207694', // art museum
]);

/**
 * Tourism classes, mapped to our category slugs.
 *
 * Ordered within each category by observed frequency.
 */
export const CLASS_TO_CATEGORY = {
  // ---------------------------------------------------------------- Religious
  Q842402: 'religious', // Hindu temple (1050)
  Q44539: 'religious', // temple (301)
  Q1922704: 'religious', // sun temple — Konark
  Q16970: 'religious', // church building (244)
  Q32815: 'religious', // mosque (139)
  Q2613100: 'religious', // Jain temple (72)
  Q54074585: 'religious', // Tibetan Buddhist monastery (34)
  Q2977: 'religious', // cathedral (30) — missed by a "church building" allowlist
  Q337986: 'religious', // gurdwara (29) — NOT Q1128397, which was the guess
  Q1559394: 'religious', // Gompa (27)
  Q44613: 'religious', // monastery
  Q163687: 'religious', // basilica — Goa's Bom Jesus
  Q16970331: 'religious', // stupa
  Q844619: 'religious', // vihara — 6 in Sikkim alone; missed by the first pass
  Q1091037: 'religious', // chorten
  /**
   * Found by reviewing what `npm run taxonomy:resolve` could NOT resolve.
   * These have no accepted ancestor to inherit from, so no amount of subclass
   * walking would have reached them — they genuinely had to be added by hand.
   */
  Q1010155: 'religious', // ghat (14) — Varanasi's ghats are the destination
  Q2639699: 'religious', // dargah (6) — Ajmer Sharif, Nizamuddin
  Q34627: 'religious', // synagogue (7) — Kochi's Paradesi synagogue
  Q466449: 'religious', // ashram (Sri Aurobindo Ashram, Puducherry)

  // ----------------------------------------------------------------- Heritage
  Q1785071: 'heritage', // fort (226)
  Q16560: 'heritage', // palace (95)
  Q839954: 'heritage', // archaeological site (89)
  Q381885: 'heritage', // tomb (52)
  Q57821: 'heritage', // fortification (31)
  Q162875: 'heritage', // mausoleum (30)
  Q1473950: 'heritage', // stepwell (26)
  Q57831: 'heritage', // fortress (25)
  Q23413: 'heritage', // castle
  Q4989906: 'heritage', // monument
  Q109607: 'heritage', // ruins
  // Found by the iconic sanity check — each of these was silently missing a
  // headline destination:
  Q143912: 'heritage', // triumphal arch — Gateway of India
  Q58621988: 'heritage', // temple complex — Khajuraho
  Q113150763: 'heritage', // defunct prison — Cellular Jail
  Q10500763: 'museum', // prison museum — Cellular Jail's second class
  Q179700: 'heritage', // statue (13) — the Statue of Unity, Thiruvalluvar
  Q853854: 'heritage', // clock tower (10) — the ghantaghar is a town landmark
  Q39715: 'heritage', // lighthouse (22) — the Ministry of Tourism actively
  //                     promotes lighthouse tourism; several are ticketed sites

  // ------------------------------------------------------------------- Museum
  Q33506: 'museum', // museum (131)
  Q207694: 'museum', // art museum
  Q1970365: 'museum', // natural history museum
  Q588140: 'museum', // science museum
  Q2772772: 'museum', // military museum
  Q148319: 'museum', // planetarium (5) — Birla, Nehru

  // ----------------------------------------------------------------- Wildlife
  Q473972: 'wildlife', // protected area (115)
  Q46169: 'wildlife', // national park (92)
  Q1377575: 'wildlife', // wildlife refuge (39)
  Q179049: 'wildlife', // nature reserve — Gir
  Q158454: 'wildlife', // biosphere reserve — Valley of Flowers

  // ------------------------------------------------------------------- Nature
  Q8502: 'nature', // mountain (105)
  Q34038: 'nature', // waterfall (93)
  Q23397: 'nature', // lake (89)
  Q22698: 'nature', // park (59)
  Q46831: 'nature', // mountain range (55)
  Q35509: 'nature', // cave (50)
  Q54050: 'nature', // hill (27)
  Q39816: 'nature', // valley
  Q22746: 'nature', // urban park
  Q291177: 'nature', // rose garden
  Q1107656: 'nature', // garden (9) — Mughal and botanical gardens
  Q35666: 'nature', // glacier
  Q211302: 'nature', // glacial lake

  // --------------------------------------------------------------------- Beach
  Q23442: 'beach', // island (51)
  Q40080: 'beach', // beach (28)

  // -------------------------------------------------------------- Hill Station
  Q2393184: 'hill-station', // hill station (32)

  // ---------------------------------------------------------------- Adventure
  Q133056: 'adventure', // mountain pass
  Q207326: 'adventure', // ski resort
};

/**
 * Classes inherited from the hand-written allowlist via Wikidata's own P279
 * subclass graph, generated by `npm run taxonomy:resolve`.
 *
 * The allowlist above is curated by hand and stays that way. But Wikidata's
 * class graph is far finer-grained than any hand-written list can track:
 * "Shiva temple" is a subclass of "Hindu temple", "hill fort" of "fort", and
 * there are hundreds of such leaves. Somnath Temple was dropped from the
 * catalogue because its only P31 was "Shiva temple" — one edge away from a
 * class already accepted.
 *
 * Rather than chase those QIDs one at a time, the resolver walks each
 * unrecognised class upward and inherits the nearest accepted ancestor's
 * category, honouring exclusions encountered on the way. Every entry records
 * the ancestor that justified it, so the file is auditable.
 *
 * Loaded synchronously and treated as optional: a fresh clone that has not run
 * the resolver yet still classifies correctly, just more narrowly.
 */
function loadDerivedClasses() {
  try {
    const path = new URL('./derived-classes.json', import.meta.url);
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    return Object.fromEntries(
      Object.entries(raw.resolved ?? {}).map(([qid, entry]) => [qid, entry.category]),
    );
  } catch {
    return {};
  }
}

export const DERIVED_CLASS_TO_CATEGORY = loadDerivedClasses();

/**
 * The effective lookup. The hand-written allowlist wins on conflict — a curated
 * judgement always outranks an inherited one.
 */
export const EFFECTIVE_CLASS_TO_CATEGORY = {
  ...DERIVED_CLASS_TO_CATEGORY,
  ...CLASS_TO_CATEGORY,
};

/**
 * Precedence when an item carries several qualifying classes, which is common —
 * a temple can also be an archaeological site, an island can also be a beach.
 * The destination model holds ONE category, so the most specific wins.
 *
 * Nature sits last as the fallback for natural features not better described.
 */
export const CATEGORY_PRECEDENCE = [
  'wildlife',
  'hill-station',
  'beach',
  'adventure',
  'museum',
  'religious',
  'heritage',
  'nature',
];

/**
 * Decides whether a candidate is a tourist destination, and which category.
 *
 * @param {string[]} classQids every P31 value on the item
 * @returns {{included: boolean, category?: string, reason: string, ambiguous?: string[]}}
 */
export function classify(classQids, designations = []) {
  const qids = [...new Set(classQids ?? [])];
  if (qids.length === 0 && designations.length === 0) {
    return { included: false, reason: 'no P31 class' };
  }

  /**
   * An official designation outranks the class.
   *
   * Wikidata classes are often useless for well-known sites: Sanchi Stupa is
   * typed only as "compound", yet carries both a UNESCO World Heritage and an
   * ASI Monument of National Importance designation. Classifying on P31 alone
   * dropped it. A government or UNESCO listing IS the tourism-relevance
   * signal — stronger than any class — so it admits the record even when the
   * class means nothing.
   *
   * Hard exclusions still win: a designated building that is also a railway
   * station is a railway station.
   */
  const officiallyDesignated = hasOfficialDesignation(designations);

  // Effective map: the curated allowlist plus the P279-inherited classes.
  const matched = qids.map((q) => EFFECTIVE_CLASS_TO_CATEGORY[q]).filter(Boolean);

  /**
   * Hard exclusions always win, checked before anything else so that not even
   * a designation can admit a railway station.
   */
  const hardExcluded = qids.filter((q) => EXCLUDED_CLASSES.has(q));
  if (hardExcluded.length > 0) {
    return {
      included: false,
      reason: `also classed as an excluded type (${hardExcluded.join(', ')})`,
    };
  }

  if (matched.length === 0) {
    if (officiallyDesignated) {
      return {
        included: true,
        category: 'heritage',
        reason: 'no usable class, admitted on official heritage designation',
        viaDesignation: true,
        needsCategoryReview: true,
      };
    }

    // Distinguish "actively excluded" from "simply unknown": the second is a
    // signal that the allowlist may need widening, and is worth reporting.
    // A bare "building" is unknown, not excluded — reporting it as excluded
    // would hide the fact that its real class is missing from the source.
    const excluded = qids.filter(
      (q) => SETTLEMENT_CLASSES.has(q) && !GENERIC_STRUCTURE_CLASSES.has(q),
    );
    return {
      included: false,
      reason: excluded.length > 0 ? 'excluded class' : 'unrecognised class',
      unrecognised: excluded.length === 0 ? qids : undefined,
    };
  }

  /**
   * Settlements are rejected only when the tourism signal is weak.
   *
   * Calangute is a village AND a beach; Mahabalipuram is a town AND a World
   * Heritage site. Rejecting those alongside the 1,747 plain villages removed
   * real destinations — Goa came back with two beaches. So a settlement
   * survives if it carries a strong, specific tourism class, and is rejected
   * if its only tourism signal is something vague like "protected area".
   */
  const settlementClasses = qids.filter((q) => SETTLEMENT_CLASSES.has(q));
  if (settlementClasses.length > 0) {
    const strong = qids.filter((q) => STRONG_TOURISM_CLASSES.has(q));
    if (strong.length === 0 && !officiallyDesignated) {
      return {
        included: false,
        reason: `settlement with no strong tourism class (${settlementClasses.join(', ')})`,
      };
    }
  }

  const distinct = [...new Set(matched)];
  const category = CATEGORY_PRECEDENCE.find((c) => distinct.includes(c)) ?? distinct[0];

  return {
    included: true,
    category,
    reason: `matched ${distinct.join(', ')}`,
    // Flagged so a reviewer can check the precedence call was sensible.
    ambiguous: distinct.length > 1 ? distinct : undefined,
  };
}

/**
 * Descriptive tags derived from an item's classes.
 *
 * This is where Cultural, Architecture and Spiritual live. They were rejected
 * as primary categories because they overlap almost completely with Heritage
 * and Religious and would make category filtering meaningless — but the
 * concepts are useful, so they are carried as tags, which already feed the
 * search index and the destination page.
 *
 * A fort therefore ends up: category Heritage, tags [fort, architecture,
 * historical]. A major temple: category Religious, tags [temple, architecture,
 * cultural, spiritual, historical].
 */
const CLASS_TO_TAGS = {
  // Heritage
  Q1785071: ['fort', 'architecture', 'historical'],
  Q57831: ['fort', 'architecture', 'historical'],
  Q57821: ['fortification', 'architecture', 'historical'],
  Q16560: ['palace', 'architecture', 'royal', 'historical'],
  Q23413: ['castle', 'architecture', 'historical'],
  Q839954: ['archaeology', 'historical', 'cultural'],
  Q381885: ['tomb', 'architecture', 'historical'],
  Q162875: ['mausoleum', 'architecture', 'historical'],
  Q1473950: ['stepwell', 'architecture', 'historical', 'water'],
  Q4989906: ['monument', 'historical'],

  // Religious
  Q842402: ['temple', 'architecture', 'spiritual', 'cultural'],
  Q44539: ['temple', 'architecture', 'spiritual', 'cultural'],
  Q2613100: ['jain', 'temple', 'architecture', 'spiritual'],
  Q32815: ['mosque', 'architecture', 'spiritual'],
  Q16970: ['church', 'architecture', 'spiritual'],
  Q2977: ['cathedral', 'architecture', 'spiritual'],
  Q163687: ['basilica', 'architecture', 'spiritual'],
  Q337986: ['gurdwara', 'sikh', 'spiritual'],
  Q44613: ['monastery', 'spiritual', 'cultural'],
  Q54074585: ['monastery', 'buddhist', 'spiritual', 'cultural'],
  Q1559394: ['gompa', 'buddhist', 'spiritual'],
  Q16970331: ['stupa', 'buddhist', 'spiritual', 'historical'],

  // Museum and culture
  Q33506: ['museum', 'cultural'],

  // Wildlife
  Q46169: ['national-park', 'wildlife', 'conservation'],
  Q1377575: ['sanctuary', 'wildlife', 'conservation'],
  Q473972: ['protected-area', 'conservation'],

  // Nature
  Q34038: ['waterfall', 'scenic'],
  Q23397: ['lake', 'scenic', 'water'],
  Q35509: ['cave', 'geology'],
  Q8502: ['mountain', 'scenic', 'trekking'],
  Q46831: ['mountain-range', 'scenic'],
  Q54050: ['hill', 'scenic'],
  Q39816: ['valley', 'scenic'],
  Q22698: ['park', 'garden'],

  // Coast
  Q40080: ['beach', 'coastal', 'scenic'],
  Q23442: ['island', 'coastal', 'scenic'],

  // Hill station and adventure
  Q2393184: ['hill-station', 'scenic', 'colonial'],
  Q133056: ['mountain-pass', 'high-altitude', 'road-trip'],
  Q207326: ['skiing', 'winter-sports'],
};

/** Designations that indicate official recognition, and their tags. */
const DESIGNATION_TAGS = [
  [/world heritage/i, ['unesco', 'world-heritage']],
  [/monument of national importance/i, ['asi', 'national-monument']],
  [/national park/i, ['national-park']],
  [/biosphere reserve/i, ['biosphere-reserve', 'conservation']],
  [/tiger reserve/i, ['tiger-reserve', 'wildlife']],
  [/ramsar/i, ['ramsar', 'wetland']],
];

/**
 * Builds the tag list for a candidate.
 *
 * @param {string[]} classQids
 * @param {string[]} designations heritage-designation labels from Wikidata
 */
export function deriveTags(classQids, designations = []) {
  const tags = new Set();

  for (const qid of classQids ?? []) {
    for (const tag of CLASS_TO_TAGS[qid] ?? []) tags.add(tag);
  }

  for (const designation of designations) {
    for (const [pattern, added] of DESIGNATION_TAGS) {
      if (pattern.test(designation)) added.forEach((tag) => tags.add(tag));
    }
  }

  return [...tags].sort();
}

/**
 * An official designation is a Tier 1 confirmation that the place is a
 * recognised destination, not merely a mapped feature.
 */
export function hasOfficialDesignation(designations = []) {
  return designations.some((d) => DESIGNATION_TAGS.some(([pattern]) => pattern.test(d)));
}

/** Category slugs this module can emit, for seeding the Category collection. */
export const REQUIRED_CATEGORIES = [
  { slug: 'heritage', name: 'Heritage' },
  { slug: 'nature', name: 'Nature' },
  { slug: 'religious', name: 'Religious' },
  { slug: 'adventure', name: 'Adventure' },
  { slug: 'wildlife', name: 'Wildlife' },
  { slug: 'beach', name: 'Beach' },
  { slug: 'hill-station', name: 'Hill Station' },
  { slug: 'museum', name: 'Museum' },
];
