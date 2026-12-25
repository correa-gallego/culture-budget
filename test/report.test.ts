import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { equalise, type Recipe } from '../src/core/carbon.ts';
import { compound, loadLibrary } from '../src/core/library.ts';
import { carbonDocument } from '../src/core/documents.ts';
import { methodsText, type DocumentContext } from '../src/core/report.ts';
import { documentCsv, documentJson } from '../src/core/document.ts';

function context(): DocumentContext {
  const library = loadLibrary();
  return {
    dataHash: library.dataHash,
    engineVersion: '0.1.0',
    generatedAt: '2026-12-24T00:00:00.000Z',
    sources: [...library.sources.values()],
  };
}

function recipe(): Recipe {
  return equalise(
    compound('glucose'),
    { gPerL: 10 },
    [
      compound('glycerol'),
      compound('ethanol'),
      compound('sodium-acetate-trihydrate'),
    ],
    'carbon',
  );
}

describe('the carbon document', () => {
  test('names its kind, so an export can be told apart', () => {
    const document = carbonDocument(recipe(), context());
    assert.equal(document.kind, 'equal-carbon-media');
    assert.match(document.subtitle, /Carbon sources matched on carbon/);
    assert.ok(document.subtitle.includes(loadLibrary().dataHash));
  });

  test('puts the reference first and every source in the table', () => {
    const document = carbonDocument(recipe(), context());
    const table = document.sections.find((s) => s.kind === 'table')!;
    assert.equal(table.kind, 'table');
    if (table.kind !== 'table') return;
    assert.equal(table.rows.length, 4);
    const first = table.rows[0][0];
    assert.equal(first.kind, 'text');
    if (first.kind === 'text') assert.match(first.value, /Glucose/);
  });

  test('scales the card to the batch volume', () => {
    // 10 g/L of glucose over 2 L is 20 g on the balance.
    const document = carbonDocument(recipe(), context(), { litres: 2 });
    const csv = documentCsv(document);
    const glucose = csv.split('\n').find((l) => l.startsWith('D-Glucose'))!;
    assert.match(glucose, /,20\.00,/);
  });

  test('carries every warning as a note, portion-level ones included', () => {
    const document = carbonDocument(recipe(), context());
    const notes = document.sections.find((s) => s.kind === 'notes')!;
    if (notes.kind !== 'notes') throw new Error('no notes section');
    const joined = notes.items.map((i) => i.text).join(' | ');
    assert.match(joined, /hydrate/);
    assert.match(joined, /liquid/);
    assert.match(joined, /counterion/);
    assert.ok(notes.items.some((i) => i.severity === 'caution'));
  });

  test('declares only the sources its compounds actually used', () => {
    const document = carbonDocument(recipe(), context());
    assert.ok(document.sources.includes('crc-handbook-density'));
    assert.ok(!document.sources.includes('wahl-2002-bottlenecks'));
    for (const id of document.sources) {
      assert.ok(loadLibrary().sources.has(id), `unknown source ${id}`);
    }
  });

  test('includes the methods paragraph only when one is given', () => {
    const plain = carbonDocument(recipe(), context());
    assert.ok(!plain.sections.some((s) => s.kind === 'prose'));

    const ctx = context();
    const withMethods = carbonDocument(recipe(), ctx, {
      methods: methodsText(recipe(), ctx).en,
    });
    const prose = withMethods.sections.find((s) => s.kind === 'prose');
    assert.ok(prose !== undefined);
  });

  test('serialises to CSV with unit-bearing column names', () => {
    const csv = documentCsv(carbonDocument(recipe(), context()));
    const header = csv.split('\n')[1];
    for (const column of header.split(',')) {
      assert.match(column, /^[A-Za-z0-9_]+$/, column);
    }
    assert.ok(header.includes('weigh_g_L'));
    assert.ok(header.includes('carbon_mmol_per_L'));
  });

  test('serialises to a JSON record with resolvable provenance', () => {
    const record = documentJson(carbonDocument(recipe(), context()));
    assert.equal(record.kind, 'equal-carbon-media');
    assert.ok(record.provenance.length > 0);
    assert.ok(!/NaN|undefined/.test(JSON.stringify(record)));
  });
});

describe('methods text', () => {
  test('states the figure that was matched', () => {
    const text = methodsText(recipe(), context());
    assert.match(text.en, /333\.0 mmol C\/L/);
    assert.match(text.es, /333\.0 mmol C\/L/);
  });

  test('states the confound that was NOT matched', () => {
    // The whole point. A methods section saying carbon was matched, without
    // saying electrons were not, reproduces the problem this tool exposes.
    const text = methodsText(recipe(), context());
    assert.match(text.en, /150% of the reference's electron equivalents/);
    assert.match(text.en, /Equal carbon is not equal energy/);
    assert.match(text.es, /150% de los equivalentes de electrones/);
  });

  test('says masses include water of hydration when a hydrate is used', () => {
    const text = methodsText(recipe(), context());
    assert.match(text.en, /water of hydration/);
    assert.match(text.en, /Sodium acetate trihydrate/);
  });

  test('uses Spanish compound names in the Spanish text', () => {
    const text = methodsText(recipe(), context());
    assert.match(text.es, /D-Glucosa \(anhidra\)/);
    assert.match(text.es, /Acetato de sodio trihidrato/);
    assert.ok(
      !text.es.includes('D-Glucose'),
      'English name leaked into the Spanish text',
    );
  });

  test('reports the counterion load that came with the salt', () => {
    const text = methodsText(recipe(), context());
    assert.match(text.en, /166\.5 mmol\/L/);
    assert.match(text.en, /not balanced/);
  });

  test('says reducing power was matched when it actually was', () => {
    // Two sources of the same gamma: nothing is left unmatched, and the
    // text must not claim a confound that is not there.
    const matched = equalise(
      compound('glucose'),
      { gPerL: 10 },
      [compound('fructose')],
      'carbon',
    );
    const text = methodsText(matched, context());
    assert.match(text.en, /Reducing power was matched/);
    assert.ok(!text.en.includes('not equal energy'));
  });

  test('cites the engine and data version', () => {
    const text = methodsText(recipe(), context());
    assert.match(text.en, /culture-budget v0\.1\.0/);
    assert.ok(text.en.includes(loadLibrary().dataHash));
  });
});

describe('Spanish written to be pasted', () => {
  const recipe = equalise(
    compound('glucose'),
    { gPerL: 10 },
    [compound('sodium-acetate-trihydrate'), compound('ethanol')],
    'mass',
  );

  test('carries its accents in the methods paragraph', () => {
    const { es } = methodsText(recipe, context());
    assert.doesNotMatch(
      es,
      /\b\w*(cion|sion)\b|\b(diseno|energia|formulas|quimicas|osmotico|contraion)\b/,
    );
  });

  test('names the compounds in Spanish in every note', () => {
    for (const warning of [
      ...recipe.warnings,
      ...recipe.portions.flatMap((p) => p.warnings),
    ]) {
      assert.doesNotMatch(warning.messageEs, /acetate|Ethanol|anhydrous/);
    }
  });

  test('reports what a mass-matched treatment delivers, not a mismatch', () => {
    const [note] = recipe.warnings;
    assert.equal(note.kind, 'unmatched');
    assert.match(note.message, /delivers \d+% of the reference's carbon/);
  });
});
