/**
 * The exports, identical on every calculator.
 *
 * A page builds a `ResultDocument` and calls `exportActions` with it. The
 * CSV, the JSON record, the LaTeX card and the print button all follow,
 * so a new calculator inherits every format by describing its result once.
 *
 * Before this existed the project had a printable card and a methods
 * paragraph on one calculator out of six, which made the other five
 * dead ends: you could read a result but not take it to a balance.
 */

import {
  documentCsv,
  documentJson,
  type DocumentContext,
  type ResultDocument,
} from '../core/document.ts';
import { loadLibrary } from '../core/library.ts';
import { documentFilename, documentLatex } from '../core/latex.ts';
import {
  copyToClipboard,
  download,
  el,
  icon,
  printOnly,
  reportOnButton,
  type Child,
  type IconName,
} from './dom.ts';
import { addToRecord } from './record-store.ts';

/**
 * Engine version, kept beside the exports because every document carries
 * it and a page should not have to remember to.
 */
export const ENGINE_VERSION = '0.1.0';

/**
 * The provenance context every document needs.
 *
 * Built here so no page repeats it, and so the timestamp is taken at the
 * moment of export rather than baked into a module.
 */
export function pageContext(): DocumentContext {
  const library = loadLibrary();
  return {
    dataHash: library.dataHash,
    engineVersion: ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    sources: [...library.sources.values()],
  };
}

export interface ExportOptions {
  /** Element id to print on its own; omitted, the whole page prints. */
  readonly printTarget?: string;
  /** Texts to copy besides the table, such as a methods paragraph. */
  readonly copy?: readonly {
    readonly label: string;
    readonly text: string;
    readonly lang?: string;
  }[];
}

/**
 * One verb and the things it applies to. The verb is said once, beside its
 * icon, and names the group for a screen reader.
 */
export function exportGroup(
  verb: string,
  name: IconName,
  buttons: readonly Child[],
): HTMLElement {
  return el(
    'div',
    { class: 'export', role: 'group', 'aria-label': verb },
    el(
      'span',
      { class: 'export__verb', 'aria-hidden': 'true' },
      icon(name),
      verb,
    ),
    el('div', { class: 'actions' }, ...buttons),
  );
}

/** The standard exports of a result document. */
export function exportActions(
  document_: ResultDocument,
  options: ExportOptions = {},
): HTMLElement {
  const stem = documentFilename(document_);
  const csv = documentCsv(document_);

  const copyButton = (label: string, text: string, lang?: string) =>
    el(
      'button',
      {
        type: 'button',
        lang,
        onclick: (event) =>
          void copyToClipboard(text, event.currentTarget as HTMLButtonElement),
      },
      label,
    );
  const downloadButton = (
    label: string,
    extension: string,
    text: () => string,
    mime: string,
  ) =>
    el(
      'button',
      {
        type: 'button',
        onclick: () => download(`${stem}.${extension}`, text(), mime),
      },
      label,
    );

  const copies = [
    // The address holds the whole setup, so it is the shortest record of it.
    el(
      'button',
      {
        type: 'button',
        onclick: (event) =>
          void copyToClipboard(
            window.location.href,
            event.currentTarget as HTMLButtonElement,
          ),
      },
      'Link to this setup',
    ),
    ...(options.copy ?? []).map(({ label, text, lang }) =>
      copyButton(label, text, lang),
    ),
    ...(csv === '' ? [] : [copyButton('Table as CSV', csv)]),
  ];

  return el(
    'div',
    { class: 'export-block' },
    exportGroup('Copy', 'copy', copies),
    exportGroup('Download', 'download', [
      csv === '' ? null : downloadButton('CSV', 'csv', () => csv, 'text/csv'),
      downloadButton(
        'JSON record',
        'json',
        () => JSON.stringify(documentJson(document_), null, 2),
        'application/json',
      ),
      downloadButton(
        'LaTeX source',
        'tex',
        () => documentLatex(document_),
        'application/x-tex',
      ),
    ]),
    // Keeping a result is a different verb from exporting it: an export
    // leaves, and this stays, so that several results can be gathered
    // into one experiment. The standard wants nine categories and no
    // single calculator fills more than two of them.
    exportGroup('Keep', 'keep', [
      el(
        'button',
        {
          type: 'button',
          onclick: (event) => {
            const button = event.currentTarget as HTMLButtonElement;
            const result = addToRecord({
              kind: document_.kind,
              title: document_.title,
              generatedAt: document_.context.generatedAt,
              engineVersion: document_.context.engineVersion,
              dataHash: document_.context.dataHash,
              reported: document_.reported ?? [],
            });
            reportOnButton(
              button,
              result.ok ? 'Added' : 'Could not',
              result.ok,
            );
          },
        },
        'Add to the record',
      ),
      el('a', { href: 'record.html' }, 'Open the record'),
    ]),
    exportGroup('Print', 'print', [
      el(
        'button',
        {
          type: 'button',
          onclick: () =>
            options.printTarget === undefined
              ? window.print()
              : printOnly(options.printTarget),
        },
        options.printTarget === undefined ? 'This page' : 'Preparation card',
      ),
    ]),
    el(
      'p',
      { class: 'export-note' },
      'The LaTeX file is source, not a PDF: compile it with ',
      el('code', {}, `pdflatex ${stem}.tex`),
      '. The JSON record carries the data hash, so a figure can be traced ' +
        'back to the data that produced it.',
    ),
  );
}
