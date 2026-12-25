/**
 * A result document as LaTeX.
 *
 * Why generate source rather than compile in the browser: a TeX engine
 * compiled to WebAssembly is tens of megabytes. Shipping one would make
 * this the heaviest thing in a project whose whole architecture is that it
 * has no dependencies and no build tooling, in exchange for a PDF the
 * reader's own `pdflatex` makes better. So the page emits a complete,
 * standalone `.tex` file and the reader compiles it:
 *
 *     pdflatex culture-budget-equal-carbon-media.tex
 *
 * The preamble is Palatino by way of `newpxtext` and `newpxmath`, the face
 * the site sets its mathematics in. Formulae go through `mhchem`, which sets subscripts and the
 * hydrate dot correctly without any hand-written markup, and quantities
 * through `siunitx`, which handles the thin space before a unit and keeps
 * a number from breaking across a line.
 *
 * This serialiser knows nothing about any particular calculator. It takes
 * the model from document.ts, which is why every page gets a printable
 * card for free rather than one page having a bespoke one.
 */

import {
  columnKey,
  formatNumber,
  usedSources,
  type Cell,
  type ResultDocument,
  type Section,
} from './document.ts';

/**
 * Characters TeX reads as markup, and what to write instead.
 *
 * Applied in ONE pass over a lookup rather than as a sequence of
 * replacements. A sequence is order-dependent and gets it wrong: replacing
 * the backslash first inserts `\textbackslash{}`, and a later rule that
 * escapes braces then mangles the braces just inserted, yielding
 * `\textbackslash\{\}`, which prints a stray pair of braces. A single
 * pass cannot do that, because each character of the input is visited once
 * and the replacements are never themselves rescanned.
 */
const LATEX_ESCAPES: Readonly<Record<string, string>> = Object.freeze({
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
});

/**
 * Unicode the pages use freely and pdflatex will not set as typed.
 *
 * The site is UTF-8 throughout and writes µL, γ, °C and en-dashes in its
 * prose. Passed to pdflatex unchanged these either vanish or stop the
 * compile, so the characters that actually occur are mapped to commands.
 */
const UNICODE: ReadonlyArray<readonly [RegExp, string]> = [
  [/\u00b5/g, '\\textmu{}'],
  [/\u03bc/g, '\\textmu{}'],
  [/\u00d7/g, '$\\times$'],
  [/\u2212/g, '$-$'],
  [/\u2264/g, '$\\leq$'],
  [/\u2265/g, '$\\geq$'],
  [/\u03b3/g, '$\\gamma$'],
  [/\u03b2/g, '$\\beta$'],
  [/\u00b0/g, '\\textdegree{}'],
  [/\u2013/g, '--'],
  [/\u2014/g, '---'],
  [/\u2026/g, '\\dots{}'],
  [/\u207b/g, ''],
  [/\u00b7/g, '\\textperiodcentered{}'],
  [/\u2080/g, '$_0$'],
  [/\u2081/g, '$_1$'],
  [/\u2082/g, '$_2$'],
];

/** Make a string safe to drop into a LaTeX document. */
export function escapeLatex(text: string): string {
  let out = text.replace(
    /[\\&%$#_{}~^]/g,
    (character) => LATEX_ESCAPES[character],
  );
  for (const [pattern, replacement] of UNICODE) {
    out = out.replace(pattern, replacement);
  }
  // Straight quotes look wrong in Palatino; TeX wants the directional
  // pair. Done after escaping, since neither quote is a TeX special.
  return out
    .replace(/\b(CO2|H2O|NH3)\b/g, '\\ce{$1}')
    // 1.00e+8 as a number. The sign is required, so that a data hash with
    // an e among its digits is left alone.
    .replace(/(?<![\w.])(\d(?:\.\d+)?)e([+-]\d+)(?!\w)/g, '\\num{$1e$2}')
    .replace(/"([^"]*)"/g, '``$1\u2019\u2019')
    .replace(/'/g, '\u2019');
}

/**
 * A formula in `mhchem` notation.
 *
 * This project writes hydrates with `*`, as in `C2H3NaO2*3H2O`; mhchem
 * wants a period, which it sets as a centred dot. Nothing else needs
 * changing: mhchem reads the digits as subscripts on its own.
 */
export function chemFormula(formula: string): string {
  return `\\ce{${formula.replace(/\*/g, '.')}}`;
}

/** A unit string as siunitx wants it, or `null` to set it as text. */
function siunitxUnit(unit: string): string | null {
  const table: Readonly<Record<string, string>> = {
    'g/L': '\\gram\\per\\litre',
    'mL/L': '\\milli\\litre\\per\\litre',
    'mmol/L': '\\milli\\mole\\per\\litre',
    'mOsm/L': '\\milli\\osmole\\per\\litre',
    'mol/L': '\\mole\\per\\litre',
    'mg/L': '\\milli\\gram\\per\\litre',
    'mg/L/h': '\\milli\\gram\\per\\litre\\per\\hour',
    'C-mmol/L': '\\cmmol\\per\\litre',
    g: '\\gram',
    mL: '\\milli\\litre',
    L: '\\litre',
    h: '\\hour',
    '1/h': '\\per\\hour',
    '%': '\\percent',
    '\u00b0C': '\\degreeCelsius',
  };
  return table[unit] ?? null;
}

/**
 * One cell. Under a header that already gives its unit a quantity is set
 * as a bare number: repeating the unit in every row is what once pushed the
 * last three columns of the recipe off the paper.
 */
function cellLatex(cell: Cell, headed?: string): string {
  switch (cell.kind) {
    case 'empty':
      return '--';
    case 'text':
      return escapeLatex(cell.value);
    case 'chem':
      return chemFormula(cell.value);
    case 'quantity': {
      if (cell.value === null || !Number.isFinite(cell.value)) return '--';
      const number = formatNumber(cell.value, cell.figures);
      if (cell.unit === undefined || cell.unit === headed) return `\\num{${number}}`;
      const unit = siunitxUnit(cell.unit);
      return unit === null
        ? `${number}\\,${escapeLatex(cell.unit)}`
        : `\\qty{${number}}{${unit}}`;
    }
  }
}

const SEVERITY_LABEL: Readonly<Record<string, string>> = {
  note: 'Note',
  caution: 'Caution',
  error: 'Check',
};

type TableSection = Extract<Section, { readonly kind: 'table' }>;

/** More rows than this may not fit what is left of a page, so they can break. */
const LONG = 30;

/** The words of a cell or a header as they will print, to measure a column. */
function printedLength(cell: Cell): number {
  if (cell.kind === 'empty') return 1;
  if (cell.kind !== 'quantity') return cell.value.length;
  return cell.value === null ? 1 : formatNumber(cell.value, cell.figures).length;
}

/**
 * Column widths for a table that breaks across pages.
 *
 * `longtable` measures its columns page by page and needs a second run to
 * make them agree, and one run is all this document asks of the reader.
 * With every width given there is nothing to measure. A character of
 * Palatino averages a little over half an em; the column that may wrap
 * takes what it needs up to what the others leave.
 */
function fixedColumns(section: TableSection): string {
  const ems = section.columns.map((column, index) => {
    const longest = Math.max(
      column.label.length,
      column.unit?.length ?? 0,
      ...section.rows.map((row) => printedLength(row[index])),
    );
    return 0.56 * longest + 0.4;
  });
  const others = section.columns.reduce(
    (sum, column, index) => (column.wrap === true ? sum : sum + ems[index]),
    0,
  );
  const wrapping = section.columns.filter((column) => column.wrap === true).length;
  // The measure is 170 mm, about 44 em at this size, less the separations.
  const room = (44 - others - section.columns.length) / Math.max(1, wrapping);
  return section.columns
    .map((column, index) => {
      const side = column.align === 'left' ? 'raggedright' : 'raggedleft';
      const width = column.wrap === true ? Math.min(ems[index], room) : ems[index];
      return `>{\\${side}\\arraybackslash}p{${width.toFixed(1)}em}`;
    })
    .join('');
}

function headerLatex(section: TableSection): string {
  return section.columns
    .map((column) => {
      if (column.unit === undefined || column.unit === '') return escapeLatex(column.label);
      // The unit stands under its label, on the side the figures align to.
      const side = column.align === 'left' ? 'l' : 'r';
      return `\\cbhead{${side}}{${escapeLatex(column.label)}}{${escapeLatex(column.unit)}}`;
    })
    .join(' & ');
}

/** The rows, with a little space where the group changes. */
function rowsLatex(section: TableSection): string {
  const { groupBy } = section;
  // Rows of several lines each need to be told apart.
  const several = section.rows.some((row) =>
    row.some((cell, i) => section.columns[i]?.wrap === true && printedLength(cell) > 60),
  );
  const key = (row: readonly Cell[]) =>
    groupBy === undefined ? '' : cellLatex(row[groupBy]);
  return section.rows
    .map((row, index) => {
      const opens =
        index > 0 && (several || key(row) !== key(section.rows[index - 1]));
      const cells = row.map((cell, i) => cellLatex(cell, section.columns[i]?.unit));
      return `${opens ? '\\addlinespace\n' : ''}${cells.join(' & ')} \\\\`;
    })
    .join('\n');
}

/**
 * A table that runs over the page: its head again on every page, a line
 * that says so, and the closing rule only where it really closes.
 */
function longTable(section: TableSection): string {
  const header = headerLatex(section);
  const count = section.columns.length;
  return [
    // Set solid: the space between groups does the work that air between
    // rows does in a short table, and a plate of 96 fits on two pages.
    '{\\small\\renewcommand{\\arraystretch}{1}',
    `\\begin{longtable}{@{}${fixedColumns(section)}@{}}`,
    '\\toprule',
    `${header} \\\\`,
    '\\midrule',
    '\\endfirsthead',
    `\\multicolumn{${count}}{@{}l}{\\footnotesize ${escapeLatex(section.heading)}, continued} \\\\`,
    '\\addlinespace',
    '\\toprule',
    `${header} \\\\`,
    '\\midrule',
    '\\endhead',
    '\\midrule',
    '\\endfoot',
    '\\bottomrule',
    '\\endlastfoot',
    rowsLatex(section),
    '\\end{longtable}}',
  ].join('\n');
}

function shortTable(section: TableSection): string {
  // A column that may hold long text becomes an X column and
  // tabularx shares out what the fixed columns leave. Guessing a
  // p{} width instead left the booktabs rules running past the last
  // column, or the text past the right margin.
  const wrapping = section.columns.some((column) => column.wrap === true);
  const spec = section.columns
    .map((column) =>
      column.wrap === true
        ? '>{\\raggedright\\arraybackslash}X'
        : column.align === 'left'
          ? 'l'
          : 'r',
    )
    .join('');
  const environment = wrapping ? 'tabularx' : 'tabular';
  const width = wrapping ? '{\\linewidth}' : '';
  // Past six columns the table will not fit the measure at full size,
  // and past eight not at the usual distance between them either.
  const many = section.columns.length;
  const open =
    many > 8
      ? '{\\footnotesize\\setlength{\\tabcolsep}{3.5pt}\n'
      : many > 6
        ? '{\\small\n'
        : '';
  return [
    `${open}\\begin{${environment}}${width}{@{}${spec}@{}}`,
    '\\toprule',
    `${headerLatex(section)} \\\\`,
    '\\midrule',
    rowsLatex(section),
    '\\bottomrule',
    `\\end{${environment}}${many > 6 ? '\n}' : ''}`,
  ].join('\n');
}

function sectionLatex(section: Section): string {
  // A heading never stays at the foot of a page without its block.
  const long = section.kind === 'table' && section.rows.length > LONG;
  const heading = `\\cbgap${long ? '[13]' : ''}\n\\textbf{${escapeLatex(section.heading)}}\n\n\\nopagebreak`;

  switch (section.kind) {
    case 'table': {
      const body = long ? longTable(section) : shortTable(section);
      return section.note === undefined
        ? `${heading}\n\n${body}`
        : `${heading}\n\n${body}\n\n{\\small ${escapeLatex(section.note)}}`;
    }

    case 'figures':
      if (section.entries.length === 0) return '';
      return [
        heading,
        '',
        // One width for all of them, so a page of results has one right edge.
        '\\begin{tabularx}{0.8\\linewidth}{@{}Xr@{}}',
        '\\toprule',
        section.entries
          .map(
            ([label, value]) =>
              `${escapeLatex(label)} & ${escapeLatex(value)} \\\\`,
          )
          .join('\n'),
        '\\bottomrule',
        '\\end{tabularx}',
      ].join('\n');

    case 'notes':
      if (section.items.length === 0) return '';
      return [
        heading,
        '',
        '\\begin{itemize}[leftmargin=1.3em,itemsep=0.25em,topsep=0.3em]',
        section.items
          .map(
            (item) =>
              `\\item \\textsc{\\footnotesize ${escapeLatex(
                SEVERITY_LABEL[item.severity] ?? item.severity,
              )}}\\quad ${escapeLatex(item.text)}`,
          )
          .join('\n'),
        '\\end{itemize}',
      ].join('\n');

    case 'prose':
      return [heading, '', escapeLatex(section.text)].join('\n');
  }
}

function provenanceLatex(document: ResultDocument): string {
  const records = usedSources(document);
  if (records.length === 0) return '';

  const rows = records
    .map((source) => {
      const status = source.status.replace(/-/g, ' ');
      const reference =
        source.doi === undefined
          ? escapeLatex(source.citation)
          : `${escapeLatex(source.citation)} ` +
            `\\href{https://doi.org/${encodeURI(source.doi).replace(/[%#]/g, '\\$&')}}` +
            `{doi:~\\nolinkurl{${source.doi}}}`;
      return `\\textsc{\\footnotesize ${escapeLatex(status)}} & ${reference} \\\\`;
    })
    .join('\n\\addlinespace\n');

  return [
    '\\cbgap[13]',
    '\\textbf{Sources}',
    '',
    '\\nopagebreak',
    '{\\small',
    // Fixed widths, so it can break between two references and still set
    // in one run.
    '\\begin{longtable}{@{}p{0.19\\linewidth}>{\\raggedright\\arraybackslash}p{0.77\\linewidth}@{}}',
    '\\toprule',
    'Status & Reference \\\\',
    '\\midrule',
    '\\endhead',
    '\\bottomrule',
    '\\endlastfoot',
    rows,
    '\\end{longtable}',
    '}',
    '',
    // Only mention the caveat the document actually contains. A card whose
    // every source is verified should not carry a warning about ones that
    // are not.
    (() => {
      const unread = records.some((s) => s.status === 'needs-verification');
      const open = records.some((s) => s.status === 'open-question');
      const chosen = records.some((s) => s.status === 'convention');
      const base =
        '{\\footnotesize Figures derived from a chemical formula carry no ' +
        'source: they are arithmetic and can be checked by hand.';
      // An open question is a different failure from an unread source and
      // used to be covered by neither sentence, so a card could carry a
      // known discrepancy and read as though everything were settled.
      const gaps = [
        unread
          ? 'Anything marked \\textsc{needs verification} has not been read ' +
            'against its primary source.'
          : '',
        open
          ? 'Anything marked \\textsc{open question} has a discrepancy ' +
            'recorded against it that is not resolved.'
          : '',
        chosen
          ? 'Anything marked \\textsc{convention} is a choice made here ' +
            'rather than a figure taken from anywhere, and the record ' +
            'says why it was chosen and what would displace it.'
          : '',
      ].filter((part) => part !== '');
      return gaps.length === 0 ? `${base}}` : `${base} ${gaps.join(' ')}}`;
    })(),
  ].join('\n');
}

export interface LatexOptions {
  /** Add a ruled line for initials and a date. Defaults to true. */
  readonly signature?: boolean;
}

/**
 * The whole document.
 *
 * Standalone and compilable as it stands: no `\input`, no bibliography
 * pass, no shell-escape. One run of `pdflatex` produces the PDF.
 */
export function documentLatex(
  document: ResultDocument,
  options: LatexOptions = {},
): string {
  const blocks = [
    `\\documentclass[11pt,a4paper]{article}

% Palatino, the face the site sets its mathematics in. newpxmath keeps the
% maths in the same family as the text.
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{newpxtext}
\\usepackage{newpxmath}
\\usepackage[margin=20mm,top=25mm,bottom=25mm,headheight=14pt,headsep=7mm,footskip=11mm]{geometry}
\\usepackage{fancyhdr}
\\usepackage{needspace}
\\usepackage{booktabs}
\\usepackage{tabularx}
\\usepackage{longtable}
\\usepackage{siunitx}
\\usepackage[version=4]{mhchem}
\\usepackage{microtype}
\\usepackage{enumitem}
\\usepackage{textcomp}
\\usepackage[hidelinks,bookmarks=false,pdfcreator={culture-budget},pdftitle={${escapeLatex(document.title)}}]{hyperref}

\\urlstyle{same}

% Units siunitx does not ship: the osmole, and the C-mole this project
% counts biomass in.
\\DeclareSIUnit{\\osmole}{Osm}
\\DeclareSIUnit{\\cmmol}{C\\text{-}mmol}

\\sisetup{
  detect-all,
  group-digits = none,
  % symbol gives mg/L rather than siunitx's default mg L^-1, which is what
  % the screen shows and what a bench user reads. NOT sticky-per: it
  % forbids a second \per, and mg/L/h needs two.
  per-mode = symbol,
  range-phrase = {--},
  range-units = single,
}

\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{0.6em}
\\raggedbottom

% Rules of two weights and rows with some air, as booktabs intends.
\\renewcommand{\\arraystretch}{1.12}
\\setlength{\\heavyrulewidth}{0.07em}
\\setlength{\\lightrulewidth}{0.04em}
\\setlength{\\aboverulesep}{0.45ex}
\\setlength{\\belowrulesep}{0.7ex}
\\setlength{\\defaultaddspace}{0.45em}
\\setlength{\\LTpre}{0.7em}
\\setlength{\\LTpost}{0.4em}
\\setlength{\\LTleft}{0pt}

% A column head with its unit under it, closer than two rows would be.
\\newcommand{\\cbhead}[3]{{\\renewcommand{\\arraystretch}{0.88}%
  \\begin{tabular}[b]{@{}#1@{}}#2\\\\{\\scriptsize #3}\\end{tabular}}}

% The space over a heading, and room under it for the start of its block.
% A longtable needs more: one that opens and then finds no room for its
% first row leaves an empty head behind on the next page.
\\newcommand{\\cbgap}[1][6]{\\par\\Needspace{#1\\baselineskip}\\vspace{0.9em}}

% The first page has the title and needs no running head. A loose sheet from
% the bench is identified by the foot, which every page carries.
\\fancyhf{}
\\fancyhead[L]{\\footnotesize ${escapeLatex(document.title)}}
\\fancyfoot[L]{\\footnotesize culture-budget ${escapeLatex(document.context.engineVersion)}, data ${escapeLatex(document.context.dataHash)}}
\\fancyfoot[R]{\\footnotesize\\thepage}
\\renewcommand{\\headrulewidth}{0.04em}
\\fancypagestyle{first}{\\fancyhead{}\\renewcommand{\\headrulewidth}{0pt}}
\\pagestyle{fancy}

\\begin{document}

\\thispagestyle{first}
{\\LARGE ${escapeLatex(document.title)}}

\\vspace{0.3em}
{\\small ${escapeLatex(document.subtitle)}}

\\vspace{0.2em}
\\hrule height 0.04em`,
    ...document.sections.map(sectionLatex),
    provenanceLatex(document),
    options.signature === false
      ? ''
      : // Never alone on a sheet: it goes with the paragraph above it.
        `\\par\\nopagebreak\\vspace{1.4em}
{\\small Prepared by \\rule{5cm}{0.4pt} \\qquad Date \\rule{3cm}{0.4pt}}`,
    '\\end{document}',
  ];

  // Joined with a BLANK LINE, not a newline. LaTeX reads a single newline
  // as a space, so joining with one makes every heading run on from the
  // block above it: a heading sets itself alongside the table instead of
  // under it.
  return blocks.filter((block) => block !== '').join('\n\n') + '\n';
}

/** A filename stem for a document, safe on every filesystem. */
export function documentFilename(document: ResultDocument): string {
  return `culture-budget-${document.kind}`
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-+/g, '-');
}

export { columnKey };
