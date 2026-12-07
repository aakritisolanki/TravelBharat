import { comparisonKey, distanceMetres, editDistance, stripDisambiguator } from './normalize.js';

/**
 * Duplicate detection.
 *
 * Three kinds of duplicate have to be caught, and they need different
 * treatment:
 *
 *  1. The SAME Wikidata entity returned twice (multiple P31 values, or an item
 *     matching two regions). Certain — merge silently.
 *  2. An imported candidate that is one of the 62 hand-written destinations
 *     under a different spelling. Must enrich the existing record, never
 *     create a second one.
 *  3. Two distinct Wikidata entities for one real place — typically the
 *     monument and the settlement around it, or an English and a
 *     transliterated name.
 *
 * Only case 1 is decided automatically. Cases 2 and 3 are scored, and anything
 * below certainty is FLAGGED FOR REVIEW rather than merged or dropped. Deleting
 * a legitimate destination because a fuzzy match fired is worse than importing
 * a duplicate that a human can later merge.
 */

/** Metres within which two same-named records are almost certainly one place. */
const SAME_PLACE_RADIUS = 600;
/** Beyond this, a name collision is far more likely to be two different places. */
const DIFFERENT_PLACE_RADIUS = 5_000;

export const MatchConfidence = {
  EXACT: 'exact', // same external id
  HIGH: 'high', // same key AND co-located
  REVIEW: 'review', // suggestive but not conclusive
  NONE: 'none',
};

/**
 * Compares a candidate against one existing record.
 *
 * @param {{name:string, externalIds?:{wikidata?:string}, coordinates?:{latitude:number,longitude:number}}} candidate
 * @param {{name:string, externalIds?:{wikidata?:string}, coordinates?:{latitude:number,longitude:number}, city?:string}} existing
 */
export function compareRecords(candidate, existing) {
  // 1. Same entity id — no ambiguity at all.
  const candidateId = candidate.externalIds?.wikidata;
  const existingId = existing.externalIds?.wikidata;
  if (candidateId && existingId && candidateId === existingId) {
    return { confidence: MatchConfidence.EXACT, reason: `same Wikidata id ${candidateId}` };
  }

  const keyA = comparisonKey(stripDisambiguator(candidate.name));
  const keyB = comparisonKey(stripDisambiguator(existing.name));
  const sameKey = keyA.length > 0 && keyA === keyB;

  const metres = distanceMetres(candidate.coordinates, existing.coordinates);
  const haveBothCoords = Number.isFinite(metres);

  if (sameKey && haveBothCoords && metres <= SAME_PLACE_RADIUS) {
    return {
      confidence: MatchConfidence.HIGH,
      reason: `name key "${keyA}" and ${Math.round(metres)}m apart`,
    };
  }

  // Same name but far apart: genuinely common in India — many cities have a
  // Jagdish Temple. Not a duplicate.
  if (sameKey && haveBothCoords && metres > DIFFERENT_PLACE_RADIUS) {
    return {
      confidence: MatchConfidence.NONE,
      reason: `shared name key but ${Math.round(metres / 1000)}km apart`,
    };
  }

  if (sameKey) {
    return {
      confidence: MatchConfidence.REVIEW,
      reason: haveBothCoords
        ? `name key "${keyA}" and ${Math.round(metres)}m apart — between thresholds`
        : `name key "${keyA}" but coordinates missing on one side`,
    };
  }

  /**
   * Near-miss names. Catches the variants rule-based folding cannot —
   * "Amber"/"Amer", "Thanjavur"/"Tanjore" — but only ever raises them for
   * review, because an edit distance of two also separates plenty of genuinely
   * different places.
   */
  const nameGap = editDistance(keyA, keyB, 2);
  if (nameGap <= 2 && keyA.length >= 4) {
    if (haveBothCoords && metres <= SAME_PLACE_RADIUS) {
      return {
        confidence: MatchConfidence.REVIEW,
        reason: `near-identical names ("${keyA}" vs "${keyB}") ${Math.round(metres)}m apart`,
      };
    }
    if (!haveBothCoords) {
      return {
        confidence: MatchConfidence.REVIEW,
        reason: `near-identical names ("${keyA}" vs "${keyB}") but no coordinates to corroborate`,
      };
    }
  }

  // Different names, effectively the same spot. Usually the monument entity
  // and the locality entity for the same attraction.
  if (haveBothCoords && metres <= 120) {
    return {
      confidence: MatchConfidence.REVIEW,
      reason: `different names but only ${Math.round(metres)}m apart`,
    };
  }

  return { confidence: MatchConfidence.NONE, reason: 'no match' };
}

/**
 * Partitions candidates against the existing catalogue.
 *
 * Returns records to import, records that should enrich an existing
 * destination, and records a human must adjudicate. Nothing is discarded
 * except exact re-imports of the same entity.
 */
export function partitionCandidates(candidates, existing) {
  const newRecords = [];
  const enrich = [];
  const review = [];
  /**
   * The same entity returned by two regions' queries — a site near a border
   * appears in both transitive closures. Collapsing them is correct, but it is
   * reported rather than silent, so the output always reconciles against the
   * input count.
   */
  const collapsed = [];
  const seenIds = new Set();
  const seenKeys = new Map();

  for (const candidate of candidates) {
    const id = candidate.externalIds?.wikidata;

    // Case 1: the same entity appearing twice within this run.
    if (id && seenIds.has(id)) {
      collapsed.push({ candidate, reason: `duplicate Wikidata id ${id} within this run` });
      continue;
    }
    if (id) seenIds.add(id);

    let best = { confidence: MatchConfidence.NONE };
    let match = null;

    for (const record of existing) {
      const result = compareRecords(candidate, record);
      if (rank(result.confidence) > rank(best.confidence)) {
        best = result;
        match = record;
      }
      if (best.confidence === MatchConfidence.EXACT) break;
    }

    if (best.confidence === MatchConfidence.EXACT || best.confidence === MatchConfidence.HIGH) {
      enrich.push({ candidate, existing: match, ...best });
      continue;
    }

    if (best.confidence === MatchConfidence.REVIEW) {
      review.push({ candidate, existing: match, ...best });
      continue;
    }

    // Case 3: collision against another candidate in the same run.
    const key = comparisonKey(stripDisambiguator(candidate.name));
    const previous = seenKeys.get(key);
    if (previous) {
      const result = compareRecords(candidate, previous);
      if (result.confidence !== MatchConfidence.NONE) {
        review.push({ candidate, existing: previous, ...result, withinBatch: true });
        continue;
      }
    }
    seenKeys.set(key, candidate);

    newRecords.push(candidate);
  }

  return { newRecords, enrich, review, collapsed };
}

function rank(confidence) {
  return { none: 0, review: 1, high: 2, exact: 3 }[confidence] ?? 0;
}
