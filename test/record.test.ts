import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_RECORD,
  recordConflicts,
  recordFactors,
  recordIsConsistent,
  reportingCoverage,
  type ExperimentRecord,
  type RecordEntry,
} from '../src/core/reporting.ts';
import { everyDocument } from './fixtures.ts';

const entry = (
  kind: string,
  reported: RecordEntry['reported'],
  overrides: Partial<RecordEntry> = {},
): RecordEntry => ({
  kind,
  title: kind,
  generatedAt: '2026-12-24T00:00:00.000Z',
  engineVersion: '0.1.0',
  dataHash: 'abc123',
  reported,
  ...overrides,
});

const record = (...entries: RecordEntry[]): ExperimentRecord => ({
  version: 1,
  entries,
});

describe('the cumulative record', () => {
  test('an empty record has nothing and claims nothing', () => {
    assert.equal(recordFactors(EMPTY_RECORD).length, 0);
    assert.equal(recordConflicts(EMPTY_RECORD).length, 0);
    assert.equal(reportingCoverage(recordFactors(EMPTY_RECORD)).covered, 0);
    assert.ok(recordIsConsistent(EMPTY_RECORD).consistent);
  });

  /**
   * The whole point of the page. No single calculator fills the
   * media-properties category, because pH and buffer capacity come from
   * one and osmolality from another. Together they complete it.
   */
  test('fills a category that no single result can', () => {
    const gathered = record(
      entry('equal-carbon-media', [
        {
          category: 'media-properties',
          factor: 'Osmolality',
          level: '666 mOsm/L',
          satisfies: 'osmolality',
        },
      ]),
      entry('buffer', [
        {
          category: 'media-properties',
          factor: 'Target pH',
          level: '6.40',
          satisfies: 'pH',
        },
        {
          category: 'media-properties',
          factor: 'Buffer capacity',
          level: '18.6 mmol/L per pH unit',
          satisfies: 'buffer capacity',
        },
      ]),
    );
    const factors = recordFactors(gathered);
    assert.equal(factors.length, 3);
    const answered = new Set(factors.map((f) => f.satisfies));
    assert.deepEqual([...answered].sort(), ['buffer capacity', 'osmolality', 'pH']);
  });

  test('counts a category once however many results touch it', () => {
    const gathered = record(
      entry('a', [{ category: 'media-components', factor: 'Glucose', level: '10 g/L' }]),
      entry('b', [{ category: 'media-components', factor: 'Glycerol', level: '10 g/L' }]),
    );
    const coverage = reportingCoverage(recordFactors(gathered));
    assert.equal(coverage.covered, 1);
    assert.equal(coverage.requiredCovered, 1);
    assert.equal(recordFactors(gathered).length, 2);
  });

  /**
   * The one thing only a record can tell you. If two results in the same
   * experiment give different values for the same quantity, one of them
   * is not the experiment that was run, and no single page would notice.
   */
  test('finds where two results disagree about the same factor', () => {
    const gathered = record(
      entry('carbon', [
        { category: 'media-components', factor: 'Glycerol', level: '10.22 g/L' },
      ], { label: 'the recipe' }),
      entry('stocks', [
        { category: 'media-components', factor: 'Glycerol', level: '9.10 g/L' },
      ], { label: 'the batch' }),
    );
    const conflicts = recordConflicts(gathered);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].factor, 'Glycerol');
    assert.deepEqual(conflicts[0].levels, [
      { from: 'the recipe', level: '10.22 g/L' },
      { from: 'the batch', level: '9.10 g/L' },
    ]);
    // The later value is the one that stands, since it is the one kept last.
    assert.equal(
      recordFactors(gathered).find((f) => f.factor === 'Glycerol')?.level,
      '9.10 g/L',
    );
  });

  test('says nothing when two results agree', () => {
    const gathered = record(
      entry('a', [{ category: 'media-components', factor: 'Glucose', level: '10 g/L' }]),
      entry('b', [{ category: 'media-components', factor: 'Glucose', level: '10 g/L' }]),
    );
    assert.equal(recordConflicts(gathered).length, 0);
    assert.equal(recordFactors(gathered).length, 1);
  });

  /**
   * Results computed from two different data bundles are two
   * experiments. A record that mixed them silently would be worse than
   * no record at all, since it would look like evidence.
   */
  test('notices results from different states of the project', () => {
    const mixed = record(
      entry('a', [], { dataHash: 'aaa' }),
      entry('b', [], { dataHash: 'bbb' }),
    );
    const consistency = recordIsConsistent(mixed);
    assert.equal(consistency.consistent, false);
    assert.deepEqual([...consistency.dataHashes].sort(), ['aaa', 'bbb']);

    const versioned = record(
      entry('a', [], { engineVersion: '0.1.0' }),
      entry('b', [], { engineVersion: '0.2.0' }),
    );
    assert.equal(recordIsConsistent(versioned).consistent, false);

    const clean = record(entry('a', []), entry('b', []));
    assert.ok(recordIsConsistent(clean).consistent);
  });

  /**
   * The record is built from what the documents carry, so it is only as
   * good as that. Every calculator must contribute something, or it can
   * never help fill the checklist.
   */
  test('every calculator contributes something to a record', () => {
    for (const document of everyDocument()) {
      assert.ok(
        (document.reported ?? []).length > 0,
        `${document.kind} carries nothing for the record`,
      );
      for (const factor of document.reported ?? []) {
        assert.ok(factor.factor.length > 0, `${document.kind}: nameless factor`);
        assert.ok(factor.level.length > 0, `${document.kind}: ${factor.factor} has no value`);
      }
    }
  });

  /**
   * Gathering every calculator still leaves the standard unfinished, and
   * the record must not pretend otherwise. Four of the six required
   * categories are things no calculator can know.
   */
  test('even everything together does not complete the standard', () => {
    const gathered = record(
      ...everyDocument().map((d) => entry(d.kind, d.reported ?? [])),
    );
    const coverage = reportingCoverage(recordFactors(gathered));
    assert.ok(coverage.covered >= 4, `only ${coverage.covered} categories`);
    assert.ok(
      coverage.requiredCovered < coverage.requiredTotal,
      'the suite should not be able to claim every required category',
    );
  });
});
