import mongoose from 'mongoose';
import { slugify } from '../utils/slugify.js';
import imageSchema from './schemas/image.schema.js';
import geoPointSchema from './schemas/geoPoint.schema.js';

const { Schema } = mongoose;

const citySchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'City name is required'],
      trim: true,
      maxlength: [100, 'City name cannot exceed 100 characters'],
    },

    /**
     * Unique WITHIN a state, not globally — see the compound index below.
     * Several Indian states contain same-named towns, and the URL
     * (`/india/<state>/<city>`) is already scoped by state.
     */
    slug: {
      type: String,
      required: [true, 'City slug is required'],
      lowercase: true,
      trim: true,
    },

    state: {
      type: Schema.Types.ObjectId,
      ref: 'State',
      required: [true, 'City must belong to a state'],
      index: true,
    },

    shortDescription: {
      type: String,
      trim: true,
      maxlength: [300, 'Short description cannot exceed 300 characters'],
    },

    description: { type: String, trim: true },

    heroImage: { type: imageSchema, default: undefined },

    /** Optional. Powers "nearby destinations" and the city map. */
    coordinates: { type: geoPointSchema, default: undefined },

    destinationCount: { type: Number, default: 0, min: 0 },

    featured: { type: Boolean, default: false },
    published: { type: Boolean, default: true },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

// A city slug must be unique within its state, but may repeat across states.
citySchema.index({ state: 1, slug: 1 }, { unique: true });

// Listing and filter queries.
citySchema.index({ published: 1, featured: 1 });
citySchema.index({ state: 1, published: 1, name: 1 });

// 2dsphere indexes are sparse by default, so cities without coordinates are
// simply absent from the index rather than rejected.
citySchema.index({ coordinates: '2dsphere' });

citySchema.virtual('destinations', {
  ref: 'Destination',
  localField: '_id',
  foreignField: 'city',
});

citySchema.pre('validate', function deriveSlug(next) {
  if (!this.slug && this.name) this.slug = slugify(this.name);
  next();
});

citySchema.statics.recomputeCounts = async function recomputeCounts(cityId) {
  const Destination = mongoose.model('Destination');
  const destinationCount = await Destination.countDocuments({ city: cityId, published: true });
  await this.updateOne({ _id: cityId }, { $set: { destinationCount } });
  return { destinationCount };
};

/** Records that would be orphaned by deleting this city. */
citySchema.statics.countDependents = async function countDependents(cityId) {
  const Destination = mongoose.model('Destination');
  const destinations = await Destination.countDocuments({ city: cityId });
  return { destinations, total: destinations };
};

export const City = mongoose.model('City', citySchema);
export default City;
