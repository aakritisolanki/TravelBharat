/**
 * Tourism significance scoring.
 *
 * WHY THIS EXISTS
 * The 36-region dry run produced 3,015 curated destinations of which 1,603 —
 * 53% — were Religious. That is not a classification error: India genuinely
 * has an enormous number of documented temples, and Wikidata reflects it. But
 * a catalogue where one category is half the content is not an encyclopedia,
 * it is a temple directory.
 *
 * The fix is NOT a cap. Capping would discard major pilgrimage sites purely to
 * flatten a percentage, which is exactly what the brief forbids. Instead every
 * candidate is scored on evidence of tourism significance, and the threshold is
 * applied only where the noise actually is.
 *
 * NOTHING HERE IS INVENTED. Every signal is read from data the source already
 * published — designations, article length, language coverage, image count,
 * sitelinks. There is no visitor-number estimate and no popularity guess.
 *
 * The score is INTERNAL. It orders review queues and gates admission; it is not
 * shown to users, because a "significance: 43" badge on a temple would be both
 * meaningless to a visitor and quietly insulting.
 */

/**
 * Signal weights.
 *
 * Ordered by how much they actually evidence tourism relevance rather than
 * mere existence. A UNESCO listing is dispositive; a long article is
 * suggestive; having an image is nearly universal and so worth little.
 */
export const SIGNALS = {
  /** UNESCO World Heritage — the strongest possible signal. */
  worldHeritage: 60,
  /** ASI Monument of National Importance, or state protected. */
  nationalMonument: 45,
  stateProtected: 25,
  /** Protected natural areas carry statutory recognition. */
  protectedArea: 35,
  /**
   * Wikipedia articles in many languages indicate international interest.
   * A purely local shrine has one article; the Taj Mahal has hundreds.
   */
  perLanguageArticle: 2,
  languageCap: 40,
  /** A substantial article means someone had a great deal to write about it. */
  longArticle: 20,
  mediumArticle: 10,
  /** Multiple images on Commons suggest a place people actually photograph. */
  perExtraImage: 3,
  imageCap: 12,
  /** Being linked from many other entities indicates prominence. */
  wellConnected: 15,
};

/**
 * Admission thresholds, per category.
 *
 * Deliberately uneven, because the noise is uneven. Wikidata's Indian coverage
 * is saturated with small neighbourhood temples, so Religious needs real
 * evidence to be admitted. National parks and forts are not mass-catalogued in
 * the same way — there is no long tail of spurious national parks — so a low
 * bar there costs nothing and excluding on score would lose genuine
 * destinations.
 *
 * This is the whole mechanism for correcting the 53% skew: raise the burden of
 * proof where the noise is, not the ceiling on how many can pass.
 */
export const CATEGORY_THRESHOLD = {
  religious: 25,
  nature: 12,
  heritage: 8,
  museum: 8,
  wildlife: 0,
  beach: 0,
  'hill-station': 0,
  adventure: 0,
};

/** Anything at or above this is admitted regardless of category threshold. */
const ALWAYS_ADMIT = 45;

/**
 * Scores one candidate.
 *
 * @param {object} candidate curated candidate
 * @param {object} [evidence] optional enrichment metrics
 * @param {number} [evidence.languageCount] Wikipedia language editions
 * @param {number} [evidence.articleLength] characters in the English article
 * @param {number} [evidence.imageCount] images available
 * @param {number} [evidence.backlinks] entities linking to this one
 * @returns {{score:number, reasons:string[]}}
 */
export function scoreCandidate(candidate, evidence = {}) {
  let score = 0;
  const reasons = [];

  const add = (points, why) => {
    if (points <= 0) return;
    score += points;
    reasons.push(`${why} (+${points})`);
  };

  const designations = candidate.designations ?? [];
  const has = (pattern) => designations.some((d) => pattern.test(d));

  if (has(/world heritage/i)) add(SIGNALS.worldHeritage, 'UNESCO World Heritage');
  else if (has(/monument of national importance/i)) {
    add(SIGNALS.nationalMonument, 'ASI Monument of National Importance');
  } else if (has(/state protected/i)) add(SIGNALS.stateProtected, 'state protected monument');

  if (has(/national park|biosphere|tiger reserve|ramsar|wildlife sanctuary/i)) {
    add(SIGNALS.protectedArea, 'statutory protected area');
  }

  const languages = evidence.languageCount ?? 0;
  if (languages > 1) {
    add(Math.min((languages - 1) * SIGNALS.perLanguageArticle, SIGNALS.languageCap),
      `documented in ${languages} languages`);
  }

  const length = evidence.articleLength ?? 0;
  if (length >= 20_000) add(SIGNALS.longArticle, 'substantial article');
  else if (length >= 6_000) add(SIGNALS.mediumArticle, 'moderate article');

  const images = evidence.imageCount ?? 0;
  if (images > 1) {
    add(Math.min((images - 1) * SIGNALS.perExtraImage, SIGNALS.imageCap), `${images} images`);
  }

  if ((evidence.backlinks ?? 0) >= 40) add(SIGNALS.wellConnected, 'widely referenced');

  return { score, reasons };
}

/**
 * Decides admission.
 *
 * Returns one of `retain`, `review` or `exclude` — never a silent drop. A
 * candidate just below its threshold is sent to review rather than discarded,
 * because the scoring uses proxies and a genuinely significant site with a
 * thin Wikipedia presence is a real possibility.
 */
export function assessSignificance(candidate, evidence = {}) {
  const { score, reasons } = scoreCandidate(candidate, evidence);
  const threshold = CATEGORY_THRESHOLD[candidate.category] ?? 0;

  if (score >= ALWAYS_ADMIT) {
    return { verdict: 'retain', score, threshold, reasons, why: 'strong official recognition' };
  }

  if (score >= threshold) {
    return { verdict: 'retain', score, threshold, reasons, why: 'meets the category threshold' };
  }

  // A near miss is a judgement call, not a rejection.
  if (threshold > 0 && score >= threshold * 0.6) {
    return {
      verdict: 'review',
      score,
      threshold,
      reasons,
      why: `scored ${score} against a threshold of ${threshold} — close enough to warrant a look`,
    };
  }

  return {
    verdict: 'exclude',
    score,
    threshold,
    reasons,
    why:
      reasons.length === 0
        ? 'no evidence of tourism significance beyond existing'
        : `scored ${score}, below the ${candidate.category} threshold of ${threshold}`,
  };
}

/** Summarises a set of assessments for the curation report. */
export function summariseAssessments(assessments) {
  const byCategory = {};

  for (const { candidate, assessment } of assessments) {
    const bucket = (byCategory[candidate.category] ??= {
      retain: 0,
      review: 0,
      exclude: 0,
      scores: [],
    });
    bucket[assessment.verdict] += 1;
    bucket.scores.push(assessment.score);
  }

  for (const bucket of Object.values(byCategory)) {
    const sorted = bucket.scores.sort((a, b) => a - b);
    bucket.medianScore = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    delete bucket.scores;
  }

  return byCategory;
}
