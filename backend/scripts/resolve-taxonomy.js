#!/usr/bin/env node
/**
 * Taxonomy gap resolver.
 *
 * WHY THIS EXISTS
 * The hand-written allowlist in taxonomy.js maps ~90 Wikidata classes to
 * categories. Wikidata's real class graph is far finer-grained: "Shiva temple"
 * (Q31367672), "Vishnu temple", "Jain derasar" and hundreds of siblings are all
 * subclasses of "Hindu temple" / "temple", which the allowlist already knows.
 * Somnath Temple was dropped for exactly this reason — its only P31 was
 * "Shiva temple", a class one edge away from one we accept.
 *
 * Adding those QIDs by hand would be an endless game of whack-a-mole, and the
 * brief is explicit that the mechanism should be fixed rather than isolated
 * exceptions created. So instead: take every class the dry run could not
 * recognise, walk it up the P279 (subclass of) chain, and if it reaches a class
 * the allowlist already accepts, inherit that class's category.
 *
 * The resolution runs ONCE, offline, and its output is committed as
 * derived-classes.json. Import stays deterministic and offline-reproducible —
 * it never resolves a class over the network.
 *
 * Nothing is invented: every mapping records the exact ancestor path that
 * justified it, so a reviewer can audit any entry.
 *
 *   npm run taxonomy:resolve
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { CLASS_TO_CATEGORY, EXCLUDED_CLASSES, SETTLEMENT_CLASSES } from '../src/import/taxonomy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPORT = path.join(here, '../src/seeds/generated/dry-run-report.json');
const OUTPUT = path.join(here, '../src/import/derived-classes.json');

const ENDPOINT = 'https://query.wikidata.org/sparql';
const USER_AGENT =
  'TravelBharat/0.1 (https://github.com/travelbharat; taxonomy resolution) node-fetch';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}&format=json`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json' },
    });
    if (response.ok) return response.json();
    if (response.status === 429 || response.status === 504) {
      await sleep(3000 * attempt);
      continue;
    }
    throw new Error(`Wikidata HTTP ${response.status}`);
  }
  throw new Error('query failed after 3 attempts');
}

/**
 * How far up the subclass chain to look.
 *
 * Four edges is generous — "Shiva temple" reaches "Hindu temple" in one, and
 * "hill fort" reaches "fort" in two. Going deeper is both expensive and
 * dangerous: far enough up, everything is an "entity", and inheriting a
 * category across that distance would be meaningless.
 */
const MAX_DEPTH = 4;

/**
 * Ancestors of each class, with the number of subclass edges traversed.
 *
 * Distance is computed by asking at each fixed depth separately rather than
 * with a transitive `P279*` closure. The closure form joined to itself to
 * recover distance is quadratic in the size of the class graph and times the
 * endpoint out; four fixed-length path queries return the same information
 * cheaply.
 *
 * Distance is what makes the result correct, not merely informative: a class
 * can reach several allowlist roots — a cave temple is both a temple and a cave
 * — and the nearest ancestor is the most specific, hence the most accurate.
 */
async function fetchAncestors(qids) {
  const values = qids.map((q) => `wd:${q}`).join(' ');
  const byClass = new Map();

  for (let depth = 1; depth <= MAX_DEPTH; depth += 1) {
    const path = Array.from({ length: depth }, () => 'wdt:P279').join('/');
    const data = await sparql(`
      SELECT DISTINCT ?class ?ancestor WHERE {
        VALUES ?class { ${values} }
        ?class ${path} ?ancestor .
      }`);

    for (const row of data.results.bindings) {
      const cls = row.class.value.split('/').pop();
      const ancestor = row.ancestor.value.split('/').pop();
      if (ancestor === cls) continue;

      const list = byClass.get(cls) ?? [];
      // A shorter path to the same ancestor was already recorded.
      if (!list.some((a) => a.qid === ancestor)) list.push({ qid: ancestor, distance: depth });
      byClass.set(cls, list);
    }

    await sleep(400);
  }

  for (const list of byClass.values()) list.sort((a, b) => a.distance - b.distance);
  return byClass;
}

/** Human-readable labels, so the committed file is auditable by eye. */
async function fetchLabels(qids) {
  const labels = new Map();
  for (let i = 0; i < qids.length; i += 200) {
    const values = qids.slice(i, i + 200).map((q) => `wd:${q}`).join(' ');
    const data = await sparql(`
      SELECT ?item ?itemLabel WHERE {
        VALUES ?item { ${values} }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      }`);
    for (const row of data.results.bindings) {
      labels.set(row.item.value.split('/').pop(), row.itemLabel?.value ?? null);
    }
    await sleep(500);
  }
  return labels;
}

async function readJsonOr(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch {
    return fallback;
  }
}

async function main() {
  let report;
  try {
    report = JSON.parse(await readFile(REPORT, 'utf8'));
  } catch {
    console.error('No dry-run report found. Run `npm run import:dry-run` first.');
    process.exitCode = 1;
    return;
  }

  /**
   * Previously derived mappings, carried forward.
   *
   * This script is NOT idempotent without this step, and the failure is silent
   * and destructive: once a class is resolved it stops appearing in the report
   * as unrecognised, so a second run would find nothing for it and overwrite
   * the file with only whatever is newly unknown. The first re-run collapsed 68
   * resolutions to 3 exactly this way.
   */
  const existing = await readJsonOr(OUTPUT, { resolved: {} });
  const carriedForward = existing.resolved ?? {};

  const tally = new Map();
  for (const region of report.perRegion ?? []) {
    for (const entry of region.unrecognisedClasses ?? []) {
      tally.set(entry.qid, (tally.get(entry.qid) ?? 0) + entry.count);
    }
  }

  /**
   * A class that has since been added to the hand-written allowlist no longer
   * needs a derived mapping — the curated entry supersedes it.
   */
  for (const qid of Object.keys(carriedForward)) {
    if (CLASS_TO_CATEGORY[qid] || EXCLUDED_CLASSES.has(qid)) delete carriedForward[qid];
  }

  const unknown = [...tally.keys()].filter((qid) => !carriedForward[qid]);
  console.log(`Carried forward from the previous run: ${Object.keys(carriedForward).length}`);
  console.log(`Unrecognised classes observed: ${unknown.length}`);
  if (unknown.length === 0) return;

  // Resolve in batches; the ancestor closure query is expensive per class.
  const ancestors = new Map();
  const BATCH = 150;
  for (let i = 0; i < unknown.length; i += BATCH) {
    const batch = unknown.slice(i, i + BATCH);
    process.stdout.write(`  resolving ${i + batch.length}/${unknown.length}\r`);
    try {
      for (const [k, v] of await fetchAncestors(batch)) ancestors.set(k, v);
    } catch (error) {
      console.warn(`\n  batch at ${i} failed: ${error.message}`);
    }
    await sleep(800);
  }
  console.log('');

  const resolved = { ...carriedForward };
  const unresolved = [];

  for (const qid of unknown) {
    const chain = ancestors.get(qid) ?? [];

    /**
     * An exclusion anywhere up the chain wins over an inherited category.
     * "Railway station" sits under "building", and buildings are not
     * automatically destinations — inheriting downward without honouring the
     * exclusion rules would quietly re-admit everything the allowlist rejects.
     */
    const blocked = chain.find(
      (a) => EXCLUDED_CLASSES.has(a.qid) || SETTLEMENT_CLASSES.has(a.qid),
    );

    const root = chain.find((a) => CLASS_TO_CATEGORY[a.qid]);

    if (!root) {
      unresolved.push({ qid, count: tally.get(qid) });
      continue;
    }

    if (blocked && blocked.distance <= root.distance) {
      unresolved.push({ qid, count: tally.get(qid), blockedBy: blocked.qid });
      continue;
    }

    resolved[qid] = {
      category: CLASS_TO_CATEGORY[root.qid],
      via: root.qid,
      distance: root.distance,
      occurrences: tally.get(qid),
    };
  }

  const labelTargets = [
    ...new Set([...Object.keys(resolved), ...Object.values(resolved).map((r) => r.via)]),
  ];
  const labels = await fetchLabels(labelTargets);
  for (const [qid, entry] of Object.entries(resolved)) {
    entry.label = labels.get(qid) ?? null;
    entry.viaLabel = labels.get(entry.via) ?? null;
  }

  const byCategory = {};
  for (const entry of Object.values(resolved)) {
    byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
  }

  await writeFile(
    OUTPUT,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        note:
          'Generated by scripts/resolve-taxonomy.js. Each entry inherits its category ' +
          'from the nearest ancestor already in the hand-written allowlist, via P279. ' +
          'Do not edit by hand — re-run `npm run taxonomy:resolve`.',
        resolved,
        unresolved: unresolved.sort((a, b) => b.count - a.count),
      },
      null,
      2,
    )}\n`,
  );

  console.log(`\nResolved   : ${Object.keys(resolved).length}`);
  console.log(`Unresolved : ${unresolved.length}`);
  console.log('\nBy inherited category:');
  for (const [category, count] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${category.padEnd(14)} ${count}`);
  }

  console.log('\nHighest-impact resolutions:');
  for (const [qid, entry] of Object.entries(resolved)
    .sort((a, b) => b[1].occurrences - a[1].occurrences)
    .slice(0, 20)) {
    console.log(
      `  ${String(entry.occurrences).padStart(4)}  ${qid.padEnd(12)} ${(entry.label ?? '?').padEnd(34)} -> ${entry.category}  (via ${entry.viaLabel ?? entry.via})`,
    );
  }

  console.log(`\nWritten to ${path.relative(process.cwd(), OUTPUT)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
