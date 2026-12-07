'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { ActionState } from '../actions';

/**
 * Runs a Server Action from a table row and reports the outcome.
 *
 * Two behaviours worth noting:
 *
 *  - `confirm` is required for destructive actions. It is a guard against
 *    misclicks, not a security control — the API re-authorises every request.
 *  - A failure is surfaced inline rather than swallowed. That matters most for
 *    the 409 returned when deleting a state or category that still has
 *    dependents: the API's message names the counts, and showing it verbatim
 *    tells the admin exactly what is blocking them.
 */
export function ActionButton({
  action,
  label,
  pendingLabel,
  confirm,
  variant = 'secondary',
  className,
}: {
  action: () => Promise<ActionState>;
  label: string;
  pendingLabel?: string;
  confirm?: string;
  variant?: 'secondary' | 'danger' | 'primary';
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  function run() {
    if (confirm && !window.confirm(confirm)) return;

    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        // The action already revalidated on the server; refresh so this view
        // reflects it without a full navigation.
        router.refresh();
      } else {
        setError(result.message ?? 'Something went wrong');
      }
    });
  }

  const variants = {
    secondary: 'border border-line-strong bg-white text-ink-700 hover:bg-sand-100',
    danger: 'border border-danger-600/30 bg-white text-danger-600 hover:bg-danger-50',
    primary: 'bg-clay-600 text-white hover:bg-clay-700',
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={run}
        disabled={isPending}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 disabled:opacity-60',
          variants[variant],
          className,
        )}
      >
        {isPending && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
        {isPending ? (pendingLabel ?? label) : label}
      </button>

      {error && (
        <span role="alert" className="text-danger-600 max-w-xs text-xs leading-snug">
          {error}
        </span>
      )}
    </span>
  );
}
