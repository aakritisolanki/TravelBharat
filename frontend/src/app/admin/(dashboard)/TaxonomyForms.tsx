'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { createState, createCity, createCategory, type ActionState } from '../actions';

/**
 * Inline create forms for the reference data.
 *
 * These entities have few fields, so a form on the list page is faster to use
 * than a separate create route — the admin sees what already exists while
 * adding to it, which prevents most accidental duplicates.
 */

const initial: ActionState = { ok: false };

function Status({ state }: { state: ActionState }) {
  if (!state.message) return null;

  return (
    <p
      role="alert"
      className={`mb-4 flex items-start gap-2 rounded-md p-3 text-sm ${
        state.ok ? 'bg-success-50 text-success-600' : 'bg-danger-50 text-danger-600'
      }`}
    >
      {state.ok ? (
        <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      ) : (
        <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      )}
      <span>{state.message}</span>
    </p>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-clay-600 hover:bg-clay-700 rounded-md px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
    >
      {pending ? 'Saving…' : label}
    </button>
  );
}

const inputClass =
  'w-full rounded-md border border-line-strong bg-white px-3 py-2 text-sm text-ink-900';

function Labelled({
  label,
  htmlFor,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="text-ink-700 mb-1.5 block text-sm font-medium">
        {label}
        {required && <span className="text-danger-600 ml-0.5">*</span>}
      </label>
      {children}
    </div>
  );
}

export function StateForm() {
  const [state, formAction] = useActionState(createState, initial);

  return (
    <form action={formAction} className="border-line rounded-card border bg-white p-5">
      <h2 className="mb-4 text-lg">Add a state or union territory</h2>
      <Status state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Labelled label="Name" htmlFor="state-name" required>
          <input id="state-name" name="name" required className={inputClass} />
        </Labelled>

        <Labelled label="Type" htmlFor="state-type" required>
          <select id="state-type" name="type" required className={inputClass} defaultValue="state">
            <option value="state">State</option>
            <option value="union-territory">Union Territory</option>
          </select>
        </Labelled>

        <Labelled label="Region" htmlFor="state-region" required>
          <select id="state-region" name="region" required className={inputClass} defaultValue="">
            <option value="">Select…</option>
            {['north', 'south', 'east', 'west', 'northeast', 'central'].map((region) => (
              <option key={region} value={region}>
                {region.charAt(0).toUpperCase() + region.slice(1)}
              </option>
            ))}
          </select>
        </Labelled>

        <Labelled label="Capital" htmlFor="state-capital">
          <input id="state-capital" name="capital" className={inputClass} />
        </Labelled>
      </div>

      <div className="mt-4">
        <Labelled label="Short description" htmlFor="state-desc">
          <textarea
            id="state-desc"
            name="shortDescription"
            rows={2}
            maxLength={300}
            className={inputClass}
          />
        </Labelled>
      </div>

      <div className="mt-4">
        <Submit label="Add state" />
      </div>
    </form>
  );
}

export function CityForm({ states }: { states: { _id: string; name: string }[] }) {
  const [state, formAction] = useActionState(createCity, initial);

  return (
    <form action={formAction} className="border-line rounded-card border bg-white p-5">
      <h2 className="mb-4 text-lg">Add a city</h2>
      <Status state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Labelled label="Name" htmlFor="city-name" required>
          <input id="city-name" name="name" required className={inputClass} />
        </Labelled>

        <Labelled label="State" htmlFor="city-state" required>
          <select id="city-state" name="state" required className={inputClass} defaultValue="">
            <option value="">Select…</option>
            {states.map((s) => (
              <option key={s._id} value={s._id}>
                {s.name}
              </option>
            ))}
          </select>
        </Labelled>
      </div>

      <div className="mt-4">
        <Labelled label="Short description" htmlFor="city-desc">
          <textarea
            id="city-desc"
            name="shortDescription"
            rows={2}
            maxLength={300}
            className={inputClass}
          />
        </Labelled>
      </div>

      <div className="mt-4">
        <Submit label="Add city" />
      </div>
    </form>
  );
}

export function CategoryForm() {
  const [state, formAction] = useActionState(createCategory, initial);

  return (
    <form action={formAction} className="border-line rounded-card border bg-white p-5">
      <h2 className="mb-4 text-lg">Add a category</h2>
      <Status state={state} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Labelled label="Name" htmlFor="cat-name" required>
          <input id="cat-name" name="name" required className={inputClass} />
        </Labelled>

        <Labelled label="Icon key" htmlFor="cat-icon">
          <input id="cat-icon" name="icon" placeholder="landmark" className={inputClass} />
        </Labelled>

        <Labelled label="Accent colour" htmlFor="cat-colour">
          <input
            id="cat-colour"
            name="colorAccent"
            placeholder="#8C5A2B"
            pattern="^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$"
            className={inputClass}
          />
        </Labelled>
      </div>

      <div className="mt-4">
        <Labelled label="Description" htmlFor="cat-desc">
          <textarea
            id="cat-desc"
            name="description"
            rows={2}
            maxLength={500}
            className={inputClass}
          />
        </Labelled>
      </div>

      <div className="mt-4">
        <Submit label="Add category" />
      </div>
    </form>
  );
}
