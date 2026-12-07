import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const { Schema } = mongoose;

/** Cost factor for bcrypt. 12 is a reasonable 2020s default. */
export const BCRYPT_ROUNDS = 12;

export const USER_ROLES = Object.freeze({
  ADMIN: 'admin',
  EDITOR: 'editor',
});

/**
 * Admin users only — TravelBharat Phase 1 has no public accounts, so there is
 * no public registration path and no self-service password reset.
 */
const userSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },

    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },

    /**
     * `select: false` keeps the hash out of every query result unless a caller
     * explicitly asks for it (only the login flow does). Combined with the
     * toJSON transform below, this makes accidental exposure very unlikely.
     */
    passwordHash: {
      type: String,
      required: [true, 'Password is required'],
      select: false,
    },

    role: {
      type: String,
      enum: {
        values: Object.values(USER_ROLES),
        message: 'Role must be either admin or editor',
      },
      default: USER_ROLES.EDITOR,
      index: true,
    },

    /** Lets an account be disabled without deleting it and losing audit history. */
    isActive: { type: Boolean, default: true },

    lastLoginAt: { type: Date },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      /**
       * Defence in depth: even if a query explicitly selects the hash, it can
       * never survive serialisation into an API response.
       */
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        delete ret.id;
        return ret;
      },
    },
  },
);

/**
 * Virtual write-only setter. Assigning `user.password = '...'` marks a plain
 * password for hashing in the pre-save hook, so callers never touch bcrypt
 * directly and a plaintext password is never persisted.
 */
userSchema
  .virtual('password')
  .set(function setPassword(plain) {
    this._plainPassword = plain;
  })
  .get(function getPassword() {
    return undefined;
  });

/**
 * Hashes on `pre('validate')`, NOT `pre('save')`.
 *
 * Mongoose runs validation before the save hooks, so hashing on save would
 * mean `passwordHash` is still empty when its `required` validator runs and a
 * new user could never be created. Hashing here populates the field first.
 */
userSchema.pre('validate', async function hashPassword(next) {
  if (!this._plainPassword) return next();

  if (this._plainPassword.length < 8) {
    return next(new Error('Password must be at least 8 characters'));
  }

  this.passwordHash = await bcrypt.hash(this._plainPassword, BCRYPT_ROUNDS);
  this._plainPassword = undefined;
  return next();
});

/**
 * Constant-time password check.
 *
 * Returns false rather than throwing when the hash was not selected, so a
 * caller that forgets `.select('+passwordHash')` fails closed (denies login)
 * instead of failing open.
 *
 * @param {string} candidate
 * @returns {Promise<boolean>}
 */
userSchema.methods.comparePassword = async function comparePassword(candidate) {
  if (!this.passwordHash || !candidate) return false;
  return bcrypt.compare(candidate, this.passwordHash);
};

userSchema.methods.isAdmin = function isAdmin() {
  return this.role === USER_ROLES.ADMIN;
};

export const User = mongoose.model('User', userSchema);
export default User;
