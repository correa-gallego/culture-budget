/**
 * Where the cumulative record lives, and why it lives there.
 *
 * Every other piece of state in this project is in the URL fragment,
 * for a stated reason: a configuration in a URL can be pasted into a
 * notebook and comes back identical. A record that gathers several
 * results cannot go there. It would be kilobytes, it grows as you work,
 * and nobody pastes a URL after every calculation.
 *
 * So it is in this browser's local storage, which keeps the two
 * properties that mattered: nothing is sent anywhere, and there is no
 * account. It gives up the third, which is that the state travels with
 * the link, and the record page says so plainly and offers the record
 * as a file instead. A file is the honest substitute: it can go in the
 * notebook, in the supplementary material, or to a colleague.
 *
 * Storage can fail, and does: Safari in private browsing throws on
 * write, and a full quota throws on anything. Every call here returns
 * rather than throws, because a calculator must keep working when the
 * record cannot be kept.
 */

import {
  EMPTY_RECORD,
  type ExperimentRecord,
  type RecordEntry,
} from '../core/reporting.ts';

const KEY = 'culture-budget.record.v1';

/** Entries beyond this are refused, so one session cannot fill the quota. */
const LIMIT = 200;

export type StoreResult =
  | { readonly ok: true; readonly record: ExperimentRecord }
  | { readonly ok: false; readonly reason: string };

function storage(): Storage | null {
  try {
    const candidate = window.localStorage;
    // Presence is not availability: Safari in private browsing has the
    // object and throws on write.
    const probe = '__culture_budget_probe__';
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    return candidate;
  } catch {
    return null;
  }
}

/** The record as stored, or an empty one when there is nothing usable. */
export function loadRecord(): ExperimentRecord {
  const store = storage();
  if (store === null) return EMPTY_RECORD;
  const raw = store.getItem(KEY);
  if (raw === null) return EMPTY_RECORD;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      (parsed as ExperimentRecord).version !== 1 ||
      !Array.isArray((parsed as ExperimentRecord).entries)
    ) {
      return EMPTY_RECORD;
    }
    return parsed as ExperimentRecord;
  } catch {
    // A corrupt record is discarded rather than repaired. Guessing at
    // what a half-written record meant is how a reporting record stops
    // being evidence.
    return EMPTY_RECORD;
  }
}

function write(record: ExperimentRecord): StoreResult {
  const store = storage();
  if (store === null) {
    return {
      ok: false,
      reason:
        'This browser will not let the page store anything, which private ' +
        'browsing usually causes. The record cannot be kept here. Export ' +
        'each result instead.',
    };
  }
  try {
    store.setItem(KEY, JSON.stringify(record));
    return { ok: true, record };
  } catch {
    return {
      ok: false,
      reason:
        'The browser refused to store the record, usually because its ' +
        'storage is full. Export what is in the record, then clear it.',
    };
  }
}

export function addToRecord(entry: RecordEntry): StoreResult {
  const current = loadRecord();
  if (current.entries.length >= LIMIT) {
    return {
      ok: false,
      reason:
        `The record already holds ${LIMIT} results, which is more than an ` +
        `experiment has. Export it and clear it before adding more.`,
    };
  }
  return write({ ...current, entries: [...current.entries, entry] });
}

export function removeFromRecord(index: number): StoreResult {
  const current = loadRecord();
  return write({
    ...current,
    entries: current.entries.filter((_, i) => i !== index),
  });
}

export function renameRecord(name: string): StoreResult {
  const current = loadRecord();
  return write({ ...current, name: name === '' ? undefined : name });
}

export function clearRecord(): StoreResult {
  return write(EMPTY_RECORD);
}

/** Replace the record wholesale, for an imported file. */
export function replaceRecord(record: ExperimentRecord): StoreResult {
  return write(record);
}
