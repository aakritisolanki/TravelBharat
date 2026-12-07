/**
 * Escapes regex metacharacters in user input.
 *
 * This is a security control, not a formatting nicety. Without it a query of
 * `a(` throws, `.*` matches the entire collection regardless of the filter, and
 * a nested-quantifier pattern can be made to backtrack catastrophically and
 * pin the event loop — a denial of service from a single search box.
 *
 * Shared by search and by the city name filter so the two cannot drift apart;
 * one escaped call site and one unescaped one is the same as none.
 */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default escapeRegex;
