import type { Metadata } from 'next';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Sign in' };

export default async function AdminLoginPage({ searchParams }: PageProps<'/admin/login'>) {
  const params = await searchParams;
  const nextParam = Array.isArray(params.next) ? params.next[0] : params.next;

  // Only a same-site path is ever carried through, so this cannot be turned
  // into an open redirect. The action re-checks before redirecting.
  const next = nextParam?.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/admin';

  return (
    <div className="flex min-h-[80vh] items-center justify-center px-5 py-16">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <p className="font-display text-2xl font-semibold">
            Travel<span className="text-clay-600">Bharat</span>
          </p>
          <h1 className="mt-6 text-2xl">Admin sign in</h1>
          <p className="text-ink-500 mt-2 text-sm">
            Content management for the TravelBharat catalogue.
          </p>
        </div>

        <LoginForm next={next} />
      </div>
    </div>
  );
}
