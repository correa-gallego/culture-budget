/**
 * Reading what came back from the plate reader, and joining it to the
 * design that produced the plate.
 *
 * This project has said from the start that it will not fit growth
 * curves: gcplyr, QurvE and AMiGA do that, they do it well, and they
 * are published. Nothing here changes that. What none of them can do is
 * the join, because the design never reached them: a reader file is a
 * grid of well names, and which well held which treatment lives in
 * somebody's notebook.
 *
 * So this module does three things and stops.
 *
 * It parses the file into one row per well per reading, which is the
 * shape an analysis package wants and the shape a reader never emits.
 *
 * It joins that to the layout and says where the two disagree. A well
 * in the file that is not in the map, or a mapped well missing from the
 * file, means the plate that was read is not the plate that was
 * designed, and no amount of analysis downstream will notice.
 *
 * And it measures the two things the design could only be told. The
 * coefficient of variation between replicates is the number the
 * replicate planner has to ask for and cannot know; here it is
 * measured from the reader's own output. The drift of the wells that
 * hold no cells is the evaporation the edge policy was guessing about.
 *
 * Fitting anything to the curve is somebody else's job, and the result
 * says so.
 */

import type { PlateLayout } from './design.ts';

export interface Reading {
  /** Well label as the file gave it, normalized to A1 rather than A01. */
  readonly well: string;
  /** Time as the file gave it, in whatever unit its header said. */
  readonly time: number;
  readonly value: number;
}

export interface ParsedPlate {
  readonly readings: readonly Reading[];
  readonly wells: readonly string[];
  readonly times: readonly number[];
  /** What the parser decided the file was, so a wrong guess is visible. */
  readonly shape: 'wide' | 'long';
  readonly delimiter: 'comma' | 'tab' | 'semicolon';
  /** Header of the time column, which carries its unit if it has one. */
  readonly timeLabel: string;
  readonly warnings: readonly string[];
}

export class PlateReadError extends Error {}

/** A1 and A01 are the same well; so are a1 and A 1. */
export function normalizeWell(label: string): string | null {
  const match = /^\s*([A-Za-z]{1,2})\s*0*(\d{1,2})\s*$/.exec(label);
  if (match === null) return null;
  const row = match[1].toUpperCase();
  const column = Number(match[2]);
  if (column < 1 || column > 48) return null;
  return `${row}${column}`;
}

/**
 * Find the delimiter and the header row together.
 *
 * Neither can be assumed. A plate reader writes a block of instrument
 * settings above the data, so the header is often not the first line,
 * and the settings block has its own commas, so sniffing the delimiter
 * on line one gets that wrong too. Both are therefore chosen by the
 * same test: the combination that produces the most well-shaped column
 * names, or failing that a column literally called "well".
 *
 * Scanning only the first forty lines is deliberate. Past that it is
 * not a preamble, it is a different file.
 */
const DELIMITERS: readonly (readonly [ParsedPlate['delimiter'], string])[] = [
  ['tab', '\t'],
  ['semicolon', ';'],
  ['comma', ','],
];

function findHeader(text: string): {
  rows: string[][];
  delimiter: ParsedPlate['delimiter'];
  skipped: number;
} {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '');
  if (lines.length < 2) {
    throw new PlateReadError(
      'A plate reader file needs a header and at least one row of readings.',
    );
  }

  let best: { score: number; line: number; delimiter: ParsedPlate['delimiter']; character: string } | null =
    null;
  for (const [name, character] of DELIMITERS) {
    for (let line = 0; line < Math.min(lines.length - 1, 40); line += 1) {
      const cells = lines[line].split(character).map((cell) => cell.trim());
      if (cells.length < 2) continue;
      // A header is names and a data row is numbers. Without this, the
      // first data row of a long file wins: "A1,0,0.051" has a
      // well-shaped cell in it and the real header, "Well,Time,OD600",
      // has none.
      const numeric = cells.filter((cell) => toNumber(cell) !== null).length;
      if (numeric * 2 > cells.length) continue;
      const wells = cells.filter((cell) => normalizeWell(cell) !== null).length;
      const named = cells.some((cell) => /^(well|wells|position)$/i.test(cell));
      // A header is good in proportion to how much of it is wells. The
      // named-column form scores just enough to beat nothing.
      const score = wells > 0 ? wells * 10 + cells.length : named ? 5 : 0;
      if (score > 0 && (best === null || score > best.score)) {
        best = { score, line, delimiter: name, character };
      }
    }
  }

  if (best === null) {
    const first = lines[0].split(',').slice(0, 8).join(', ');
    throw new PlateReadError(
      `This does not look like a plate reader file. A wide file has a ` +
        `column per well, with headers like A1 and B7; a long one has a ` +
        `column called "well". The first line was: ${first}`,
    );
  }

  return {
    rows: lines
      .slice(best.line)
      .map((line) => line.split(best!.character).map((cell) => cell.trim())),
    delimiter: best.delimiter,
    skipped: best.line,
  };
}

/** A number, accepting the comma decimal mark a European reader writes. */
function toNumber(cell: string): number | null {
  if (cell === '' || /^(na|nan|null|-|overflow|ovrflw)$/i.test(cell)) return null;
  const value = Number(cell.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * Minutes, hours or seconds as the header names them, and otherwise the
 * number as given.
 *
 * Times are not converted. A reader that counts in minutes and an
 * analysis that expects hours is a real problem, and silently guessing
 * which one this is would be a worse answer than carrying the label
 * through and letting the reader see it.
 */
export function parsePlateReader(text: string): ParsedPlate {
  const { rows, delimiter, skipped } = findHeader(text);
  const header = rows[0];
  const warnings: string[] = [];
  if (skipped > 0) {
    warnings.push(
      `${skipped} line${skipped === 1 ? '' : 's'} above the header ` +
        `${skipped === 1 ? 'was' : 'were'} skipped. A plate reader writes ` +
        `its instrument settings there, and they are not readings.`,
    );
  }

  const wellColumns = header
    .map((cell, index) => ({ index, well: normalizeWell(cell) }))
    .filter((entry): entry is { index: number; well: string } => entry.well !== null);

  const lower = header.map((cell) => cell.toLowerCase());
  const wellIndex = lower.findIndex((cell) => /^(well|wells|position)$/.test(cell));

  // Wide when the header names wells, long when it names a well column.
  // One well is still a plate: a threshold on how many would refuse a
  // perfectly good file from a two-well experiment.
  if (wellColumns.length > 0) {
    return parseWide(rows, header, wellColumns, delimiter, warnings);
  }
  if (wellIndex >= 0) {
    return parseLong(rows, header, lower, wellIndex, delimiter, warnings);
  }

  throw new PlateReadError(
    `This does not look like a plate reader file. A wide file has a column ` +
      `per well, with headers like A1 and B7; a long one has a column ` +
      `called "well". The header found was: ${header.slice(0, 8).join(', ')}`,
  );
}

function parseWide(
  rows: string[][],
  header: string[],
  wellColumns: readonly { index: number; well: string }[],
  delimiter: ParsedPlate['delimiter'],
  warnings: string[],
): ParsedPlate {
  // The time column is the first one that is not a well.
  const used = new Set(wellColumns.map((entry) => entry.index));
  const timeIndex = header.findIndex((_, index) => !used.has(index));
  if (timeIndex < 0) {
    throw new PlateReadError('Every column is a well, so there is no time column.');
  }
  const readings: Reading[] = [];
  const times: number[] = [];
  let dropped = 0;
  for (const row of rows.slice(1)) {
    const time = toNumber(row[timeIndex] ?? '');
    if (time === null) {
      dropped += 1;
      continue;
    }
    times.push(time);
    for (const { index, well } of wellColumns) {
      const value = toNumber(row[index] ?? '');
      if (value === null) continue;
      readings.push({ well, time, value });
    }
  }
  if (dropped > 0) {
    warnings.push(
      `${dropped} row${dropped === 1 ? '' : 's'} had no readable time and ` +
        `${dropped === 1 ? 'was' : 'were'} skipped. A plate reader often ` +
        `writes a block of settings above the data; delete it, or paste ` +
        `from the header row down.`,
    );
  }
  return finish(readings, times, 'wide', delimiter, header[timeIndex] ?? 'time', warnings);
}

function parseLong(
  rows: string[][],
  header: string[],
  lower: string[],
  wellIndex: number,
  delimiter: ParsedPlate['delimiter'],
  warnings: string[],
): ParsedPlate {
  const timeIndex = lower.findIndex((cell) => /time|hour|minute|second|^t$/.test(cell));
  const valueIndex = lower.findIndex((cell, index) =>
    index !== wellIndex &&
    index !== timeIndex &&
    /value|od|absorb|measure|signal|reading|fluor/.test(cell),
  );
  if (valueIndex < 0) {
    throw new PlateReadError(
      `A long file needs a column of measurements. None of the headers ` +
        `looked like one: ${header.join(', ')}`,
    );
  }
  const readings: Reading[] = [];
  const times: number[] = [];
  let unreadable = 0;
  for (const row of rows.slice(1)) {
    const well = normalizeWell(row[wellIndex] ?? '');
    const value = toNumber(row[valueIndex] ?? '');
    if (well === null || value === null) {
      unreadable += 1;
      continue;
    }
    const time = timeIndex < 0 ? 0 : (toNumber(row[timeIndex] ?? '') ?? 0);
    times.push(time);
    readings.push({ well, time, value });
  }
  if (timeIndex < 0) {
    warnings.push(
      'No time column was found, so every reading is treated as a single ' +
        'time point. That is right for an endpoint assay and wrong for a ' +
        'growth curve.',
    );
  }
  if (unreadable > 0) {
    warnings.push(
      `${unreadable} row${unreadable === 1 ? '' : 's'} had no readable well ` +
        `or value and ${unreadable === 1 ? 'was' : 'were'} skipped.`,
    );
  }
  return finish(
    readings,
    times,
    'long',
    delimiter,
    timeIndex < 0 ? 'none' : header[timeIndex],
    warnings,
  );
}

function finish(
  readings: readonly Reading[],
  times: readonly number[],
  shape: ParsedPlate['shape'],
  delimiter: ParsedPlate['delimiter'],
  timeLabel: string,
  warnings: string[],
): ParsedPlate {
  if (readings.length === 0) {
    throw new PlateReadError('No readings could be read from the file.');
  }
  return Object.freeze({
    readings: Object.freeze([...readings]),
    wells: Object.freeze([...new Set(readings.map((r) => r.well))]),
    times: Object.freeze([...new Set(times)].sort((a, b) => a - b)),
    shape,
    delimiter,
    timeLabel,
    warnings: Object.freeze(warnings),
  });
}

// --- Joining the file to the design ---------------------------------------

export interface JoinedReading extends Reading {
  /** The treatment the design put there, or null for an empty well. */
  readonly treatment: string | null;
  readonly isEdge: boolean;
}

export interface PlateJoin {
  readonly rows: readonly JoinedReading[];
  /** Wells read but not in the design. */
  readonly unexpected: readonly string[];
  /** Wells the design assigned but the file does not contain. */
  readonly missing: readonly string[];
  readonly warnings: readonly string[];
}

/**
 * Attach the design to the readings.
 *
 * The mismatch lists are the point. A reader file and a plate map agree
 * on nothing but well names, so a disagreement between them is the only
 * evidence available that the plate read is the plate designed, and it
 * is evidence no analysis package can look for because the map never
 * reaches it.
 */
export function joinToLayout(
  parsed: ParsedPlate,
  layout: PlateLayout,
): PlateJoin {
  const byWell = new Map(layout.wells.map((well) => [well.label, well]));
  const read = new Set(parsed.wells);
  const rows: JoinedReading[] = [];
  const unexpected: string[] = [];

  for (const reading of parsed.readings) {
    const well = byWell.get(reading.well);
    if (well === undefined) {
      if (!unexpected.includes(reading.well)) unexpected.push(reading.well);
      continue;
    }
    rows.push({ ...reading, treatment: well.treatment, isEdge: well.isEdge });
  }

  const missing = layout.wells
    .filter((well) => well.treatment !== null && !read.has(well.label))
    .map((well) => well.label);

  const warnings: string[] = [];
  if (unexpected.length > 0) {
    warnings.push(
      `${unexpected.length} well${unexpected.length === 1 ? '' : 's'} in the ` +
        `file ${unexpected.length === 1 ? 'is' : 'are'} not on this plate ` +
        `(${unexpected.slice(0, 8).join(', ')}` +
        `${unexpected.length > 8 ? ', ...' : ''}). Either the file is from a ` +
        `different plate format, or it is from a different experiment.`,
    );
  }
  if (missing.length > 0) {
    warnings.push(
      `${missing.length} well${missing.length === 1 ? '' : 's'} the design ` +
        `assigned ${missing.length === 1 ? 'is' : 'are'} absent from the ` +
        `file (${missing.slice(0, 8).join(', ')}` +
        `${missing.length > 8 ? ', ...' : ''}). Those treatments have no ` +
        `data, and any analysis will quietly proceed without them.`,
    );
  }
  if (unexpected.length === 0 && missing.length === 0) {
    warnings.push(
      'Every assigned well is in the file and every well in the file is on ' +
        'the plate, so the plate that was read is the plate that was ' +
        'designed.',
    );
  }
  return Object.freeze({
    rows: Object.freeze(rows),
    unexpected: Object.freeze(unexpected),
    missing: Object.freeze(missing),
    warnings: Object.freeze(warnings),
  });
}

// --- What the plate measures about itself ---------------------------------

export interface TreatmentVariation {
  readonly treatment: string;
  readonly replicates: number;
  readonly mean: number;
  /** Sample standard deviation, with n - 1. */
  readonly standardDeviation: number;
  /** Coefficient of variation as a fraction of the mean. */
  readonly coefficientOfVariation: number;
}

export interface MeasuredVariation {
  readonly atTime: number;
  readonly perTreatment: readonly TreatmentVariation[];
  /**
   * Pooled coefficient of variation across treatments, which is the
   * figure the replicate planner asks for.
   */
  readonly pooled: number | null;
  readonly warnings: readonly string[];
}

/**
 * The coefficient of variation between replicates, measured.
 *
 * This is the one number the replicate planner cannot work out and has
 * to be told, and the page that asks for it says so in every result.
 * It is measurable from exactly this file. Taking it from the last
 * reading rather than from the whole curve is deliberate: a growth
 * curve's variance is not constant in time, and the spread at the end
 * is the spread of the quantity most people compare.
 *
 * Pooling is done on the within-treatment variances, weighted by their
 * degrees of freedom, after dividing each by its own treatment mean.
 * That is the right pooling for a coefficient of variation and is not
 * the same as averaging the per-treatment figures.
 */
export function measuredVariation(
  join: PlateJoin,
  options: { readonly atTime?: number } = {},
): MeasuredVariation {
  const times = [...new Set(join.rows.map((row) => row.time))].sort((a, b) => a - b);
  const atTime = options.atTime ?? times[times.length - 1] ?? 0;
  const here = join.rows.filter(
    (row) => row.time === atTime && row.treatment !== null,
  );

  const groups = new Map<string, number[]>();
  for (const row of here) {
    const list = groups.get(row.treatment as string) ?? [];
    list.push(row.value);
    groups.set(row.treatment as string, list);
  }

  const warnings: string[] = [];
  const perTreatment: TreatmentVariation[] = [];
  let weightedSquares = 0;
  let degrees = 0;

  for (const [treatment, values] of groups) {
    const n = values.length;
    const mean = values.reduce((a, b) => a + b, 0) / n;
    if (n < 2) {
      perTreatment.push({
        treatment,
        replicates: n,
        mean,
        standardDeviation: Number.NaN,
        coefficientOfVariation: Number.NaN,
      });
      continue;
    }
    const variance =
      values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1);
    const sd = Math.sqrt(variance);
    perTreatment.push({
      treatment,
      replicates: n,
      mean,
      standardDeviation: sd,
      coefficientOfVariation: mean === 0 ? Number.NaN : sd / Math.abs(mean),
    });
    if (mean !== 0) {
      weightedSquares += (n - 1) * (variance / mean ** 2);
      degrees += n - 1;
    }
  }

  const singles = perTreatment.filter((t) => t.replicates < 2).length;
  if (singles > 0) {
    warnings.push(
      `${singles} treatment${singles === 1 ? ' has' : 's have'} a single ` +
        `well at this time and ` +
        `${singles === 1 ? 'contributes' : 'contribute'} nothing to the ` +
        `spread. A spread needs replicates.`,
    );
  }
  if (degrees > 0 && degrees < 5) {
    warnings.push(
      `The pooled spread rests on ${degrees} degree` +
        `${degrees === 1 ? '' : 's'} of freedom, which is very few. A ` +
        `coefficient of variation from so little data is itself uncertain ` +
        `by tens of percent, and the replicate count it implies moves as ` +
        `its square.`,
    );
  }

  return Object.freeze({
    atTime,
    perTreatment: Object.freeze(
      [...perTreatment].sort((a, b) => b.coefficientOfVariation - a.coefficientOfVariation),
    ),
    pooled: degrees === 0 ? null : Math.sqrt(weightedSquares / degrees),
    warnings: Object.freeze(warnings),
  });
}

export interface BlankDrift {
  readonly wells: number;
  readonly first: number;
  readonly last: number;
  /** Change over the run, as a fraction of the first reading. */
  readonly relativeChange: number;
  readonly warnings: readonly string[];
}

/**
 * Whether the wells that hold no cells change over the run.
 *
 * They should not. A blank that rises is the plate drying, the reader
 * drifting, or something growing where nothing was put, and all three
 * invalidate a subtraction that assumes the blank is a constant. This
 * is also the only direct evidence available about the edge effect the
 * design page has to reason about in the abstract.
 */
export function blankDrift(join: PlateJoin): BlankDrift | null {
  const blanks = join.rows.filter((row) => row.treatment === null);
  if (blanks.length === 0) return null;
  const times = [...new Set(blanks.map((row) => row.time))].sort((a, b) => a - b);
  if (times.length < 2) return null;

  const meanAt = (time: number) => {
    const values = blanks.filter((row) => row.time === time).map((row) => row.value);
    return values.reduce((a, b) => a + b, 0) / values.length;
  };
  const first = meanAt(times[0]);
  const last = meanAt(times[times.length - 1]);
  const relativeChange = first === 0 ? Number.NaN : (last - first) / Math.abs(first);

  const warnings: string[] = [];
  if (Number.isFinite(relativeChange) && Math.abs(relativeChange) > 0.1) {
    warnings.push(
      `The wells with nothing in them moved by ` +
        `${(relativeChange * 100).toFixed(0)}% over the run. A blank is ` +
        `supposed to be a constant, and subtracting a drifting one puts ` +
        `the drift into every treatment. ` +
        `${relativeChange > 0 ? 'A rise is usually evaporation, or growth where none was intended.' : 'A fall is usually the reader or the lid.'}`,
    );
  } else if (Number.isFinite(relativeChange)) {
    warnings.push(
      `The wells with nothing in them moved by ` +
        `${(relativeChange * 100).toFixed(0)}% over the run, which is small ` +
        `enough to subtract as a constant.`,
    );
  }
  return Object.freeze({
    wells: new Set(blanks.map((row) => row.well)).size,
    first,
    last,
    relativeChange,
    warnings: Object.freeze(warnings),
  });
}

/**
 * The merged table, in the long shape an analysis package reads.
 *
 * One row per well per reading, with the design attached. This is what
 * gcplyr would have to be given a separate design file to produce, and
 * the separate design file is the thing nobody keeps.
 */
export function mergedRows(
  join: PlateJoin,
): readonly (readonly [string, string, number, number, string])[] {
  return join.rows.map((row) => [
    row.well,
    row.treatment ?? 'blank',
    row.time,
    row.value,
    row.isEdge ? 'edge' : 'inner',
  ]);
}
