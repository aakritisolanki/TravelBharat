'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import env from '@/lib/env';
import { ApiError } from '@/lib/api';
import { adminFetch, extractFieldErrors, type FieldError } from '@/lib/admin-api';
import { setSessionToken, clearSessionToken } from '@/lib/session';

/**
 * Admin mutations, as Server Actions.
 *
 * WHY SERVER ACTIONS RATHER THAN THE BFF PROXY PLANNED IN ARCHITECTURE §7.3
 * The proxy existed to keep the JWT off the browser and to make CSRF
 * structurally impossible. Server Actions deliver both properties with less
 * machinery: the handler runs on the server, reads the httpOnly cookie itself,
 * and Next verifies the Origin against the Host on every action invocation.
 * A generic pass-through proxy would have been an extra hop and an extra piece
 * of surface area for exactly the same guarantees. The security model is
 * unchanged; only the mechanism is simpler.
 *
 * Every action returns a plain, serialisable result rather than throwing, so
 * forms can render field-level errors instead of hitting an error boundary.
 */

export interface ActionState {
  ok: boolean;
  message?: string;
  fieldErrors?: FieldError[];
}

/**
 * Invalidates the caches a content change affects.
 *
 * The admin views are uncached, but the public site is served from ISR — so
 * without this, verifying or publishing a destination would not show on the
 * live site until its revalidation window expired (up to 15 minutes), and the
 * admin would reasonably conclude the change had not worked.
 *
 * `/india` is revalidated as a layout, which covers every state, city and
 * destination page beneath it. Broader than strictly necessary, but a
 * destination change can alter state and city counts and listings too, and
 * these pages regenerate cheaply.
 */
function revalidateContent(): void {
  revalidatePath('/admin');
  revalidatePath('/admin/destinations');
  revalidatePath('/india', 'layout');
  revalidatePath('/explore');
  revalidatePath('/categories', 'layout');
  revalidatePath('/');
}

/** Maps an API failure into something a form can display. */
function toActionState(error: unknown, fallback: string): ActionState {
  if (error instanceof ApiError) {
    return {
      ok: false,
      message: error.message,
      fieldErrors: extractFieldErrors(error),
    };
  }
  return { ok: false, message: fallback };
}

/* ------------------------------------------------------------------- Auth */

export async function login(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const next = String(formData.get('next') ?? '/admin');

  if (!email || !password) {
    return { ok: false, message: 'Enter your email and password.' };
  }

  let token: string;
  try {
    // Called directly rather than through adminFetch: there is no session yet.
    const response = await fetch(`${env.apiBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, password }),
      cache: 'no-store',
    });

    const payload = await response.json().catch(() => null);

    if (!response.ok || !payload?.success) {
      // Pass the API's message through unchanged — it is deliberately
      // identical for unknown email and wrong password, so this cannot be
      // used to enumerate accounts.
      return { ok: false, message: payload?.message ?? 'Invalid email or password' };
    }

    token = payload.data.token;
  } catch {
    return { ok: false, message: 'Unable to reach the server. Please try again.' };
  }

  await setSessionToken(token);

  // Only ever redirect to a path on this site; an attacker-supplied absolute
  // URL in `next` would otherwise turn login into an open redirect.
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/admin';
  redirect(safeNext);
}

export async function logout(): Promise<void> {
  await clearSessionToken();
  redirect('/admin/login');
}

/* ----------------------------------------------------------- Destinations */

export async function setVerified(id: string, verified: boolean): Promise<ActionState> {
  try {
    await adminFetch(`/admin/destinations/${id}/verify`, {
      method: 'PATCH',
      body: { verified },
    });
    revalidateContent();
    return { ok: true, message: verified ? 'Marked as verified' : 'Verification removed' };
  } catch (error) {
    return toActionState(error, 'Could not update verification');
  }
}

export async function setPublished(id: string, published: boolean): Promise<ActionState> {
  try {
    await adminFetch(`/admin/destinations/${id}/publish`, {
      method: 'PATCH',
      body: { published },
    });
    revalidateContent();
    return { ok: true, message: published ? 'Published' : 'Unpublished' };
  } catch (error) {
    return toActionState(error, 'Could not update publication state');
  }
}

export async function deleteDestination(id: string): Promise<ActionState> {
  try {
    await adminFetch(`/admin/destinations/${id}`, { method: 'DELETE' });
    revalidateContent();
    return { ok: true, message: 'Destination deleted' };
  } catch (error) {
    return toActionState(error, 'Could not delete destination');
  }
}

/** Parses the destination form into the API's expected shape. */
function readDestinationForm(formData: FormData) {
  const text = (key: string) => {
    const value = String(formData.get(key) ?? '').trim();
    return value.length > 0 ? value : undefined;
  };

  const latitude = Number.parseFloat(String(formData.get('latitude') ?? ''));
  const longitude = Number.parseFloat(String(formData.get('longitude') ?? ''));
  const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude);

  const months = formData.getAll('months').map(String).filter(Boolean);
  const closedOn = formData.getAll('closedOn').map(String).filter(Boolean);
  const tags = String(formData.get('tags') ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    name: text('name'),
    city: text('city'),
    category: text('category'),
    shortDescription: text('shortDescription'),
    description: text('description'),
    historicalSignificance: text('historicalSignificance'),
    location: text('location'),
    ...(hasCoords ? { coordinates: { latitude, longitude } } : {}),
    ...(months.length > 0 || text('bestTimeNote')
      ? {
          bestTimeToVisit: {
            months,
            ...(text('bestTimeNote') ? { note: text('bestTimeNote') } : {}),
          },
        }
      : {}),
    entryFee: {
      indian: text('entryFeeIndian') ?? null,
      foreign: text('entryFeeForeign') ?? null,
      note: text('entryFeeNote') ?? null,
    },
    timings: {
      open: text('timingsOpen') ?? null,
      close: text('timingsClose') ?? null,
      closedOn,
      note: text('timingsNote') ?? null,
    },
    ...(tags.length > 0 ? { tags } : {}),
    featured: formData.get('featured') === 'on',
    lesserKnown: formData.get('lesserKnown') === 'on',
    published: formData.get('published') === 'on',
  };
}

export async function createDestination(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let slug: string | undefined;
  let statePath: string | undefined;

  try {
    const payload = readDestinationForm(formData);
    const { data } = await adminFetch<{
      slug: string;
      state: { slug: string };
      city: { slug: string };
    }>('/admin/destinations', { method: 'POST', body: payload });
    slug = data.slug;
    statePath = `${data.state.slug}/${data.city.slug}`;
  } catch (error) {
    return toActionState(error, 'Could not create destination');
  }

  revalidateContent();
  redirect(`/admin/destinations?created=${statePath}/${slug}`);
}

export async function updateDestination(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    const payload = readDestinationForm(formData);
    await adminFetch(`/admin/destinations/${id}`, { method: 'PUT', body: payload });
  } catch (error) {
    return toActionState(error, 'Could not update destination');
  }

  revalidateContent();
  revalidatePath(`/admin/destinations/${id}`);
  return { ok: true, message: 'Destination saved' };
}

/* -------------------------------------------------------------- Taxonomy */

export async function createState(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await adminFetch('/admin/states', {
      method: 'POST',
      body: {
        name: String(formData.get('name') ?? '').trim(),
        type: String(formData.get('type') ?? 'state'),
        region: String(formData.get('region') ?? ''),
        capital: String(formData.get('capital') ?? '').trim() || undefined,
        shortDescription: String(formData.get('shortDescription') ?? '').trim() || undefined,
      },
    });
    revalidatePath('/admin/states');
    return { ok: true, message: 'State created' };
  } catch (error) {
    return toActionState(error, 'Could not create state');
  }
}

export async function deleteState(id: string): Promise<ActionState> {
  try {
    await adminFetch(`/admin/states/${id}`, { method: 'DELETE' });
    revalidatePath('/admin/states');
    return { ok: true, message: 'State deleted' };
  } catch (error) {
    // A 409 here is the referential-integrity guard refusing to orphan
    // cities and destinations. Its message names the counts, so surfacing it
    // verbatim is more useful than a generic failure.
    return toActionState(error, 'Could not delete state');
  }
}

export async function createCity(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await adminFetch('/admin/cities', {
      method: 'POST',
      body: {
        name: String(formData.get('name') ?? '').trim(),
        state: String(formData.get('state') ?? ''),
        shortDescription: String(formData.get('shortDescription') ?? '').trim() || undefined,
      },
    });
    revalidatePath('/admin/cities');
    return { ok: true, message: 'City created' };
  } catch (error) {
    return toActionState(error, 'Could not create city');
  }
}

export async function deleteCity(id: string): Promise<ActionState> {
  try {
    await adminFetch(`/admin/cities/${id}`, { method: 'DELETE' });
    revalidatePath('/admin/cities');
    return { ok: true, message: 'City deleted' };
  } catch (error) {
    return toActionState(error, 'Could not delete city');
  }
}

export async function createCategory(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await adminFetch('/admin/categories', {
      method: 'POST',
      body: {
        name: String(formData.get('name') ?? '').trim(),
        description: String(formData.get('description') ?? '').trim() || undefined,
        colorAccent: String(formData.get('colorAccent') ?? '').trim() || undefined,
        icon: String(formData.get('icon') ?? '').trim() || undefined,
      },
    });
    revalidatePath('/admin/categories');
    return { ok: true, message: 'Category created' };
  } catch (error) {
    return toActionState(error, 'Could not create category');
  }
}

/** Categories in use are disabled rather than deleted (PRD §18). */
export async function setCategoryActive(id: string, isActive: boolean): Promise<ActionState> {
  try {
    const result = await adminFetch(`/admin/categories/${id}/active`, {
      method: 'PATCH',
      body: { isActive },
    });
    revalidatePath('/admin/categories');
    return { ok: true, message: result.message };
  } catch (error) {
    return toActionState(error, 'Could not update category');
  }
}

export async function deleteCategory(id: string): Promise<ActionState> {
  try {
    await adminFetch(`/admin/categories/${id}`, { method: 'DELETE' });
    revalidatePath('/admin/categories');
    return { ok: true, message: 'Category deleted' };
  } catch (error) {
    return toActionState(error, 'Could not delete category');
  }
}

/* ---------------------------------------------------------------- Images */

export async function addImage(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  try {
    await adminFetch(`/admin/destinations/${id}/images`, {
      method: 'POST',
      body: {
        url: String(formData.get('url') ?? '').trim(),
        alt: String(formData.get('alt') ?? '').trim(),
        caption: String(formData.get('caption') ?? '').trim() || undefined,
        credit: String(formData.get('credit') ?? '').trim() || undefined,
        sourceUrl: String(formData.get('sourceUrl') ?? '').trim() || undefined,
        isPrimary: formData.get('isPrimary') === 'on',
      },
    });
    revalidatePath(`/admin/destinations/${id}`);
    return { ok: true, message: 'Image added' };
  } catch (error) {
    return toActionState(error, 'Could not add image');
  }
}

export async function removeImage(id: string, imageId: string): Promise<ActionState> {
  try {
    await adminFetch(`/admin/destinations/${id}/images/${imageId}`, { method: 'DELETE' });
    revalidatePath(`/admin/destinations/${id}`);
    return { ok: true, message: 'Image removed' };
  } catch (error) {
    return toActionState(error, 'Could not remove image');
  }
}
