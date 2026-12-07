# Loading states — why there is no `loading.tsx`

PRD §30 requires loading, success, empty and error states for every
asynchronous interface. This app satisfies that **without** a route-level
`loading.tsx`, which is a deliberate decision rather than an omission.

## The problem with a route-level `loading.tsx`

A `loading.tsx` wraps its segment — **and every child segment** — in a Suspense
boundary. Next then streams the shell immediately, which commits the HTTP
status as `200` before the page body has run. When a page later calls
`notFound()`, the not-found UI renders correctly but the status **stays 200**.

That is a soft 404: a crawler indexes "we couldn't find that page" as valid
content. Verified empirically against a production build — with a root
`loading.tsx`, `/india/narnia`, `/categories/nope` and an unpublished
destination all returned `200`. Next's own docs confirm it:

> The trade-off is the HTTP status code. Because the check runs inside the
> `<Suspense>` boundary, the response has already begun streaming as a `200`,
> and the status can't change once streaming has started.
> — `next/dist/docs/01-app/03-api-reference/04-functions/not-found.md`

SEO is a primary requirement here (PRD §22) and these routes are the main
indexable surface, so a correct 404 wins over a route-level skeleton.

## How each route handles loading instead

| Route | Strategy |
|---|---|
| `/`, `/explore`, `/categories` | Statically prerendered with ISR. Served instantly from cache; a stale copy is shown while it regenerates, so there is no loading moment to fill |
| `/search` | Streams via **`<Suspense>` inside the page**, around the results and filters. Search cannot 404, so streaming is free here — skeletons show while results load |
| `/india/[state]`, `/india/[state]/[city]`, `/india/[state]/[city]/[destination]`, `/categories/[slug]` | Render fully before responding, so `notFound()` returns a real 404. States are prerendered at build time via `generateStaticParams`; the rest are cached by ISR after first request |

Skeleton components (`CardSkeleton`, `CardGridSkeleton`) live in
`components/ui` and are used by the in-page Suspense boundaries.

## If a future route needs a route-level skeleton

Only add `loading.tsx` to a segment where **no descendant can call
`notFound()`** — otherwise that descendant silently starts returning soft 404s.
Prefer an in-page `<Suspense>` around the slow part instead, which gives the
same perceived performance without touching the response status.
