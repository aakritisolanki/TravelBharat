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

/**
 * Classes that are emphatically NOT tourist destinations.
 *
 * This matters more than the allowlist. Unfiltered, the single most common
 * class in India is "village in India" (1,747), followed by human settlements
 * (1,213) and railway stations (1,136). Importing on frequency alone would
 * produce exactly the padding the brief forbids.
 */
export const EXCLUDED_CLASSES = new Set([
  // Settlements and administrative geography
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
  'Q15642541', // human-geographic territorial entity (71)
  'Q2732840', // gram panchayat (59)
  'Q2322432', // Nagar Panchayat government (28)
  'Q82794', // region (28)
  'Q618123', // geographical feature (40) — too vague to be an attraction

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

  // Generic structures — real attractions always carry a more specific class
  'Q41176', // building (112)
  'Q811979', // architectural structure (53)

  // Watercourses. Rivers are rarely the attraction; the ghat, dam or valley is.
  'Q4022', // river (297)
  'Q47521', // stream (30)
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

  // ------------------------------------------------------------------- Museum
  Q33506: 'museum', // museum (131)

  // ----------------------------------------------------------------- Wildlife
  Q473972: 'wildlife', // protected area (115)
  Q46169: 'wildlife', // national park (92)
  Q1377575: 'wildlife', // wildlife refuge (39)

  // ------------------------------------------------------------------- Nature
  Q8502: 'nature', // mountain (105)
  Q34038: 'nature', // waterfall (93)
  Q23397: 'nature', // lake (89)
  Q22698: 'nature', // park (59)
  Q46831: 'nature', // mountain range (55)
  Q35509: 'nature', // cave (50)
  Q54050: 'nature', // hill (27)
  Q39816: 'nature', // valley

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
export function classify(classQids) {
  const qids = [...new Set(classQids ?? [])];
  if (qids.length === 0) {
    return { included: false, reason: 'no P31 class' };
  }

  const matched = qids.map((q) => CLASS_TO_CATEGORY[q]).filter(Boolean);

  if (matched.length === 0) {
    // Distinguish "actively excluded" from "simply unknown": the second is a
    // signal that the allowlist may need widening, and is worth reporting.
    const excluded = qids.filter((q) => EXCLUDED_CLASSES.has(q));
    return {
      included: false,
      reason: excluded.length > 0 ? 'excluded class' : 'unrecognised class',
      unrecognised: excluded.length === 0 ? qids : undefined,
    };
  }

  /**
   * An item that is BOTH a tourism class and an excluded one is usually a
   * settlement that happens to contain a temple, or a station named after a
   * fort. The exclusion wins — this is the rule that keeps villages out.
   */
  const alsoExcluded = qids.filter((q) => EXCLUDED_CLASSES.has(q));
  if (alsoExcluded.length > 0) {
    return {
      included: false,
      reason: `also classed as an excluded type (${alsoExcluded.join(', ')})`,
    };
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
