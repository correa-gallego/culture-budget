import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  chem,
  columnKey,
  documentCsv,
  documentJson,
  DOCUMENT_SCHEMA,
  empty,
  formatNumber,
  quantity,
  text,
  usedSources,
  type ResultDocument,
} from '../src/core/document.ts';
import { loadLibrary } from '../src/core/library.ts';

function sample(): ResultDocument {
  return {
    kind: 'test-kind',
    title: 'A title',
    subtitle: 'A subtitle',
    sections: [
      {
        kind: 'table',
        heading: 'First table',
        columns: [
          { label: 'Compound', align: 'left' },
          { label: 'Formula', align: 'left' },
          { label: 'Weigh', unit: 'g/L' },
          { label: 'Or measure', unit: 'mL/L' },
        ],
        rows: [
          [text('Glucose'), chem('C6H12O6'), quantity(10, 'g/L'), empty()],
          [text('Ethanol'), chem('C2H6O'), quantity(7.672, 'g/L'), quantity(9.72, 'mL/L')],
        ],
      },
      {
        kind: 'table',
        heading: 'Second table',
        columns: [{ label: 'Element' }, { label: 'Supplied', unit: 'mmol/L' }],
        rows: [[text('N'), quantity(18.7, 'mmol/L')]],
      },
      { kind: 'figures', heading: 'Figures', entries: [['Data', 'abc123']] },
      {
        kind: 'notes',
        heading: 'Notes',
        items: [{ severity: 'caution', text: 'Mind the hydrate.' }],
      },
    ],
    sources: ['iupac-2021', 'crc-handbook-density'],
    context: {
      dataHash: loadLibrary().dataHash,
      engineVersion: '0.1.0',
      generatedAt: '2026-12-24T00:00:00.000Z',
      sources: [...loadLibrary().sources.values()],
    },
  };
}

describe('number formatting', () => {
  test('uses significant figures, not fixed decimals', () => {
    // A recipe spans five orders of magnitude; toFixed(3) serves neither
    // 0.002 mL nor 22660 mg.
    assert.equal(formatNumber(10, 4), '10.00');
    assert.equal(formatNumber(0.002, 4), '0.002000');
    // Deliberately not a value sitting exactly on a rounding tie: 7.6715
    // is not representable in binary and lands just below, so asserting
    // its third decimal would be a test of JavaScript's rounding rather
    // than of this function.
    assert.equal(formatNumber(7.6723, 4), '7.672');
    assert.equal(formatNumber(333.0447, 4), '333.0');
  });

  test('falls back to exponential at the extremes', () => {
    assert.match(formatNumber(5e6, 3), /^5\.00e\+6$/);
    assert.match(formatNumber(1.2e-5, 3), /^1\.20e-5$/);
  });

  test('a missing value is an empty string, never a zero', () => {
    // Zero is a claim. The absence of a figure is not.
    assert.equal(formatNumber(null), '');
    assert.equal(formatNumber(Number.NaN), '');
    assert.equal(formatNumber(0), '0');
  });
});

describe('column keys', () => {
  test('are machine-readable, with the unit in the name', () => {
    // `g_per_L` survives read.csv where `g/L` becomes `g.L` or worse.
    assert.equal(columnKey({ label: 'Weigh', unit: 'g/L' }), 'weigh_g_L');
    assert.equal(columnKey({ label: 'Or measure', unit: 'mL/L' }), 'or_measure_mL_L');
    assert.equal(columnKey({ label: 'Compound' }), 'compound');
  });

  test('an explicit key wins, for columns that would collide', () => {
    assert.equal(
      columnKey({ label: 'Carbon', unit: 'mmol/L', key: 'carbon_mmol_per_L' }),
      'carbon_mmol_per_L',
    );
  });

  test('never emit a character a CSV reader mangles', () => {
    for (const column of [
      { label: 'Gamma \u03b3', unit: 'e\u207b/C' },
      { label: 'Volume', unit: '\u00b5L' },
      { label: 'Temperature', unit: '\u00b0C' },
    ]) {
      assert.match(columnKey(column), /^[A-Za-z0-9_]+$/, columnKey(column));
    }
  });
});

describe('CSV', () => {
  test('writes every table, separated and labelled', () => {
    const csv = documentCsv(sample());
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], '# First table');
    assert.equal(lines[1], 'compound,formula,weigh_g_L,or_measure_mL_L');
    assert.ok(csv.includes('# Second table'));
  });

  test('an empty cell is empty, not zero', () => {
    const csv = documentCsv(sample());
    const glucose = csv.split('\n').find((l) => l.startsWith('Glucose'))!;
    assert.equal(glucose, 'Glucose,C6H12O6,10.00,');
  });

  test('omits non-table sections', () => {
    const csv = documentCsv(sample());
    assert.ok(!csv.includes('Mind the hydrate'));
    assert.ok(!csv.includes('abc123'));
  });

  test('quotes a field containing a comma, and balances its quotes', () => {
    const document: ResultDocument = {
      ...sample(),
      sections: [
        {
          kind: 'table',
          heading: 'Commas',
          columns: [{ label: 'Name' }],
          rows: [[text('Smith, John "Jack"')]],
        },
      ],
    };
    const csv = documentCsv(document);
    assert.ok(csv.includes('"Smith, John ""Jack"""'));
    for (const line of csv.split('\n')) {
      assert.equal((line.match(/"/g) ?? []).length % 2, 0, line);
    }
  });

  test('a document with no table yields nothing, not a stray header', () => {
    const document: ResultDocument = {
      ...sample(),
      sections: [{ kind: 'prose', heading: 'Only prose', text: 'Hello.' }],
    };
    assert.equal(documentCsv(document), '');
  });
});

describe('the JSON record', () => {
  test('carries the schema, the kind and the data hash', () => {
    const record = documentJson(sample());
    assert.equal(record.schema, DOCUMENT_SCHEMA);
    assert.equal(record.kind, 'test-kind');
    assert.equal(record.generator.name, 'culture-budget');
    assert.equal(record.generator.dataHash, loadLibrary().dataHash);
  });

  test('keeps quantities as numbers, so a reader need not parse them', () => {
    const record = documentJson(sample());
    const table = record.sections[0] as { rows: unknown[][] };
    assert.equal(table.rows[0][2], 10);
    assert.equal(table.rows[0][3], null);
  });

  test('round-trips through JSON with no NaN or undefined', () => {
    const serialised = JSON.stringify(documentJson(sample()));
    assert.ok(!/NaN|Infinity|undefined/.test(serialised));
    assert.doesNotThrow(() => JSON.parse(serialised));
  });

  test('resolves only the sources the document declared', () => {
    const record = documentJson(sample());
    const ids = record.provenance.map((p) => p.id);
    assert.deepEqual(ids, ['iupac-2021', 'crc-handbook-density']);
    for (const entry of record.provenance) {
      assert.ok(entry.citation.length > 0);
      assert.ok(['verified', 'needs-verification', 'open-question'].includes(entry.status));
    }
  });

  test('a source id that does not resolve is dropped, not faked', () => {
    const document: ResultDocument = { ...sample(), sources: ['no-such-source'] };
    assert.deepEqual(usedSources(document), []);
    assert.deepEqual(documentJson(document).provenance, []);
  });
});
