import crypto from 'node:crypto';
import env from '../config/env.js';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { User, USER_ROLES } from '../models/index.js';

/**
 * Creates an admin or editor account from the command line.
 *
 * PRD §18 scopes the admin dashboard to destination, state, city and category
 * management — user management is deliberately not part of it. Additional
 * accounts are therefore provisioned by an operator here rather than through a
 * self-service UI, which keeps account creation off the public attack surface
 * entirely.
 *
 * Usage:
 *   npm run user:create -- --email=someone@example.com --name="Some One" --role=editor
 *
 * On Windows PowerShell npm swallows the `--` flags, so invoke node directly:
 *   node src/seeds/create-user.js --email=someone@example.com --name="Some One" --role=editor
 *
 * The password is taken from --password, or generated and printed once.
 * An existing account is never modified.
 */

function parseArgs() {
  const args = {};
  for (const arg of process.argv.slice(2)) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (match) args[match[1]] = match[2];
  }
  return args;
}

async function run() {
  const args = parseArgs();
  const email = (args.email ?? '').trim().toLowerCase();
  const name = (args.name ?? '').trim();
  const role = args.role ?? USER_ROLES.EDITOR;

  if (!email || !name) {
    console.error(
      'Usage: npm run user:create -- --email=<email> --name="<name>" [--role=admin|editor] [--password=<password>]',
    );
    process.exit(1);
  }

  if (!Object.values(USER_ROLES).includes(role)) {
    console.error(
      `Invalid role "${role}". Must be one of: ${Object.values(USER_ROLES).join(', ')}`,
    );
    process.exit(1);
  }

  await connectDatabase();

  const existing = await User.findOne({ email });
  if (existing) {
    console.error(`A user with email ${email} already exists (role: ${existing.role}).`);
    await disconnectDatabase();
    process.exit(1);
  }

  const provided = args.password;
  const password = provided ?? crypto.randomBytes(12).toString('base64url');

  await User.create({ name, email, password, role });

  console.log('');
  console.log('='.repeat(72));
  console.log(`  ACCOUNT CREATED  (${role})`);
  console.log(`  Name:     ${name}`);
  console.log(`  Email:    ${email}`);
  if (provided) {
    console.log('  Password: (taken from --password)');
  } else {
    console.log(`  Password: ${password}`);
    console.log('  This is shown once and is not recoverable.');
  }
  console.log('='.repeat(72));
  console.log('');

  if (env.isProduction && !provided) {
    console.warn('Generated in production — change this password after first sign-in.');
  }

  await disconnectDatabase();
}

run().catch(async (err) => {
  console.error(err.message);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
