'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { AlertCircle } from 'lucide-react';
import { login, type ActionState } from '../actions';

const initialState: ActionState = { ok: false };

/**
 * Login form.
 *
 * Submits to a Server Action, so credentials go straight from the browser to
 * our own server and the returned JWT is stored in an httpOnly cookie there —
 * it never touches client JavaScript.
 */
export function LoginForm({ next }: { next: string }) {
  const [state, formAction] = useActionState(login, initialState);

  return (
    <form action={formAction} className="border-line shadow-card rounded-card border bg-white p-6">
      <input type="hidden" name="next" value={next} />

      {state.message && !state.ok && (
        // aria-live so the failure is announced, not just shown.
        <p
          role="alert"
          className="bg-danger-50 text-danger-600 mb-5 flex items-start gap-2 rounded-md p-3 text-sm"
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{state.message}</span>
        </p>
      )}

      <div className="space-y-4">
        <div>
          <label htmlFor="email" className="text-ink-700 mb-1.5 block text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
            autoFocus
            className="border-line-strong text-ink-900 h-11 w-full rounded-md border bg-white px-3 text-sm"
          />
        </div>

        <div>
          <label htmlFor="password" className="text-ink-700 mb-1.5 block text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            className="border-line-strong text-ink-900 h-11 w-full rounded-md border bg-white px-3 text-sm"
          />
        </div>
      </div>

      <SubmitButton />
    </form>
  );
}

/**
 * Split out because `useFormStatus` only reports the status of the form it is
 * rendered inside — it must be a child of the <form>, not a sibling.
 */
function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-clay-600 hover:bg-clay-700 mt-6 inline-flex h-11 w-full items-center justify-center rounded-md text-sm font-medium text-white transition-colors duration-150 disabled:opacity-60"
    >
      {pending ? 'Signing in…' : 'Sign in'}
    </button>
  );
}
