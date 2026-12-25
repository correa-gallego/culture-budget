/**
 * The experiment, gathered.
 *
 * Every other page answers one question and prints a checklist showing
 * that it fills one or two of the standard's nine categories. That is
 * honest and it is also the problem: an experiment is several results,
 * and nothing was adding them up.
 *
 * This page does three things no single calculator can:
 *
 *   it gathers the categories across results, so the checklist is about
 *   the experiment rather than about a calculation;
 *
 *   it says where two results disagree about the same quantity, which
 *   is the one error that only shows up when results are put side by
 *   side;
 *
 *   it checks that everything in it came from one state of the project,
 *   because results from two different data bundles are two
 *   experiments as far as reproducibility goes.
 */

import {
  MIEO,
  MIEO_ORDER,
  recordConflicts,
  recordFactors,
  recordIsConsistent,
  reportingCoverage,
  reportingSection,
  type ExperimentRecord,
} from '../core/reporting.ts';
import {
  clearRecord,
  loadRecord,
  removeFromRecord,
  renameRecord,
  replaceRecord,
} from './record-store.ts';
import { documentCsv, type ResultDocument } from '../core/document.ts';
import { documentLatex } from '../core/latex.ts';
import { exportGroup, pageContext } from './exports.ts';
import {
  byId,
  copyToClipboard,
  download,
  el,
  fileButton,
  removeButton,
  replace,
  reportOnButton,
} from './dom.ts';

/** The record as a document, so it exports in every format the rest do. */
function recordDocument(record: ExperimentRecord): ResultDocument {
  const factors = recordFactors(record);
  const conflicts = recordConflicts(record);
  const consistency = recordIsConsistent(record);
  const coverage = reportingCoverage(factors);

  return Object.freeze({
    kind: 'experiment-record',
    title: record.name ?? 'Experiment record',
    subtitle:
      `${record.entries.length} result${record.entries.length === 1 ? '' : 's'}, ` +
      `${coverage.requiredCovered} of ${coverage.requiredTotal} required ` +
      `categories covered. ` +
      (consistency.consistent
        ? `Engine v${consistency.engineVersions[0] ?? '?'}, data ` +
          `${consistency.dataHashes[0] ?? '?'}.`
        : `Mixed engine or data versions: ` +
          `${consistency.dataHashes.join(', ')}.`),
    sections: Object.freeze([
      {
        kind: 'table' as const,
        heading: 'Results gathered',
        note:
          'Each line is one calculation that was kept. The engine and ' +
          'data columns are what makes the set reproducible, or shows ' +
          'that it is not.',
        columns: [
          { label: 'Result', align: 'left' as const, wrap: true },
          { label: 'Kept at, UTC', align: 'left' as const },
          { label: 'Engine', align: 'left' as const },
          { label: 'Data', align: 'left' as const },
          { label: 'Fills', align: 'left' as const, wrap: true },
        ],
        rows: record.entries.map((entry) => [
          { kind: 'text' as const, value: entry.label ?? entry.title },
          { kind: 'text' as const, value: entry.generatedAt.slice(0, 19).replace('T', ' ') },
          { kind: 'text' as const, value: entry.engineVersion },
          { kind: 'text' as const, value: entry.dataHash },
          {
            kind: 'text' as const,
            value:
              [...new Set(entry.reported.map((f) => MIEO[f.category].label))].join(
                ', ',
              ) || 'nothing',
          },
        ]),
      },
      reportingSection(factors),
      ...(conflicts.length === 0
        ? []
        : [
            {
              kind: 'table' as const,
              heading: 'Where the results need looking at',
              note:
                'Two results in this record give the same factor two ' +
                'values. A disagreement means they are in the same unit ' +
                'and the numbers differ, so one of them is not the ' +
                'experiment you ran. Not comparable means they are in ' +
                'different units: the carbon calculator reports a ' +
                'component in g/L and the stock planner reports it in ' +
                'mmol/L, and converting between them needs a molar mass ' +
                'this page does not apply. Check those by hand rather ' +
                'than reading them as an error.',
              columns: [
                { label: 'Category', align: 'left' as const },
                { label: 'Factor', align: 'left' as const, wrap: true },
                { label: 'Values', align: 'left' as const, wrap: true },
                { label: 'Reading', align: 'left' as const },
              ],
              rows: conflicts.map((conflict) => [
                { kind: 'text' as const, value: MIEO[conflict.category].label },
                { kind: 'text' as const, value: conflict.factor },
                {
                  kind: 'text' as const,
                  value: conflict.levels
                    .map((level) => `${level.level} (${level.from})`)
                    .join('; '),
                },
                {
                  kind: 'text' as const,
                  value:
                    conflict.kind === 'disagreement'
                      ? 'They disagree'
                      : 'Not comparable',
                },
              ]),
            },
          ]),
      {
        kind: 'notes' as const,
        heading: 'On this record',
        items: [
          {
            severity: consistency.consistent ? ('note' as const) : ('caution' as const),
            text: consistency.consistent
              ? 'Every result here came from the same engine version and the ' +
                'same data bundle, so the set is reproducible as a set.'
              : `This record mixes ${consistency.dataHashes.length} data ` +
                `bundles and ${consistency.engineVersions.length} engine ` +
                `versions. Results computed from different data are not ` +
                `one experiment. Recompute the older ones.`,
          },
          {
            severity: 'note' as const,
            text:
              'The record is held in this browser only. It is not sent ' +
              'anywhere and it is not synchronized. Clearing the browser ' +
              'clears it, so export it before you need it.',
          },
        ],
      },
    ]),
    sources: Object.freeze(['hecht-2018-mieo']),
    reported: factors,
    context: pageContext(),
  });
}

function summary(record: ExperimentRecord): HTMLElement {
  const factors = recordFactors(record);
  const coverage = reportingCoverage(factors);
  const consistency = recordIsConsistent(record);
  const conflicts = recordConflicts(record);

  return el(
    'div',
    {},
    el(
      'p',
      { class: 'headline' },
      `${coverage.requiredCovered} of ${coverage.requiredTotal}`,
      el('span', { class: 'headline-unit' }, ' required categories covered'),
    ),
    el(
      'p',
      { class: 'headline-sub' },
      `${record.entries.length} result${record.entries.length === 1 ? '' : 's'} ` +
        `gathered, filling ${coverage.covered} of the standard's ` +
        `${coverage.total} categories. The rest is yours to record: no ` +
        `calculator can know your incubator temperature.`,
    ),
    consistency.consistent
      ? null
      : el(
          'p',
          { class: 'error' },
          `This record mixes results from ${consistency.dataHashes.length} ` +
            `different data bundles. They are not one experiment. Recompute ` +
            `the older results and keep them again.`,
        ),
    conflicts.length === 0
      ? null
      : el(
          'p',
          { class: 'error' },
          `${conflicts.length} factor${conflicts.length === 1 ? ' is' : 's are'} ` +
            `given different values by different results in this record. ` +
            `They are listed below.`,
        ),
  );
}

/**
 * A document table, rendered.
 *
 * `extra` adds a trailing column the document does not carry, which is
 * how the remove action sits in the table of results rather than in a
 * second list repeating the same three names underneath it.
 */
function table(
  document_: ResultDocument,
  heading: string,
  extra?: {
    readonly label: string;
    readonly cell: (index: number) => HTMLElement;
  },
  /** Which rows have something in them, for a table that is a checklist. */
  filled?: (index: number) => boolean,
): HTMLElement | null {
  const section = document_.sections.find((s) => s.heading === heading);
  if (section === undefined || section.kind !== 'table') return null;
  // A text column reads left. The stylesheet aligns everything but the
  // first column right, which is correct for quantities and wrong here.
  const alignment = (index: number) =>
    section.columns[index]?.align === 'left' ? 'col-text' : undefined;
  return el(
    'div',
    { class: 'table-scroll' },
    el(
      'table',
      { class: 'results' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ...section.columns.map((column, index) =>
            el(
              'th',
              { scope: 'col', class: alignment(index) },
              el('span', { class: 'col-label' }, column.label),
              column.unit === undefined
                ? null
                : el('span', { class: 'col-unit' }, column.unit),
            ),
          ),
          extra === undefined
            ? null
            : el('th', { scope: 'col' }, el('span', { class: 'offscreen' }, extra.label)),
        ),
      ),
      el(
        'tbody',
        {},
        ...section.rows.map((row, rowIndex) =>
          el(
            'tr',
            {},
            ...row.map((cell, index) =>
              el(
                index === 0 ? 'th' : 'td',
                index === 0
                  ? { scope: 'row' }
                  : { class: alignment(index) },
                index === 0 && filled !== undefined
                  ? el('span', {
                      class: filled(rowIndex) ? 'mark mark--full' : 'mark',
                      'aria-hidden': 'true',
                    })
                  : null,
                cell.kind === 'text' || cell.kind === 'chem' ? cell.value : '',
              ),
            ),
            extra === undefined ? null : el('td', {}, extra.cell(rowIndex)),
          ),
        ),
      ),
    ),
  );
}

function render(): void {
  const record = loadRecord();
  const host = byId('main');

  if (record.entries.length === 0) {
    replace(
      host,
      el(
        'div',
        { class: 'subpanel' },
        el('h3', {}, 'Nothing kept yet'),
        el(
          'p',
          { class: 'muted' },
          'Each calculator has a button, \u201cAdd to the record\u201d, among its ' +
            'exports. What you add gathers here, and the reporting ' +
            'checklist becomes about the experiment rather than about one ' +
            'calculation.',
        ),
        importBlock(),
      ),
    );
    return;
  }

  const document_ = recordDocument(record);
  const stem = 'culture-budget-experiment-record';

  replace(
    host,
    el(
      'div',
      { class: 'subpanel', id: 'experiment' },
      el('h3', {}, 'This experiment'),
      nameField(record),
      summary(record),
    ),
    el(
      'div',
      { class: 'subpanel', id: 'gathered' },
      el('h3', {}, 'Results gathered'),
      table(document_, 'Results gathered', {
        label: 'Remove',
        cell: (index) =>
          removeButton(`Remove result ${index + 1}`, () => {
            removeFromRecord(index);
            render();
          }),
      }),
    ),
    el(
      'div',
      { class: 'subpanel', id: 'checklist' },
      el('h3', {}, 'The reporting checklist, across all of them'),
      el(
        'p',
        { class: 'muted' },
        'The nine categories of MIEO. The third column is what this ' +
          'experiment can already answer; the fourth is what it still owes.',
      ),
      table(document_, 'Reporting checklist', undefined, (index) =>
        recordFactors(record).some((factor) => factor.category === MIEO_ORDER[index]),
      ),
      coverageList(record),
    ),
    ...(recordConflicts(record).length === 0
      ? []
      : [
          el(
            'div',
            { class: 'subpanel' },
            el('h3', {}, 'Where the results disagree'),
            table(document_, 'Where the results disagree'),
          ),
        ]),
    el(
      'div',
      { class: 'subpanel' },
      el('h3', {}, 'Take it with you'),
      el(
        'p',
        { class: 'muted' },
        'The record lives in this browser and nowhere else. Export it to ' +
          'keep it, to put it in a notebook, or to give it to somebody ' +
          'else, who can load it back here.',
      ),
      el(
        'div',
        { class: 'export-block' },
        exportGroup('Copy', 'copy', [
          el(
            'button',
            {
              type: 'button',
              onclick: (event) =>
                void copyToClipboard(
                  documentCsv(document_),
                  event.currentTarget as HTMLButtonElement,
                ),
            },
            'Tables as CSV',
          ),
        ]),
        exportGroup('Download', 'download', [
          el(
            'button',
            {
              type: 'button',
              onclick: () =>
                download(
                  `${stem}.json`,
                  JSON.stringify(record, null, 2),
                  'application/json',
                ),
            },
            'The record',
          ),
          el(
            'button',
            {
              type: 'button',
              onclick: () =>
                download(
                  `${stem}.tex`,
                  documentLatex(document_),
                  'application/x-tex',
                ),
            },
            'LaTeX source',
          ),
        ]),
        exportGroup('Print', 'print', [
          el('button', { type: 'button', onclick: () => window.print() }, 'This page'),
        ]),
        exportGroup('Clear', 'remove', [
          el(
            'button',
            {
              type: 'button',
              onclick: (event) => {
                const button = event.currentTarget as HTMLButtonElement;
                if (button.dataset.armed !== 'yes') {
                  button.dataset.armed = 'yes';
                  reportOnButton(button, 'Click again to clear it', false);
                  window.setTimeout(() => delete button.dataset.armed, 2500);
                  return;
                }
                clearRecord();
                render();
              },
            },
            'The record in this browser',
          ),
        ]),
        el('div', { class: 'export-note' }, importBlock()),
      ),
    ),
  );
}

function nameField(record: ExperimentRecord): HTMLElement {
  const input = el('input', {
    type: 'text',
    id: 'record-name',
    value: record.name ?? '',
    placeholder: 'Name this experiment',
    onchange: (event) => {
      renameRecord((event.currentTarget as HTMLInputElement).value.trim());
      render();
    },
  });
  return el(
    'div',
    { class: 'field' },
    el('label', { for: 'record-name' }, 'Name'),
    input,
  );
}


/** Which required categories are still empty, named rather than counted. */
function coverageList(record: ExperimentRecord): HTMLElement {
  const covered = new Set(recordFactors(record).map((f) => f.category));
  const missing = MIEO_ORDER.filter(
    (category) => MIEO[category].required && !covered.has(category),
  );
  if (missing.length === 0) {
    return el(
      'p',
      { class: 'intermediate' },
      'Every required category has something in it. That is not the same ' +
        'as being complete: the supplier and lot of each reagent, and the ' +
        'water, are required too and no calculator can know them.',
    );
  }
  return el(
    'p',
    { class: 'intermediate' },
    `Still empty, and required by the standard: ` +
      `${missing.map((category) => MIEO[category].label.toLowerCase()).join(', ')}. ` +
      `None of these is something a calculator can supply.`,
  );
}

function importBlock(): HTMLElement {
  const fault = el('p', { class: 'error', role: 'alert' });
  fault.hidden = true;
  return el(
    'div',
    {},
    fileButton('Load a record from a file', 'application/json,.json', (text) => {
      try {
        const parsed: unknown = JSON.parse(text);
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          (parsed as ExperimentRecord).version !== 1 ||
          !Array.isArray((parsed as ExperimentRecord).entries)
        ) {
          throw new Error('not a record');
        }
        replaceRecord(parsed as ExperimentRecord);
        render();
      } catch {
        fault.textContent =
          'That file is not a record this page wrote. Nothing was changed.';
        fault.hidden = false;
      }
    }),
    fault,
  );
}

render();
