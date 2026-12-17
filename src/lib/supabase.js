import { createClient } from '@supabase/supabase-js'
import { isoTimestamp } from './invoice'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/**
 * `null` when the app runs without credentials — every call site treats that
 * as guest mode rather than erroring, so the app is fully usable unconfigured.
 */
export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null

export const supabaseEnabled = Boolean(supabase)

/**
 * Google is the only provider: one button, no password to lose, and the
 * account is one the user already has. The redirect lands on `/app` so a
 * sign-in from the landing page ends up inside the editor.
 */
export function signInWithGoogle() {
  if (!supabase) return Promise.resolve()
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/app`,
      // Let people pick which Google account, rather than silently reusing the
      // one the browser happens to be signed into.
      queryParams: { prompt: 'select_account' },
    },
  })
}

export function signOut() {
  if (!supabase) return Promise.resolve()
  return supabase.auth.signOut()
}

/**
 * A fetch that never reached the server, in each browser's wording: Chrome
 * says "Failed to fetch", Firefox "NetworkError when attempting to fetch
 * resource", Safari "Load failed", Node "fetch failed".
 *
 * Matched on the message rather than on `instanceof TypeError`, which a fetch
 * failure is but so is an ordinary bug in our own code inside the same try —
 * and reporting a real bug as a network problem buries it.
 */
function isNetworkError(err) {
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(
    errorMessage(err),
  )
}

/**
 * The readable part of whatever was thrown.
 *
 * Not `String(err)`: a PostgrestError can arrive with an empty `message` and
 * the substance in `details` or `hint`, and stringifying it then yields
 * "[object Object]" — which is both useless and truthy, so it would shadow the
 * fields actually worth reading.
 */
function errorMessage(err) {
  if (typeof err === 'string') return err
  for (const key of ['message', 'details', 'hint']) {
    if (typeof err?.[key] === 'string' && err[key]) return err[key]
  }
  return err != null && typeof err !== 'object' ? String(err) : ''
}

/**
 * Turn whatever threw into something worth showing a person.
 *
 * The common failure is not a bug in the app: a free Supabase project is
 * paused after about a week of too little database activity, and it does not
 * wake up when a request arrives — somebody has to resume it from the
 * dashboard. A raw "TypeError: Failed to fetch" in a tooltip tells the user
 * neither what happened nor that their invoices are fine.
 *
 * 54X are Supabase's own platform codes for the state of a project; 540 is
 * specifically "project paused". A paused project can also fail before any
 * status comes back at all, so the unreachable case names the pause too.
 */
export function describeSyncError(err) {
  const message = errorMessage(err)
  const status =
    Number(err?.status ?? err?.statusCode ?? err?.originalError?.status) || 0

  if (status === 540 || /\bpaused\b/i.test(message)) {
    return {
      code: 'paused',
      label: 'Project paused',
      detail:
        'Your Supabase project was paused for inactivity. Every invoice is safe on this device — resume the project in the Supabase dashboard and syncing picks up where it left off.',
    }
  }

  if (status === 503 || status === 544 || isNetworkError(err)) {
    return {
      code: 'unreachable',
      label: 'Database unreachable',
      detail:
        'Your invoices are saved on this device and will sync when the connection is back. If the project has been idle for a week or more, check whether Supabase has paused it.',
    }
  }

  return {
    code: 'failed',
    label: 'Sync failed',
    // Never an empty detail: that renders as a blank paragraph saying nothing.
    detail:
      message ||
      'Something went wrong saving to your account. Your invoices are safe on this device.',
  }
}

/** Row shape for the `invoices` table. `data` holds the whole invoice JSON. */
export function toRow(invoice, userId) {
  return {
    id: invoice.id,
    user_id: userId,
    number: invoice.number,
    data: invoice,
    created_at: isoTimestamp(invoice.createdAt),
    updated_at: isoTimestamp(invoice.updatedAt),
  }
}

export function fromRow(row) {
  return {
    ...row.data,
    id: row.id,
    number: row.number ?? row.data?.number,
    createdAt: row.created_at ?? row.data?.createdAt,
    updatedAt: row.updated_at ?? row.data?.updatedAt,
  }
}
