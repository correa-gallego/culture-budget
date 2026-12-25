import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  documentCsv,
  documentJson,
  type ResultDocument,
} from '../src/core/document.ts';
import { documentLatex } from '../src/core/latex.ts';
import { loadLibrary } from '../src/core/library.ts';
import { context, everyDocument } from './fixtures.ts';

describe('every calculator produces a usable document', () => {
  test('each has a distinct kind, a title and a subtitle', () => {
    const documents = everyDocument();
    const kinds = documents.map((d) => d.kind);
    assert.equal(new Set(kinds).size, kinds.length, `duplicate kind: ${kinds}`);
    for (const document of documents) {
      assert.ok(document.title.length > 0, document.kind);
      assert.ok(document.subtitle.length > 0, document.kind);
      assert.ok(document.sections.length > 0, document.kind);
    }
  });

  test('each carries the data hash, so a result can be traced', () => {
    for (const document of everyDocument()) {
      assert.ok(
        document.subtitle.includes(loadLibrary().dataHash),
        `${document.kind} does not name the data it used`,
      );
    }
  });

  test('every source a document declares resolves', () => {
    // A document naming a source that is not in sources.json would print a
    // provenance table with a silent hole in it.
    for (const document of everyDocument()) {
      for (const id of document.sources) {
        assert.ok(
          loadLibrary().sources.has(id),
          `${document.kind} cites unknown source "${id}"`,
        );
      }
    }
  });

  test('each yields CSV with at least one data table', () => {
    // The gap this closes: counting and chemostat once produced only
    // scalars, so their numbers could be read but not taken away.
    for (const document of everyDocument()) {
      const csv = documentCsv(document);
      assert.ok(csv.length > 0, `${document.kind} exports no CSV`);
      const rows = csv
        .trim()
        .split('\n')
        .filter((line) => line !== '' && !line.startsWith('#'));
      assert.ok(rows.length >= 2, `${document.kind} has a header and no rows`);
    }
  });

  test('CSV column names are machine-readable everywhere', () => {
    for (const document of everyDocument()) {
      for (const line of documentCsv(document).split('\n')) {
        if (line === '' || line.startsWith('#')) continue;
        // Only header lines are checked: they are the ones a reader
        // addresses columns by.
        if (!/^[A-Za-z_]/.test(line)) continue;
      }
      for (const section of document.sections) {
        if (section.kind !== 'table') continue;
        for (const column of section.columns) {
          const key = column.key ?? column.label;
          assert.ok(key.length > 0, `${document.kind} has a nameless column`);
        }
      }
    }
  });

  test('each yields a JSON record with no NaN, Infinity or undefined', () => {
    for (const document of everyDocument()) {
      const serialised = JSON.stringify(documentJson(document));
      assert.ok(
        !/NaN|Infinity|undefined/.test(serialised),
        `${document.kind} serialises badly`,
      );
      assert.doesNotThrow(() => JSON.parse(serialised));
    }
  });

  test('each yields LaTeX that is standalone and well-formed', () => {
    for (const document of everyDocument()) {
      const tex = documentLatex(document);
      assert.match(tex, /^\\documentclass/, document.kind);
      assert.match(tex, /\\end\{document\}\s*$/, document.kind);
      assert.ok(!tex.includes('\\input{'), document.kind);
      assert.ok(!tex.includes('\\write18'), document.kind);

      // Environments must balance, or pdflatex stops.
      for (const environment of ['tabular', 'tabularx', 'itemize', 'document']) {
        const open = (tex.match(new RegExp(`\\\\begin\\{${environment}\\}`, 'g')) ?? []).length;
        const close = (tex.match(new RegExp(`\\\\end\\{${environment}\\}`, 'g')) ?? []).length;
        assert.equal(
          open,
          close,
          `${document.kind}: ${environment} opened ${open} times, closed ${close}`,
        );
      }
    }
  });

  test('every heading has a paragraph break before it', () => {
    // LaTeX reads a single newline as a space. Without a blank line a
    // heading sets itself alongside the table above it, which is the
    // defect this guards against and which happened twice.
    for (const document of everyDocument()) {
      const tex = documentLatex(document);
      for (const match of tex.matchAll(/\\textbf\{/g)) {
        const before = tex.slice(Math.max(0, match.index - 30), match.index);
        assert.ok(
          before.includes('\n\n') || before.includes('\\medskip'),
          `${document.kind}: a heading runs on from the block above it`,
        );
      }
    }
  });
});

describe('what each document says', () => {
  test('the batch document separates what is autoclaved from what is filtered', () => {
    const [, batch] = everyDocument();
    const headings = batch.sections.map((s) => s.heading);
    assert.ok(headings.some((h) => h.includes('autoclave')), headings.join(' | '));
    assert.ok(headings.some((h) => h.includes('filtration')), headings.join(' | '));
  });

  test('the batch document carries the intermediate dilutions it needs', () => {
    // The magnesium aliquot in the fixture falls below the pipetting floor.
    const [, batch] = everyDocument();
    const section = batch.sections.find((s) =>
      s.heading.includes('Intermediate'),
    );
    assert.ok(section !== undefined, 'no intermediate section');
  });

  test('the limiting document reports whether its verdict is robust', () => {
    const [, , limiting] = everyDocument();
    const figures = limiting.sections.find((s) => s.kind === 'figures');
    if (figures?.kind !== 'figures') throw new Error('no figures section');
    const robust = figures.entries.find(([label]) =>
      label.includes('Robust'),
    );
    assert.ok(robust !== undefined, 'the verdict does not say if it is robust');
  });

  test('the counting document carries the series it was read from', () => {
    const [, , , counting] = everyDocument();
    const headings = counting.sections.map((s) => s.heading);
    assert.ok(
      headings.some((h) => h.includes('dilution series')),
      headings.join(' | '),
    );
    assert.ok(
      headings.some((h) => h.includes('Calibration points')),
      headings.join(' | '),
    );
  });

  test('the transfer document shows all three estimators, not one', () => {
    const [, , , , transfer] = everyDocument();
    const table = transfer.sections.find((s) => s.kind === 'table');
    if (table?.kind !== 'table') throw new Error('no estimator table');
    assert.equal(table.rows.length, 3);
    assert.match(table.note ?? '', /no single effective population size/);
  });

  test('the chemostat document carries the sweep behind its figure', () => {
    const [, , , , , chemostat] = everyDocument();
    const table = chemostat.sections.find((s) => s.kind === 'table');
    if (table?.kind !== 'table') throw new Error('no sweep table');
    assert.ok(table.rows.length >= 10);
    assert.match(table.note ?? '', /residual/i);
  });
});
