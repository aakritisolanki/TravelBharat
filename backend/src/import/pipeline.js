import { classify, deriveTags, hasOfficialDesignation } from './taxonomy.js';
import { isPlausibleIndianCoordinate, cleanText, stripDisambiguator } from './normalize.js';
import { assessSignificance } from './significance.js';

/**
 * Curation pipeline.
 *
 * Turns raw discovery output into curated candidates, recording WHY each item
 * was kept or dropped. The rejection reasons are as important as the results:
 * they are what shows the catalogue was curated rather than scraped, and they
 * are what reveals a taxonomy gap.
 *
 * Nothing here invents data. Every field is either derived from the source or
 * left null.
 */

export const RejectionReason = {
  NO_NAME: 'no usable name',
  NO_COORDINATES: 'missing or unparseable coordinates',
  COORDINATES_OUTSIDE_INDIA: 'coordinates outside India',
  NO_IMAGE: 'no image',
  NO_ARTICLE: 'no English article',
  EXCLUDED_CLASS: 'excluded class (settlement, infrastructure, institution)',
  UNRECOGNISED_CLASS: 'class not in the tourism allowlist',
  ADMIN_ENTITY: 'the region entity itself',
  LOW_SIGNIFICANCE: 'below the tourism-significance threshold for its category',
};

/**
 * Wikidata labels that are a bare QID mean the item has no English label.
 * Importing "Q12345678" as a destination name would be absurd.
 */
function hasRealName(name) {
  return Boolean(name) && !/^Q\d+$/.test(name);
}

/**
 * Assesses one raw record.
 *
 * @returns {{accepted: boolean, reason?: string, candidate?: object, unrecognised?: string[]}}
 */
export function curateCandidate(raw, region) {
  if (!hasRealName(raw.name)) {
    return { accepted: false, reason: RejectionReason.NO_NAME };
  }

  // The state or UT entity itself comes back in its own transitive closure.
  if (raw.wikidataId === region.qid) {
    return { accepted: false, reason: RejectionReason.ADMIN_ENTITY };
  }

  if (!raw.coordinates) {
    return { accepted: false, reason: RejectionReason.NO_COORDINATES };
  }

  // Wikidata contains sign-flipped and axis-swapped coordinates. A destination
  // placed in the Indian Ocean is worse than one omitted.
  if (!isPlausibleIndianCoordinate(raw.coordinates)) {
    return { accepted: false, reason: RejectionReason.COORDINATES_OUTSIDE_INDIA };
  }

  if (!raw.imageUrl) return { accepted: false, reason: RejectionReason.NO_IMAGE };
  if (!raw.articleUrl) return { accepted: false, reason: RejectionReason.NO_ARTICLE };

  const verdict = classify(raw.types, raw.designations);
  if (!verdict.included) {
    return {
      accepted: false,
      reason:
        verdict.reason === 'unrecognised class'
          ? RejectionReason.UNRECOGNISED_CLASS
          : RejectionReason.EXCLUDED_CLASS,
      unrecognised: verdict.unrecognised,
    };
  }

  const official = hasOfficialDesignation(raw.designations);

  const draft = {
    category: verdict.category,
    designations: raw.designations ?? [],
  };

  /**
   * Tourism-significance gate.
   *
   * Applied after classification, because the threshold depends on the
   * category: Wikidata's Indian coverage is saturated with small local
   * temples, so Religious must show evidence, while there is no comparable
   * long tail of spurious national parks. See significance.js.
   */
  const significance = assessSignificance(draft, {
    languageCount: raw.sitelinks ?? 0,
    imageCount: raw.imageUrl ? 1 : 0,
  });

  if (significance.verdict === 'exclude') {
    return {
      accepted: false,
      reason: RejectionReason.LOW_SIGNIFICANCE,
      significance,
      name: raw.name,
      category: verdict.category,
    };
  }

  return {
    accepted: true,
    candidate: {
      name: stripDisambiguator(cleanText(raw.name, 150)),
      category: verdict.category,
      tags: deriveTags(raw.types, raw.designations),

      coordinates: raw.coordinates,

      externalIds: {
        wikidata: raw.wikidataId,
        wikipedia: raw.articleUrl,
      },

      // Tier 1 when a government or UNESCO designation confirms it; otherwise
      // Wikidata is the basis and the record is Tier 2.
      sourceTier: official ? 1 : 2,
      designations: raw.designations,

      /**
       * Official recognition is the only defensible automatic signal of
       * prominence available. Everything else stays 'emerging' until a human
       * says otherwise — inventing popularity statistics is forbidden.
       */
      popularity: official ? 'popular' : 'emerging',

      /**
       * Internal ordering signal, not shown to users. Drives review queues and
       * the admission gate — a "significance: 43" badge would be meaningless
       * to a visitor and quietly insulting on a place of worship.
       */
      tourismScore: significance.score,
      significanceReasons: significance.reasons,

      region: { qid: region.qid, name: region.name, kind: region.kind },
      parentQid: raw.parentQid,

      // Enrichment fills these; they are deliberately absent, not guessed.
      shortDescription: null,
      description: null,
      city: null,
      images: raw.imageUrl ? [{ commonsUrl: raw.imageUrl }] : [],

      /**
       * Discovered and curated — NOT verified. These stay distinct: curation
       * says "this looks like a real destination", verification says "a human
       * checked it against the sources". Nothing the pipeline produces is
       * published or verified on its own.
       */
      verified: false,
      published: false,

      needsReview:
        Boolean(verdict.ambiguous) ||
        Boolean(verdict.needsCategoryReview) ||
        significance.verdict === 'review',
      reviewNotes: [
        verdict.ambiguous &&
          `matched several categories (${verdict.ambiguous.join(', ')}); chose ${verdict.category}`,
        verdict.needsCategoryReview &&
          'admitted on official designation with no usable class; category defaulted to heritage',
        significance.verdict === 'review' && `significance: ${significance.why}`,
      ].filter(Boolean),
    },
  };
}

/**
 * Curates a region's raw candidates.
 *
 * Returns accepted candidates plus a full accounting of rejections, so the
 * report can show what was filtered out and why.
 */
export function curateRegion(rawRecords, region) {
  const accepted = [];
  const rejected = [];
  const unrecognisedClasses = new Map();

  /**
   * Significance outcomes, tracked per category so the report can show how
   * many religious candidates were retained, flagged and excluded — and why —
   * rather than just a shrunken total.
   */
  const significance = {};
  const bucket = (category) =>
    (significance[category] ??= { retain: 0, review: 0, exclude: 0, excludedExamples: [] });

  for (const raw of rawRecords) {
    const result = curateCandidate(raw, region);

    if (result.accepted) {
      accepted.push(result.candidate);
      const b = bucket(result.candidate.category);
      b[result.candidate.needsReview ? 'review' : 'retain'] += 1;
      continue;
    }

    if (result.reason === RejectionReason.LOW_SIGNIFICANCE) {
      const b = bucket(result.category);
      b.exclude += 1;
      if (b.excludedExamples.length < 5) {
        b.excludedExamples.push({ name: result.name, score: result.significance.score });
      }
    }

    rejected.push({ name: raw.name, wikidataId: raw.wikidataId, reason: result.reason });

    // Tracked so a systematic gap in the allowlist becomes visible rather than
    // silently shrinking the catalogue.
    for (const qid of result.unrecognised ?? []) {
      unrecognisedClasses.set(qid, (unrecognisedClasses.get(qid) ?? 0) + 1);
    }
  }

  const byReason = {};
  for (const entry of rejected) {
    byReason[entry.reason] = (byReason[entry.reason] ?? 0) + 1;
  }

  const byCategory = {};
  for (const candidate of accepted) {
    byCategory[candidate.category] = (byCategory[candidate.category] ?? 0) + 1;
  }

  return {
    region,
    accepted,
    rejected,
    stats: {
      raw: rawRecords.length,
      accepted: accepted.length,
      rejected: rejected.length,
      byReason,
      byCategory,
      tier1: accepted.filter((c) => c.sourceTier === 1).length,
      needsReview: accepted.filter((c) => c.needsReview).length,
      significance,
    },
    /**
     * Every unrecognised class, not a sample. This list is the input to
     * `npm run taxonomy:resolve`, which walks each one up the P279 subclass
     * chain — truncating it would leave real gaps invisible. A deity-specific
     * subclass like "Shiva temple" is rare in any single region but common
     * nationally, and that is exactly the shape a top-15 sample hides.
     */
    unrecognisedClasses: [...unrecognisedClasses.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([qid, count]) => ({ qid, count })),
  };
}
