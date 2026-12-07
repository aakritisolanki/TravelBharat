import mongoose from 'mongoose';
import { slugify } from '../utils/slugify.js';
import imageSchema from './schemas/image.schema.js';
import geoPointSchema from './schemas/geoPoint.schema.js';

const { Schema } = mongoose;

export const MONTHS = Object.freeze([
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]);

export const WEEKDAYS = Object.freeze([
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]);

/**
 * Structured rather than free text, so "destinations best visited in October"
 * becomes a query later without reprocessing prose.
 */
const bestTimeSchema = new Schema(
  {
    months: {
      type: [String],
      enum: { values: MONTHS, message: '{VALUE} is not a valid month' },
      default: [],
    },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false },
);

/**
 * Fees are STRINGS, not numbers.
 *
 * Real entry fees are conditional ("Rs 50, free for children under 15") and
 * change frequently. Storing a number would force us to either fabricate
 * precision or lose the conditions — both worse than storing the published
 * text verbatim. `null` means "not recorded", which is different from "free".
 */
const entryFeeSchema = new Schema(
  {
    indian: { type: String, trim: true, maxlength: 200, default: null },
    foreign: { type: String, trim: true, maxlength: 200, default: null },
    note: { type: String, trim: true, maxlength: 300, default: null },
  },
  { _id: false },
);

const timingsSchema = new Schema(
  {
    open: { type: String, trim: true, maxlength: 50, default: null },
    close: { type: String, trim: true, maxlength: 50, default: null },
    closedOn: {
      type: [String],
      enum: { values: WEEKDAYS, message: '{VALUE} is not a valid weekday' },
      default: [],
    },
    note: { type: String, trim: true, maxlength: 300, default: null },
  },
  { _id: false },
);

/**
 * Provenance for a factual claim. Required by the content-accuracy strategy
 * (PRD §31, ARCHITECTURE.md R-2): seeded content is unverified until a human
 * checks it against these sources.
 */
const sourceSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 200 },
    url: { type: String, trim: true, maxlength: 500 },

    /**
     * Which layer the claim came from. Tier 1 is official — a government body,
     * ASI, UNESCO, a state tourism department. Tier 2 is Wikidata, Tier 3 is
     * Wikipedia. When two sources disagree the lower tier wins, so the tier has
     * to be stored rather than inferred from the URL at read time.
     */
    tier: { type: Number, enum: [1, 2, 3], default: null },
    type: { type: String, trim: true, maxlength: 40, default: null },

    /**
     * When the source was read. A citation without a date cannot be checked
     * against what the source says today.
     */
    accessedAt: { type: Date, default: null },
  },
  { _id: false },
);

/**
 * Attribution for text quoted from an external source.
 *
 * Wikipedia is CC BY-SA 4.0, which REQUIRES naming the source and the licence
 * and linking back. A description imported without this cannot lawfully be
 * published, so the fields travel on the record rather than being reconstructed
 * in the view layer.
 */
const descriptionSourceSchema = new Schema(
  {
    type: { type: String, trim: true, maxlength: 40 },
    tier: { type: Number, enum: [1, 2, 3], default: 3 },
    title: { type: String, trim: true, maxlength: 300 },
    url: { type: String, trim: true, maxlength: 500 },
    licence: { type: String, trim: true, maxlength: 60 },
    licenceUrl: { type: String, trim: true, maxlength: 300 },
    accessedAt: { type: Date, default: null },
  },
  { _id: false },
);

const destinationSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Destination name is required'],
      trim: true,
      maxlength: [150, 'Destination name cannot exceed 150 characters'],
    },

    /** Unique within its city — see the compound index below. */
    slug: {
      type: String,
      required: [true, 'Destination slug is required'],
      lowercase: true,
      trim: true,
    },

    /**
     * `state` is denormalised alongside `city` even though it is derivable via
     * the city. It lets state-level listings and the composable state+category
     * filter run as a single indexed query instead of a lookup through City.
     * The pre-save hook below keeps it consistent with the city.
     */
    state: {
      type: Schema.Types.ObjectId,
      ref: 'State',
      required: [true, 'Destination must belong to a state'],
      index: true,
    },

    city: {
      type: Schema.Types.ObjectId,
      ref: 'City',
      required: [true, 'Destination must belong to a city'],
      index: true,
    },

    category: {
      type: Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Destination must have a category'],
      index: true,
    },

    /** Card copy, and the meta description fallback for the detail page. */
    shortDescription: {
      type: String,
      required: [true, 'Short description is required'],
      trim: true,
      maxlength: [300, 'Short description cannot exceed 300 characters'],
    },

    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
    },

    historicalSignificance: { type: String, trim: true },

    bestTimeToVisit: { type: bestTimeSchema, default: () => ({}) },
    entryFee: { type: entryFeeSchema, default: () => ({}) },
    timings: { type: timingsSchema, default: () => ({}) },

    /** Human-readable address. */
    location: { type: String, trim: true, maxlength: 300 },

    coordinates: { type: geoPointSchema, default: undefined },

    images: { type: [imageSchema], default: [] },

    /**
     * Curated related destinations. Rendered first on the detail page; when
     * empty the API falls back to a geospatial $near query, then to same-city
     * results (ARCHITECTURE.md R-8).
     */
    nearbyAttractions: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Destination' }],
      default: [],
      validate: [
        (v) => v.length <= 12,
        'A destination cannot list more than 12 nearby attractions',
      ],
    },

    tags: { type: [String], default: [] },

    sources: { type: [sourceSchema], default: [] },

    descriptionSource: { type: descriptionSourceSchema, default: null },

    /**
     * Stable identifiers in the upstream datasets.
     *
     * These are what make a re-import an UPDATE rather than a duplicate. Name
     * matching alone cannot do it: India has many temples sharing a name, and
     * transliteration varies between runs.
     */
    externalIds: {
      wikidata: { type: String, trim: true, maxlength: 32, default: null },
      wikipedia: { type: String, trim: true, maxlength: 500, default: null },
    },

    /** Highest-authority source backing this record. See `sourceSchema.tier`. */
    sourceTier: { type: Number, enum: [1, 2, 3], default: null },

    /**
     * Coarse prominence band, NOT a computed popularity score. Only an official
     * designation promotes a record automatically; everything else stays
     * 'emerging' until a human decides otherwise. Inventing visitor numbers to
     * rank destinations is expressly forbidden.
     */
    popularity: {
      type: String,
      enum: ['popular', 'emerging'],
      default: 'emerging',
    },

    /**
     * Internal curation score from the import pipeline. Orders review queues
     * and gates admission; never rendered. A "significance: 43" badge would be
     * meaningless to a visitor and quietly insulting on a place of worship.
     */
    tourismScore: { type: Number, default: null, select: false },

    /** Content moderation state (PRD §31). */
    verified: { type: Boolean, default: false, index: true },
    verifiedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },

    /**
     * Defaults to false: a newly created destination is a draft until someone
     * publishes it. Public queries always filter on `published: true`.
     */
    published: { type: Boolean, default: false, index: true },

    featured: { type: Boolean, default: false },

    /** Surfaces the "lesser-known destinations" sections (PRD §8, §10). */
    lesserKnown: { type: Boolean, default: false },

    viewCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

/* -------------------------------------------------------------------------
 * Indexes — matched to the exact query shapes in ARCHITECTURE.md §4.7 / §15.
 * ---------------------------------------------------------------------- */

// URL identity: /india/<state>/<city>/<destination>
destinationSchema.index({ city: 1, slug: 1 }, { unique: true });

// Single-facet listings.
destinationSchema.index({ state: 1, published: 1 });
destinationSchema.index({ city: 1, published: 1 });
destinationSchema.index({ category: 1, published: 1 });

// Composable state + city + category filtering.
destinationSchema.index({ state: 1, city: 1, category: 1, published: 1 });

// Homepage sections.
destinationSchema.index({ published: 1, featured: 1 });
destinationSchema.index({ published: 1, lesserKnown: 1 });
destinationSchema.index({ published: 1, viewCount: -1 });

// Admin dashboard metrics and the moderation queue.
destinationSchema.index({ verified: 1, published: 1 });

// "Nearby attractions" geospatial fallback.
destinationSchema.index({ coordinates: '2dsphere' });

// Global search. Weights make a name match outrank a description match.
destinationSchema.index(
  { name: 'text', tags: 'text', location: 'text', shortDescription: 'text' },
  {
    name: 'destination_text_search',
    weights: { name: 10, tags: 5, location: 3, shortDescription: 1 },
  },
);

/* ------------------------------------------------------------------------- */

destinationSchema.pre('validate', function deriveSlug(next) {
  if (!this.slug && this.name) this.slug = slugify(this.name);
  next();
});

/**
 * Keeps the denormalised `state` honest and blocks self-referential "nearby"
 * links. Without the first check, an admin could move a destination to a city
 * in another state and leave `state` pointing at the old one — which would
 * corrupt every state-scoped listing and produce a URL that 404s.
 *
 * Registered on `pre('validate')`, NOT `pre('save')`: `state` is a required
 * field, and Mongoose validates before the save hooks. On `save` this hook
 * would run too late, so a caller supplying only `city` — which is exactly
 * what the admin form does — would fail validation before `state` was derived.
 */
destinationSchema.pre('validate', async function enforceConsistency(next) {
  if (this.isModified('city') || this.isNew) {
    const City = mongoose.model('City');
    const city = await City.findById(this.city).select('state').lean();

    if (!city) {
      return next(new Error('Referenced city does not exist'));
    }
    // The city is the authority for which state a destination is in.
    this.state = city.state;
  }

  if (this.nearbyAttractions?.length) {
    const self = this._id.toString();
    this.nearbyAttractions = this.nearbyAttractions.filter((id) => id.toString() !== self);
  }

  return next();
});

/** Convenience accessor for the card/hero image. */
destinationSchema.virtual('primaryImage').get(function primaryImage() {
  if (!this.images?.length) return null;
  return this.images.find((image) => image.isPrimary) ?? this.images[0];
});

/**
 * Recomputes every cached counter affected by this destination, in parallel.
 * Called by the service layer after create, update, publish and delete.
 *
 * @param {{state?: unknown, city?: unknown, category?: unknown}} refs
 */
destinationSchema.statics.recomputeRelatedCounts = async function recomputeRelatedCounts(refs) {
  const State = mongoose.model('State');
  const City = mongoose.model('City');
  const Category = mongoose.model('Category');

  await Promise.all([
    refs.state ? State.recomputeCounts(refs.state) : null,
    refs.city ? City.recomputeCounts(refs.city) : null,
    refs.category ? Category.recomputeCounts(refs.category) : null,
  ]);
};

/**
 * Destinations that reference this one as a nearby attraction. Deleting a
 * destination must clean these up, or the detail page would try to populate a
 * dangling reference.
 */
destinationSchema.statics.countDependents = async function countDependents(destinationId) {
  const referencedBy = await this.countDocuments({ nearbyAttractions: destinationId });
  return { referencedBy, total: referencedBy };
};

/** Removes this destination from every other destination's nearby list. */
destinationSchema.statics.detachFromNearby = async function detachFromNearby(destinationId) {
  const result = await this.updateMany(
    { nearbyAttractions: destinationId },
    { $pull: { nearbyAttractions: destinationId } },
  );
  return result.modifiedCount ?? 0;
};

export const Destination = mongoose.model('Destination', destinationSchema);
export default Destination;
