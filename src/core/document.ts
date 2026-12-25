/**
 * One document model, three serialisers, every calculator.
 *
 * The export layer began as three functions that knew about carbon
 * equalisation specifically: a CSV writer, a JSON record and a LaTeX
 * document, each reaching into a `Recipe`. That worked for one page and
 * would have meant writing it five more times, slightly differently, for
 * the rest — and the printable card and methods paragraph, which the
 * project names as deliverables, existed on one calculator out of six.
 *
 * So a calculator now produces a `ResultDocument`: a title, some sections,
 * and the ids of the sources it leaned on. Everything downstream is a pure
 * function of that. Adding a format means writing one serialiser, not six;
 * adding a calculator means building one document, not three exports.
 *
 * The model is deliberately small. It describes what a result *is* — a
 * table of quantities, a list of cautions, a paragraph, a set of figures —
 * and says nothing about how any of it looks. Presentation belongs to the
 * serialiser, which is why the same document can become a CSV for pandas,
 * a LaTeX card for a clipboard, and a JSON record for an archive.
 */

import type { SourceRecord } from './provenance.ts';

/** Schema version of the exported record. Bump the major when a reader
 *  written against an older document would misread a newer one. */
export const DOCUMENT_SCHEMA = '2.0.0';

export interface DocumentContext {
  /** DATA_HASH from the generated bundle: which data produced this. */
  readonly dataHash: string;
  /** Engine version, from package.json. */
  readonly engineVersion: string;
  /** ISO timestamp. Supplied by the caller so the functions stay pure. */
  readonly generatedAt: string;
  /** Every provenance record, so a document can pick the ones it used. */
  readonly sources?: readonly SourceRecord[];
}

// --- Cells ---------------------------------------------------------------

/**
 * A cell knows what kind of thing it holds, not how to print it.
 *
 * The distinction earns its keep in two places. A `chem` cell becomes
 * `\ce{...}` in LaTeX and a plain string in CSV, so formulae typeset
 * correctly without the page writing markup. And a `quantity` carries its
 * unit separately, so CSV can put the unit in the column header where a
 * machine reader expects it and LaTeX can set it with a thin space.
 */
export type Cell =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'chem'; readonly value: string }
  | { readonly kind: 'quantity'; readonly value: number | null; readonly unit?: string; readonly figures?: number }
  | { readonly kind: 'empty' };

export const text = (value: string): Cell => ({ kind: 'text', value });
export const chem = (value: string): Cell => ({ kind: 'chem', value });
export const empty = (): Cell => ({ kind: 'empty' });
export const quantity = (
  value: number | null,
  unit?: string,
  figures?: number,
): Cell => ({
  kind: 'quantity',
  value,
  ...(unit === undefined ? {} : { unit }),
  ...(figures === undefined ? {} : { figures }),
});

export interface Column {
  readonly label: string;
  /** Unit, shown under the heading on screen and in the CSV column name. */
  readonly unit?: string;
  /** Machine-readable column name for CSV; derived from the label if absent. */
  readonly key?: string;
  readonly align?: 'left' | 'right';
  /**
   * Let the cell wrap onto several lines. For a column of long names or
   * identifiers, which otherwise runs off the right margin of a printed
   * page without any warning.
   */
  readonly wrap?: boolean;
}

// --- Sections ------------------------------------------------------------

export type Severity = 'note' | 'caution' | 'error';

export interface Note {
  readonly severity: Severity;
  readonly text: string;
}

import type { ReportedFactor } from './reporting.ts';

export type Section =
  | {
      readonly kind: 'table';
      readonly heading: string;
      readonly columns: readonly Column[];
      readonly rows: readonly (readonly Cell[])[];
      readonly note?: string;
      /**
       * Index of a column whose changes divide the rows into groups, set
       * apart on paper by a little space. The rows of a plate, for one.
       */
      readonly groupBy?: number;
    }
  | {
      readonly kind: 'figures';
      readonly heading: string;
      /** Label and value pairs, for a handful of scalars. */
      readonly entries: readonly (readonly [string, string])[];
    }
  | {
      readonly kind: 'notes';
      readonly heading: string;
      readonly items: readonly Note[];
    }
  | {
      readonly kind: 'prose';
      readonly heading: string;
      readonly text: string;
    };

export interface ResultDocument {
  /** Stable identifier for the calculator, e.g. `equal-carbon-media`. */
  readonly kind: string;
  readonly title: string;
  readonly subtitle: string;
  readonly sections: readonly Section[];
  /** Source ids the result leaned on; resolved against the context. */
  readonly sources: readonly string[];
  /**
   * What this result contributes towards the reporting standard, as the
   * checklist section prints it.
   *
   * Carried as well as printed, because one result fills one or two of
   * the nine categories and an experiment is several results. The
   * cumulative record gathers these.
   */
  readonly reported?: readonly ReportedFactor[];
  readonly context: DocumentContext;
}

// --- Number formatting ---------------------------------------------------

/**
 * Significant figures rather than fixed decimals.
 *
 * A recipe spans five orders of magnitude: 0.002 mL and 22660 mg are both
 * plausible, and `toFixed(3)` serves neither.
 */
export function formatNumber(value: number | null, figures = 4): string {
  if (value === null || !Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  if (magnitude >= 5 || magnitude <= -4) {
    return value.toExponential(Math.max(0, figures - 1));
  }
  const decimals = Math.max(0, Math.min(6, figures - 1 - magnitude));
  return value.toFixed(decimals);
}

function cellText(cell: Cell): string {
  switch (cell.kind) {
    case 'text':
    case 'chem':
      return cell.value;
    case 'quantity':
      return formatNumber(cell.value, cell.figures);
    case 'empty':
      return '';
  }
}

// --- CSV -----------------------------------------------------------------

/** RFC 4180 quoting: wrap in quotes and double any quote inside. */
function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * A machine-readable column name.
 *
 * snake_case with the unit appended, because the consumer is as likely to
 * be R or pandas as a human, and `g_per_L` survives `read.csv` where `g/L`
 * becomes `g.L` or worse.
 */
export function columnKey(column: Column): string {
  if (column.key !== undefined) return column.key;
  const base = column.label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  if (column.unit === undefined || column.unit === '') return base;
  const unit = column.unit
    .replace(/\u00b5/g, 'u')
    .replace(/\u207b/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return unit === '' ? base : `${base}_${unit}`;
}

/**
 * Every table in the document, one after another.
 *
 * A document with more than one table gets a blank line and a `# heading`
 * comment between them, which both R and pandas skip by default and a
 * human reads as a separator.
 */
export function documentCsv(document: ResultDocument): string {
  const blocks: string[] = [];
  for (const section of document.sections) {
    if (section.kind !== 'table') continue;
    const header = section.columns.map((c) => csvCell(columnKey(c))).join(',');
    const rows = section.rows.map((row) =>
      row.map((cell) => csvCell(cellText(cell))).join(','),
    );
    blocks.push([`# ${section.heading}`, header, ...rows].join('\n'));
  }
  if (blocks.length === 0) return '';
  return blocks.join('\n\n') + '\n';
}

// --- JSON ----------------------------------------------------------------

export interface ExportedRecord {
  readonly schema: string;
  readonly kind: string;
  readonly title: string;
  readonly generator: {
    readonly name: string;
    readonly version: string;
    readonly dataHash: string;
    readonly generatedAt: string;
  };
  readonly sections: readonly unknown[];
  readonly provenance: readonly {
    readonly id: string;
    readonly status: string;
    readonly citation: string;
    readonly doi?: string;
    readonly url?: string;
  }[];
}

/** Provenance records the document actually used, in a stable order. */
export function usedSources(document: ResultDocument): readonly SourceRecord[] {
  const all = document.context.sources ?? [];
  return document.sources
    .map((id) => all.find((s) => s.id === id))
    .filter((s): s is SourceRecord => s !== undefined);
}

/**
 * The reproducible record.
 *
 * Everything needed to regenerate the result is here: the inputs as the
 * calculator reported them, the engine and data versions, and the
 * provenance of every non-derived number, each with its honest status. A
 * reader who disagrees with a figure can find out where it came from
 * without running anything.
 */
export function documentJson(document: ResultDocument): ExportedRecord {
  return {
    schema: DOCUMENT_SCHEMA,
    kind: document.kind,
    title: document.title,
    generator: {
      name: 'culture-budget',
      version: document.context.engineVersion,
      dataHash: document.context.dataHash,
      generatedAt: document.context.generatedAt,
    },
    sections: document.sections.map((section) => {
      if (section.kind !== 'table') return section;
      return {
        kind: 'table',
        heading: section.heading,
        ...(section.note === undefined ? {} : { note: section.note }),
        columns: section.columns.map((column) => ({
          key: columnKey(column),
          label: column.label,
          ...(column.unit === undefined ? {} : { unit: column.unit }),
        })),
        rows: section.rows.map((row) =>
          row.map((cell) =>
            cell.kind === 'quantity'
              ? cell.value
              : cell.kind === 'empty'
                ? null
                : cell.value,
          ),
        ),
      };
    }),
    provenance: usedSources(document).map((source) => ({
      id: source.id,
      status: source.status,
      citation: source.citation,
      ...(source.doi === undefined ? {} : { doi: source.doi }),
      ...(source.url === undefined ? {} : { url: source.url }),
    })),
  };
}
