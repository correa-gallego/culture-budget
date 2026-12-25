/**
 * Page state in the URL fragment.
 *
 * Why the URL and not local storage: a configuration that lives in the URL
 * can be pasted into a lab notebook, a protocol, or an email, and it comes
 * back identical. That is the cheapest reproducibility feature available to
 * a static page, and it costs about forty lines.
 *
 * The fragment is used rather than the query string so that nothing is sent
 * to the server. These pages have no server, but they may one day be hosted
 * somewhere with logs, and a medium recipe is the user's business.
 */

export type PageState = Readonly<Record<string, string>>;

/** Read the fragment as key/value pairs. */
export function readState(): PageState {
  const fragment = window.location.hash.replace(/^#/, '');
  if (fragment === '') return {};
  const state: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(fragment)) {
    state[key] = value;
  }
  return state;
}

/**
 * Write the fragment, without adding a history entry.
 *
 * `replaceState` rather than assigning to `location.hash`: typing in a form
 * should not fill the back button with one entry per keystroke.
 */
export function writeState(state: PageState): void {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state)) {
    if (value !== '') params.set(key, value);
  }
  const fragment = params.toString();
  window.history.replaceState(
    null,
    '',
    fragment === ''
      ? window.location.pathname
      : `${window.location.pathname}#${fragment}`,
  );
}

/** What each tool of a page has said about itself so far. */
const shared: Record<string, string> = {};

/**
 * Write one tool's part of the state and keep the others'.
 *
 * `writeState` replaces the whole fragment, so on a page with several tools
 * each would erase the rest.
 */
export function shareState(slice: PageState): void {
  Object.assign(shared, slice);
  writeState(shared);
}

/**
 * The lines of a list as one value, `glucose_111*ammonium-chloride_18.7`.
 * The two separators are the characters a URL leaves alone that appear in no
 * compound id and in no number.
 */
export function joinRows(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.join('_')).join('*') || 'none';
}

/** The lines back, or the fallback when there are none or one is malformed. */
export function rowsFrom(
  state: PageState,
  key: string,
  width: number,
  valid: (row: readonly string[]) => boolean,
  fallback: readonly (readonly string[])[],
): readonly (readonly string[])[] {
  const raw = state[key];
  if (raw === undefined) return fallback;
  if (raw === 'none') return [];
  const rows = raw.split('*').map((row) => row.split('_'));
  return rows.every((row) => row.length === width && valid(row)) ? rows : fallback;
}

/**
 * Reload when another configuration is pasted over this one. Only the
 * fragment changes, so the browser would otherwise keep the old page and the
 * next keystroke would overwrite what was pasted.
 */
export function followAddress(): void {
  window.addEventListener('hashchange', () => window.location.reload());
}

/** A number from the state, or the fallback when absent or unparseable. */
export function numberFrom(
  state: PageState,
  key: string,
  fallback: number,
): number {
  const raw = state[key];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

/** A value from the state constrained to a known set. */
export function oneOf<T extends string>(
  state: PageState,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = state[key];
  return allowed.includes(raw as T) ? (raw as T) : fallback;
}

/** A comma-separated list from the state. */
export function listFrom(
  state: PageState,
  key: string,
  fallback: readonly string[],
): readonly string[] {
  const raw = state[key];
  if (raw === undefined || raw === '') return fallback;
  return raw.split(',').filter((item) => item !== '');
}
