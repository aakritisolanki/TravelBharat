import Link from 'next/link';
import { getCategories } from '@/lib/queries';

/**
 * Site footer. A server component, so the category list comes from the
 * database rather than being hardcoded (PRD §13) and costs no client JS.
 */
export async function Footer() {
  // The footer must never take the page down, so a failure here degrades to
  // an empty category column.
  const categories = await getCategories()
    .then((result) => result.data)
    .catch(() => []);

  const year = new Date().getFullYear();

  return (
    <footer className="border-line bg-sand-100 mt-auto border-t">
      <div className="mx-auto w-full max-w-7xl px-5 py-14 sm:px-8">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <p className="font-display text-lg font-semibold">
              Travel<span className="text-clay-600">Bharat</span>
            </p>
            <p className="text-ink-500 mt-3 max-w-xs text-sm">
              A structured guide to tourist destinations across India, organised state by state and
              city by city.
            </p>
          </div>

          <nav aria-labelledby="footer-explore">
            <h2 id="footer-explore" className="text-ink-900 font-sans text-sm font-semibold">
              Explore
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link href="/explore" className="text-ink-500 hover:text-clay-700">
                  States &amp; Union Territories
                </Link>
              </li>
              <li>
                <Link href="/categories" className="text-ink-500 hover:text-clay-700">
                  All categories
                </Link>
              </li>
              <li>
                <Link href="/search" className="text-ink-500 hover:text-clay-700">
                  Search destinations
                </Link>
              </li>
            </ul>
          </nav>

          <nav aria-labelledby="footer-categories">
            <h2 id="footer-categories" className="text-ink-900 font-sans text-sm font-semibold">
              Categories
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              {categories.map((category) => (
                <li key={category._id}>
                  <Link
                    href={`/categories/${category.slug}`}
                    className="text-ink-500 hover:text-clay-700"
                  >
                    {category.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div>
            <h2 className="text-ink-900 font-sans text-sm font-semibold">About</h2>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link href="/about" className="text-ink-500 hover:text-clay-700">
                  About TravelBharat
                </Link>
              </li>
              <li>
                <Link href="/admin" className="text-ink-500 hover:text-clay-700">
                  Admin
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="rule-jaali mt-12" />

        <div className="text-ink-400 mt-6 flex flex-col gap-3 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} TravelBharat. Explore India, one destination at a time.</p>
          {/* Licence compliance: the per-image credit is shown on the image
              itself; this states the collective source. */}
          <p>
            Destination photography from{' '}
            <a
              href="https://commons.wikimedia.org"
              className="hover:text-clay-700 underline"
              rel="noopener noreferrer"
              target="_blank"
            >
              Wikimedia Commons
            </a>
            , under the licence shown on each image.
          </p>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
