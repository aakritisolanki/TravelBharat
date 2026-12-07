import mongoose from 'mongoose';
import { slugify } from '../utils/slugify.js';

const { Schema } = mongoose;

/**
 * Destination categories.
 *
 * Categories are DATA, not code (PRD §13). Nothing in the frontend branches on
 * a hardcoded category name — adding "Wildlife" or "Hill Station" later is an
 * insert, not a deploy. `icon` is a key resolved through a lookup map with a
 * safe fallback, so an unknown icon degrades instead of crashing the page.
 */
const categorySchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      unique: true,
      trim: true,
      maxlength: [60, 'Category name cannot exceed 60 characters'],
    },

    slug: {
      type: String,
      required: [true, 'Category slug is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },

    description: { type: String, trim: true, maxlength: 500 },

    /** Icon key, not a path — resolved client-side against a known icon set. */
    icon: { type: String, trim: true, default: 'map-pin' },

    /** Hex accent used for category badges. */
    colorAccent: {
      type: String,
      trim: true,
      match: [/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'colorAccent must be a hex colour'],
      default: '#8C5A2B',
    },

    /**
     * Categories are disabled, never hard-deleted, because destinations
     * reference them (PRD §18).
     */
    isActive: { type: Boolean, default: true, index: true },

    sortOrder: { type: Number, default: 0 },

    destinationCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

categorySchema.index({ isActive: 1, sortOrder: 1 });

categorySchema.pre('validate', function deriveSlug(next) {
  if (!this.slug && this.name) this.slug = slugify(this.name);
  next();
});

/**
 * Recomputes the cached published-destination count.
 * Called after any destination write that touches this category.
 *
 * The Destination model is resolved lazily via `mongoose.model` rather than a
 * top-level import, because Destination imports back into this area and a
 * static import would create a cycle.
 *
 * @param {import('mongoose').Types.ObjectId|string} categoryId
 */
categorySchema.statics.recomputeCounts = async function recomputeCounts(categoryId) {
  const Destination = mongoose.model('Destination');
  const destinationCount = await Destination.countDocuments({
    category: categoryId,
    published: true,
  });
  await this.updateOne({ _id: categoryId }, { $set: { destinationCount } });
  return { destinationCount };
};

/**
 * Number of destinations referencing this category, regardless of publication
 * state. Used to block a destructive change that would orphan records.
 */
categorySchema.statics.countDependents = async function countDependents(categoryId) {
  const Destination = mongoose.model('Destination');
  return { destinations: await Destination.countDocuments({ category: categoryId }) };
};

export const Category = mongoose.model('Category', categorySchema);
export default Category;
