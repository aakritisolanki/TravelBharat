'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { ActionState } from '../../actions';
import type { DestinationDetail } from '@/types/api';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const initialState: ActionState = { ok: false };

/**
 * Create/edit form for a destination.
 *
 * Client-side `required` attributes are convenience only. The API validates
 * every field with Zod and is the authority (Rule 7) — which is why this
 * renders whatever field errors come back rather than assuming its own checks
 * were sufficient.
 *
 * Note the absence of `verified` and `state` inputs. Verification is an
 * admin-only action with its own endpoint, and `state` is always derived from
 * the selected city by the API. Neither is settable here, and the API's strict
 * schemas would reject them if they were sent.
 */
export function DestinationForm({
  action,
  destination,
  cities,
  categories,
  submitLabel,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  destination?: DestinationDetail;
  cities: { _id: string; name: string; state: { name: string } }[];
  categories: { _id: string; name: string }[];
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, initialState);

  const errorFor = (field: string) =>
    state.fieldErrors?.find((e) => e.field === `body.${field}` || e.field === field)?.message;

  const coords = destination?.coordinates?.coordinates;

  return (
    <form action={formAction} className="space-y-8">
      {state.message && (
        <p
          role="alert"
          className={`flex items-start gap-2 rounded-md p-3 text-sm ${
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
      )}

      <Fieldset legend="Basics">
        <Field
          label="Name"
          name="name"
          required
          defaultValue={destination?.name}
          error={errorFor('name')}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="City"
            name="city"
            required
            defaultValue={destination?.city._id}
            error={errorFor('city')}
            hint="The state is derived from the city automatically."
            options={cities.map((c) => ({ value: c._id, label: `${c.name} — ${c.state.name}` }))}
          />
          <SelectField
            label="Category"
            name="category"
            required
            defaultValue={destination?.category._id}
            error={errorFor('category')}
            options={categories.map((c) => ({ value: c._id, label: c.name }))}
          />
        </div>

        <Field
          label="Short description"
          name="shortDescription"
          required
          textarea
          rows={2}
          maxLength={300}
          defaultValue={destination?.shortDescription}
          error={errorFor('shortDescription')}
          hint="Used on cards and as the page meta description. Max 300 characters."
        />

        <Field
          label="Description"
          name="description"
          required
          textarea
          rows={7}
          defaultValue={destination?.description}
          error={errorFor('description')}
          hint="Full overview. Blank lines separate paragraphs."
        />

        <Field
          label="Historical significance"
          name="historicalSignificance"
          textarea
          rows={4}
          defaultValue={destination?.historicalSignificance}
          error={errorFor('historicalSignificance')}
        />
      </Fieldset>

      <Fieldset legend="Location">
        <Field
          label="Address"
          name="location"
          defaultValue={destination?.location}
          error={errorFor('location')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Latitude"
            name="latitude"
            type="number"
            step="any"
            defaultValue={coords ? String(coords[1]) : ''}
            error={errorFor('coordinates.latitude')}
            hint="Decimal degrees, e.g. 26.9855"
          />
          <Field
            label="Longitude"
            name="longitude"
            type="number"
            step="any"
            defaultValue={coords ? String(coords[0]) : ''}
            error={errorFor('coordinates.longitude')}
            hint="Both are needed for the map to appear."
          />
        </div>
      </Fieldset>

      <Fieldset legend="Visiting">
        <CheckboxGroup
          legend="Best months to visit"
          name="months"
          options={MONTHS}
          selected={destination?.bestTimeToVisit?.months ?? []}
        />
        <Field
          label="Note on timing"
          name="bestTimeNote"
          defaultValue={destination?.bestTimeToVisit?.note}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Opens" name="timingsOpen" defaultValue={destination?.timings?.open ?? ''} />
          <Field
            label="Closes"
            name="timingsClose"
            defaultValue={destination?.timings?.close ?? ''}
          />
        </div>

        <CheckboxGroup
          legend="Closed on"
          name="closedOn"
          options={WEEKDAYS}
          selected={destination?.timings?.closedOn ?? []}
        />

        <Field
          label="Note on timings"
          name="timingsNote"
          defaultValue={destination?.timings?.note ?? ''}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Entry fee (Indian nationals)"
            name="entryFeeIndian"
            defaultValue={destination?.entryFee?.indian ?? ''}
            hint="Free text, e.g. “₹50”. Leave blank if not confirmed."
          />
          <Field
            label="Entry fee (visitors from abroad)"
            name="entryFeeForeign"
            defaultValue={destination?.entryFee?.foreign ?? ''}
          />
        </div>
        <Field
          label="Note on fees"
          name="entryFeeNote"
          defaultValue={destination?.entryFee?.note ?? ''}
        />
      </Fieldset>

      <Fieldset legend="Classification">
        <Field
          label="Tags"
          name="tags"
          defaultValue={destination?.tags?.join(', ')}
          hint="Comma separated. These feed the search index."
        />

        <div className="space-y-3">
          <Checkbox
            name="published"
            label="Published"
            defaultChecked={destination?.published}
            hint="Visible on the public site."
          />
          <Checkbox
            name="featured"
            label="Featured"
            defaultChecked={destination?.featured}
            hint="Eligible for the homepage."
          />
          <Checkbox
            name="lesserKnown"
            label="Lesser known"
            defaultChecked={destination?.lesserKnown}
            hint="Surfaces in the lesser-known sections."
          />
        </div>
      </Fieldset>

      <div className="border-line flex items-center gap-3 border-t pt-6">
        <Submit label={submitLabel} />
        <p className="text-ink-500 text-xs">
          Verification is a separate admin action and is not set here.
        </p>
      </div>
    </form>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="bg-clay-600 hover:bg-clay-700 rounded-md px-5 py-2.5 text-sm font-medium text-white disabled:opacity-60"
    >
      {pending ? 'Saving…' : label}
    </button>
  );
}

function Fieldset({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-line rounded-card border bg-white p-5">
      <legend className="text-ink-500 px-2 text-sm font-semibold tracking-wide uppercase">
        {legend}
      </legend>
      <div className="mt-2 space-y-4">{children}</div>
    </fieldset>
  );
}

function Field({
  label,
  name,
  hint,
  error,
  textarea,
  ...props
}: {
  label: string;
  name: string;
  hint?: string;
  error?: string;
  textarea?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement> &
  React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = `field-${name}`;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');

  const className =
    'w-full rounded-md border border-line-strong bg-white px-3 py-2 text-sm text-ink-900';

  return (
    <div>
      <label htmlFor={id} className="text-ink-700 mb-1.5 block text-sm font-medium">
        {label}
        {props.required && <span className="text-danger-600 ml-0.5">*</span>}
      </label>

      {textarea ? (
        <textarea
          id={id}
          name={name}
          aria-describedby={describedBy || undefined}
          aria-invalid={error ? true : undefined}
          className={className}
          {...(props as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
        />
      ) : (
        <input
          id={id}
          name={name}
          aria-describedby={describedBy || undefined}
          aria-invalid={error ? true : undefined}
          className={className}
          {...(props as React.InputHTMLAttributes<HTMLInputElement>)}
        />
      )}

      {hint && (
        <p id={`${id}-hint`} className="text-ink-400 mt-1 text-xs">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-danger-600 mt-1 text-xs">
          {error}
        </p>
      )}
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  hint,
  error,
  ...props
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  hint?: string;
  error?: string;
} & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = `field-${name}`;
  return (
    <div>
      <label htmlFor={id} className="text-ink-700 mb-1.5 block text-sm font-medium">
        {label}
        {props.required && <span className="text-danger-600 ml-0.5">*</span>}
      </label>
      <select
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        className="border-line-strong text-ink-900 w-full rounded-md border bg-white px-3 py-2 text-sm"
        {...props}
      >
        <option value="">Select…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && <p className="text-ink-400 mt-1 text-xs">{hint}</p>}
      {error && <p className="text-danger-600 mt-1 text-xs">{error}</p>}
    </div>
  );
}

function CheckboxGroup({
  legend,
  name,
  options,
  selected,
}: {
  legend: string;
  name: string;
  options: string[];
  selected: string[];
}) {
  return (
    <fieldset>
      <legend className="text-ink-700 mb-2 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((option) => (
          <label key={option} className="flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              name={name}
              value={option}
              defaultChecked={selected.includes(option)}
              className="accent-clay-600 h-4 w-4"
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Checkbox({
  name,
  label,
  hint,
  defaultChecked,
}: {
  name: string;
  label: string;
  hint?: string;
  defaultChecked?: boolean;
}) {
  const id = `field-${name}`;
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        name={name}
        type="checkbox"
        defaultChecked={defaultChecked}
        className="accent-clay-600 mt-0.5 h-4 w-4"
      />
      <label htmlFor={id} className="text-sm">
        <span className="text-ink-900 font-medium">{label}</span>
        {hint && <span className="text-ink-400 block text-xs">{hint}</span>}
      </label>
    </div>
  );
}
