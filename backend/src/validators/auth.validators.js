import { z } from 'zod';
import { pagination, searchTerm } from './common.js';

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('A valid email address is required').max(200),
    // Deliberately NOT length-validated beyond an upper bound: enforcing a
    // minimum here would tell an attacker their guess was too short to be a
    // real password. Max length caps bcrypt work.
    password: z.string().min(1, 'Password is required').max(200),
  })
  .strict();

export const searchQuerySchema = pagination
  .extend({
    q: searchTerm,
    type: z.enum(['all', 'destinations', 'cities', 'states', 'categories']).default('all'),
  })
  .strict();
