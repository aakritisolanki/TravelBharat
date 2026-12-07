import mongoose from 'mongoose';
import { slugify } from '../utils/slugify.js';
import imageSchema from './schemas/image.schema.js';

const { Schema } = mongoose;

export const STATE_TYPES = Object.freeze({
  STATE: 'state',
  UNION_TERRITORY: 'union-territory',
});

/** Groupings used by the "Explore India" page. */
export const REGIONS = Object.freeze([
  'north',
  'south',
  'east',
  'west',
  'northeast',
  'central',
]);

/**
 * States and Union Territories share one collection.
 *
 * They have identical structure and appear together in listings and URLs
 * (`/india/goa`, `/india/ladakh`); `type` distinguishes them for filtering.
 * Two collections would mean duplicating every query and route for no benefit.
 */
const stateSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'State name is required'],
      unique: true,
      trim: true,
      maxlength: [100, 'State name cannot exceed 100 characters'],
    },

    slug: {
      type: String,
      required: [true, 'State slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },

    type: {
      type: String,
      enum: {
        values: Object.values(STATE_TYPES),
        message: 'Type must be either state or union-territory',
      },
      required: [true, 'State type is required'],
      index: true,
    },

    capital: { type: String, trim: true, maxlength: 100 },

    region: {
      type: String,
      enum: { values: REGIONS, message: 'Unrecognised region' },
      required: [true, 'Region is required'],
      index: true,
    },

    /** Card copy and the fallback meta description for the state page. */
    shortDescription: {
      type: String,
      trim: true,
      maxlength: [300, 'Short description cannot exceed 300 characters'],
    },

    description: { type: String, trim: true },

    heroImage: { type: imageSchema, default: undefined },

    bestTimeToVisit: { type: String, trim: true, maxlength: 200 },

    languages: {
      type: [String],
      default: [],
      validate: [(v) => v.length <= 20, 'A state cannot list more than 20 languages'],
    },

    /**
     * Cached counters. Denormalised deliberately so listing pages do not run an
     * aggregate per state; recomputed on write via `recomputeCounts`.
     * See ARCHITECTURE.md §2 (denormalisation policy).
     */
    cityCount: { type: Number, default: 0, min: 0 },
    destinationCount: { type: Number, default: 0, min: 0 },

    featured: { type: Boolean, default: false },
    published: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

// Listing queries: featured states, and browse-by-region on Explore India.
stateSchema.index({ published: 1, featured: 1 });
stateSchema.index({ published: 1, region: 1, name: 1 });

/** Cities belonging to this state, populated on demand by the state page. */
stateSchema.virtual('cities', {
  ref: 'City',
  localField: '_id',
  foreignField: 'state',
});

stateSchema.pre('validate', function deriveSlug(next) {
  if (!this.slug && this.name) this.slug = slugify(this.name);
  next();
});

/**
 * Recomputes cached city and destination counts from the source of truth.
 * Only published records are counted, because these numbers are shown publicly.
 *
 * @param {import('mongoose').Types.ObjectId|string} stateId
 */
stateSchema.statics.recomputeCounts = async function recomputeCounts(stateId) {
  const City = mongoose.model('City');
  const Destination = mongoose.model('Destination');

  const [cityCount, destinationCount] = await Promise.all([
    City.countDocuments({ state: stateId, published: true }),
    Destination.countDocuments({ state: stateId, published: true }),
  ]);

  await this.updateOne({ _id: stateId }, { $set: { cityCount, destinationCount } });
  return { cityCount, destinationCount };
};

/**
 * Counts records that would be orphaned by deleting this state.
 *
 * MongoDB does not enforce foreign keys, so this is how referential integrity
 * is actually maintained: the service layer calls this before a delete and
 * returns 409 Conflict when anything depends on the record
 * (ARCHITECTURE.md §2, PRD §18).
 */
stateSchema.statics.countDependents = async function countDependents(stateId) {
  const City = mongoose.model('City');
  const Destination = mongoose.model('Destination');

  const [cities, destinations] = await Promise.all([
    City.countDocuments({ state: stateId }),
    Destination.countDocuments({ state: stateId }),
  ]);

  return { cities, destinations, total: cities + destinations };
};

export const State = mongoose.model('State', stateSchema);
export default State;
