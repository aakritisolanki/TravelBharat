import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * Embedded image subdocument, reused by State, City and Destination.
 *
 * Embedded rather than a separate collection: images are always read with
 * their parent, are never queried independently, and the array is small.
 * See ARCHITECTURE.md §4.8.
 *
 * `_id` is kept because the admin image-removal endpoint addresses individual
 * images by id (`DELETE /admin/destinations/:id/images/:imageId`).
 */
export const imageSchema = new Schema(
  {
    url: {
      type: String,
      required: [true, 'Image url is required'],
      trim: true,
    },

    /**
     * Cloudinary public_id. Required to delete the remote asset when the image
     * is removed — without it, deleting a record orphans the file in storage.
     * Absent for the local development driver.
     */
    publicId: { type: String, trim: true },

    /**
     * Alt text is REQUIRED at the schema level so an accessibility failure is
     * impossible to introduce through the admin UI (PRD §25). This is
     * deliberately stricter than the source spec.
     */
    alt: {
      type: String,
      required: [true, 'Image alt text is required for accessibility'],
      trim: true,
      maxlength: [200, 'Alt text cannot exceed 200 characters'],
    },

    caption: { type: String, trim: true, maxlength: 300 },

    /** Attribution, e.g. a Wikimedia Commons author and licence. */
    credit: { type: String, trim: true, maxlength: 200 },

    isPrimary: { type: Boolean, default: false },
  },
  { _id: true },
);

export default imageSchema;
