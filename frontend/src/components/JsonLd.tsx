/**
 * Structured-data script tag.
 *
 * THIS IS THE ONLY PLACE IN THE APP THAT USES dangerouslySetInnerHTML.
 * ARCHITECTURE.md §10 bans it outright; JSON-LD is the one genuine exception,
 * because a <script type="application/ld+json"> body must be raw text and
 * React offers no other way to produce one.
 *
 * The exception is made safe by escaping rather than by trust:
 * `JSON.stringify` alone is NOT sufficient. If any string in the payload
 * contained "</script>", the browser's HTML parser would end the script
 * element early and treat the remainder as markup. Escaping `<` to < is
 * invalid HTML to close a tag with but still valid JSON, which closes that
 * hole regardless of what the data contains.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  const json = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}

export default JsonLd;
