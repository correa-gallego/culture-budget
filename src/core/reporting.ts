/**
 * What a published reporting standard asks for, and how much of it this
 * result can answer.
 *
 * Six calculators that each print a good answer are still six
 * disconnected answers. This is the thread between them, and it is not
 * another calculation: it is the observation that somebody has already
 * written down what a growth experiment has to report, that the list is
 * short, and that three of its entries are quantities nobody computes
 * for you.
 *
 * The standard is MIEO, the Minimum Information Standard for Engineered
 * Organism Experiments, from Hecht, Filliben, Munro and Salit,
 * Communications Biology 1:231 (2018). It is a checklist in nine
 * categories, each marked
 * required or optional, and it was built empirically: the authors ran
 * factorial experiments over twenty-two factors to find which ones
 * actually move growth and productivity, and the checklist is what
 * survived.
 *
 * What this module does NOT do is claim the experiment is well reported.
 * It says which categories the result in hand can fill, and prints the
 * rest as still owed. The second list is the useful one.
 */

import type { Section } from './document.ts';

export type MieoCategory =
  | 'media-components'
  | 'media-properties'
  | 'container-geometry'
  | 'container-shaking'
  | 'time'
  | 'environment'
  | 'selective-agents'
  | 'inoculum'
  | 'inducers';

interface CategorySpec {
  readonly label: string;
  /** Required or optional for reporting, as the standard marks it. */
  readonly required: boolean;
  /** What the standard asks for, item by item, in its own terms. */
  readonly asks: readonly string[];
}

/**
 * The nine categories, in the order the standard tables them.
 *
 * `asks` is a condensation of the example checklist in the paper's
 * Table 2, not a quotation of it.
 */
export const MIEO: Readonly<Record<MieoCategory, CategorySpec>> = Object.freeze({
  'media-components': {
    label: 'Media components',
    required: true,
    asks: ['every component with its concentration', 'the supplier and lot of each', 'the water used'],
  },
  'media-properties': {
    label: 'Media properties',
    required: false,
    asks: ['pH', 'buffer capacity', 'osmolality'],
  },
  'container-geometry': {
    label: 'Container geometry',
    required: true,
    asks: ['vessel type', 'well shape and bottom', 'well volume', 'fill volume', 'cover'],
  },
  'container-shaking': {
    label: 'Container shaking',
    required: true,
    asks: ['shaking speed', 'orbit diameter', 'mode'],
  },
  time: {
    label: 'Time',
    required: true,
    asks: ['growth time'],
  },
  environment: {
    label: 'Environment',
    required: true,
    asks: ['temperature', 'relative humidity'],
  },
  'selective-agents': {
    label: 'Selective agents',
    required: false,
    asks: ['antibiotic', 'its concentration'],
  },
  inoculum: {
    label: 'Inoculum',
    required: true,
    asks: ['concentration at inoculation', 'age at inoculation'],
  },
  inducers: {
    label: 'Inducers',
    required: false,
    asks: ['what', 'how much'],
  },
});

export const MIEO_ORDER: readonly MieoCategory[] = Object.freeze(
  Object.keys(MIEO) as MieoCategory[],
);

/** One factor a result can supply towards the checklist. */
export interface ReportedFactor {
  readonly category: MieoCategory;
  /** The factor's name, in the standard's vocabulary where it has one. */
  readonly factor: string;
  /** The value, already formatted, with its unit. */
  readonly level: string;
  /**
   * Which of the category's asks this answers, spelled as the category
   * spells it. Given, the checklist stops asking for that one. Left out,
   * the factor is reported but every ask of its category still stands,
   * which is the right default: supplying a number towards a category is
   * not the same as completing it.
   */
  readonly satisfies?: string;
}

/**
 * The checklist as a table: what this result supplies, and what the
 * standard still wants.
 *
 * Every category appears, including the ones nothing here can fill,
 * because a checklist that lists only its successes is not a checklist.
 * A category this result cannot speak to says so, and says whether the
 * standard requires it.
 */
export function reportingSection(
  reported: readonly ReportedFactor[],
): Section {
  const byCategory = new Map<MieoCategory, ReportedFactor[]>();
  for (const entry of reported) {
    const list = byCategory.get(entry.category) ?? [];
    list.push(entry);
    byCategory.set(entry.category, list);
  }

  const rows = MIEO_ORDER.map((category) => {
    const spec = MIEO[category];
    const supplied = byCategory.get(category) ?? [];
    const from =
      supplied.length === 0
        ? 'nothing here'
        : supplied.map((entry) => `${entry.factor}: ${entry.level}`).join('; ');
    // Subtract what was actually supplied rather than repeating the whole
    // ask back. A column that tells the reader to record the osmolality
    // directly under the osmolality is not a checklist, it is noise.
    const answered = new Set(
      supplied
        .map((entry) => entry.satisfies)
        .filter((ask): ask is string => ask !== undefined),
    );
    const remaining = spec.asks.filter((ask) => !answered.has(ask));
    const owed = remaining.length === 0 ? 'nothing further' : remaining.join(', ');
    return [
      { kind: 'text' as const, value: spec.label },
      { kind: 'text' as const, value: spec.required ? 'required' : 'optional' },
      { kind: 'text' as const, value: from },
      { kind: 'text' as const, value: owed },
    ];
  });

  return {
    kind: 'table',
    heading: 'Reporting checklist',
    note:
      'The nine categories of MIEO, the minimum information standard for ' +
      'engineered organism experiments (Hecht et al. 2018). What this ' +
      'result can fill is in the third column. The fourth is what the ' +
      'standard still wants from you, and no calculator can supply it.',
    columns: [
      { label: 'Category', align: 'left', wrap: true },
      { label: 'Reporting', align: 'left' },
      { label: 'From this result', align: 'left', wrap: true },
      { label: 'Still to record', align: 'left', wrap: true },
    ],
    rows,
  };
}

/** How many of the nine categories this result can speak to. */
export function reportingCoverage(reported: readonly ReportedFactor[]): {
  readonly covered: number;
  readonly total: number;
  readonly requiredCovered: number;
  readonly requiredTotal: number;
} {
  const categories = new Set(reported.map((entry) => entry.category));
  const required = MIEO_ORDER.filter((category) => MIEO[category].required);
  return Object.freeze({
    covered: categories.size,
    total: MIEO_ORDER.length,
    requiredCovered: required.filter((category) => categories.has(category))
      .length,
    requiredTotal: required.length,
  });
}

// --- The cumulative record -------------------------------------------------

/**
 * One result, kept.
 *
 * Deliberately small: what it was, when, which engine and which data
 * produced it, and what it contributes to the checklist. Not the result
 * itself. A record that tried to hold every document would be a second
 * copy of the exports with its own ways of going stale; this one holds
 * the only part that has to be gathered rather than read.
 */
export interface RecordEntry {
  /** The calculator's stable kind, as the document carries it. */
  readonly kind: string;
  readonly title: string;
  /** What the reader called this result, if they named it. */
  readonly label?: string;
  readonly generatedAt: string;
  readonly engineVersion: string;
  readonly dataHash: string;
  readonly reported: readonly ReportedFactor[];
}

export interface ExperimentRecord {
  readonly version: 1;
  /** What the experiment is called, if the reader named it. */
  readonly name?: string;
  readonly entries: readonly RecordEntry[];
}

export const EMPTY_RECORD: ExperimentRecord = Object.freeze({
  version: 1,
  entries: Object.freeze([]),
});

/**
 * Everything the record has gathered, as one list of factors.
 *
 * Later entries win where two results name the same factor in the same
 * category, because the later one is the one the reader kept. The
 * displaced value is not silently dropped: `recordConflicts` lists
 * exactly these, since two results disagreeing about the same quantity
 * is the thing a reader most needs to see.
 */
export function recordFactors(
  record: ExperimentRecord,
): readonly ReportedFactor[] {
  const byKey = new Map<string, ReportedFactor>();
  for (const entry of record.entries) {
    for (const factor of entry.reported) {
      byKey.set(`${factor.category}\u0000${factor.factor}`, factor);
    }
  }
  return Object.freeze([...byKey.values()]);
}

export interface RecordConflict {
  readonly category: MieoCategory;
  readonly factor: string;
  /** The differing values, in the order they were added. */
  readonly levels: readonly { readonly from: string; readonly level: string }[];
  /**
   * Whether the values can be compared at all.
   *
   * `disagreement` means they are in the same unit and the numbers
   * differ: two results that genuinely do not agree. `incomparable`
   * means they are in different units, so nothing here can say whether
   * they agree, and saying they disagree would be a claim this module
   * cannot support.
   */
  readonly kind: 'disagreement' | 'incomparable';
}

/** A reported level split into a number and its unit, where it has both. */
function splitLevel(level: string): { value: number; unit: string } | null {
  const match = /^(-?[\d.]+(?:e[+-]?\d+)?)\s*(.*)$/i.exec(level.trim());
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? { value, unit: match[2].trim() } : null;
}

/** Significant digits in a number as it was written. */
function significantDigits(written: string): number {
  const digits = written.replace(/^-/, '').replace(/e.*$/i, '').replace('.', '');
  return digits.replace(/^0+/, '').length || 1;
}

/**
 * Whether two written levels say the same thing.
 *
 * Compared at the precision of the less precise of the two, because
 * these are display strings: `111 mmol/L` and `111.04 mmol/L` are the
 * same measurement reported to different numbers of figures, and
 * calling that a disagreement sends somebody looking for an error that
 * is not there.
 */
function levelsAgree(a: string, b: string): boolean {
  if (a === b) return true;
  const left = splitLevel(a);
  const right = splitLevel(b);
  if (left === null || right === null || left.unit !== right.unit) return false;
  const figures = Math.min(
    significantDigits(/^(-?[\d.]+)/.exec(a.trim())![1]),
    significantDigits(/^(-?[\d.]+)/.exec(b.trim())![1]),
  );
  if (left.value === 0 || right.value === 0) return left.value === right.value;
  return left.value.toPrecision(figures) === right.value.toPrecision(figures);
}

/**
 * Where two results in the record give different values for the same
 * factor.
 *
 * This is the one thing a cumulative record can tell you that no single
 * result can. If the carbon page says the medium holds 10.22 g/L of
 * glycerol and the stocks page says 9.1, one of the two is not the
 * experiment you ran, and nothing else in the suite would notice.
 */
export function recordConflicts(
  record: ExperimentRecord,
): readonly RecordConflict[] {
  const seen = new Map<
    string,
    { category: MieoCategory; factor: string; levels: { from: string; level: string }[] }
  >();
  for (const entry of record.entries) {
    for (const factor of entry.reported) {
      const key = `${factor.category}\u0000${factor.factor}`;
      const found = seen.get(key) ?? {
        category: factor.category,
        factor: factor.factor,
        levels: [],
      };
      found.levels.push({ from: entry.label ?? entry.title, level: factor.level });
      seen.set(key, found);
    }
  }
  const out: RecordConflict[] = [];
  for (const candidate of seen.values()) {
    const levels = candidate.levels;
    if (levels.length < 2) continue;
    // Everything agreeing, once written precision is allowed for, is not
    // a conflict however differently it was typed.
    if (levels.every((l) => levelsAgree(l.level, levels[0].level))) continue;
    // Different units are not a disagreement. The carbon calculator
    // reports a component in g/L and the stock planner reports the same
    // component in mmol/L, and 10.00 g/L of glucose is 55.51 mmol/L
    // exactly. Converting between them needs a molar mass, which this
    // module has no business holding, so it reports that it cannot
    // compare them rather than claiming they differ.
    const units = new Set(
      levels.map((l) => splitLevel(l.level)?.unit ?? '\u0000unparsed'),
    );
    out.push(
      Object.freeze({
        ...candidate,
        levels: Object.freeze(levels),
        kind: units.size > 1 ? ('incomparable' as const) : ('disagreement' as const),
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * Whether the record was built from one state of the project.
 *
 * Two results computed from different data bundles are two experiments
 * as far as reproducibility is concerned, and a record that mixed them
 * without saying so would be worse than no record.
 */
export function recordIsConsistent(record: ExperimentRecord): {
  readonly consistent: boolean;
  readonly dataHashes: readonly string[];
  readonly engineVersions: readonly string[];
} {
  const dataHashes = [...new Set(record.entries.map((e) => e.dataHash))];
  const engineVersions = [...new Set(record.entries.map((e) => e.engineVersion))];
  return Object.freeze({
    consistent: dataHashes.length <= 1 && engineVersions.length <= 1,
    dataHashes: Object.freeze(dataHashes),
    engineVersions: Object.freeze(engineVersions),
  });
}
