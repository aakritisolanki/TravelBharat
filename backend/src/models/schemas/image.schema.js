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

    /** Attribution line, e.g. "Vyacheslav Argenberg — CC BY 4.0". */
    credit: { type: String, trim: true, maxlength: 200 },

    /**
     * The author and licence kept SEPARATELY as well as in `credit`.
     *
     * `credit` is a display string; these are the facts behind it. Storing only
     * the rendered line makes the attribution unverifiable — an integrity check
     * cannot tell "CC BY-SA 4.0" from a typo, and a licence audit would have to
     * parse prose. The import pipeline refuses to publish an image whose licence
     * it could not establish, and that decision needs a field to test.
     */
    artist: { type: String, trim: true, maxlength: 200 },
    licence: { type: String, trim: true, maxlength: 60 },
    licenceUrl: { type: String, trim: true, maxlength: 300 },

    /**
     * Link back to the original file page. Required for correct CC BY / BY-SA
     * attribution, which expects a link to the source alongside the author and
     * licence — a credit string alone does not satisfy those licences.
     */
    sourceUrl: { type: String, trim: true, maxlength: 500 },

    isPrimary: { type: Boolean, default: false },
  },
  { _id: true },
);

export default imageSchema;
