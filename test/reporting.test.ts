import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_RECORD,
  MIEO,
  MIEO_ORDER,
  recordConflicts,
  reportingCoverage,
  reportingSection,
  type ReportedFactor,
} from '../src/core/reporting.ts';
import { everyDocument } from './fixtures.ts';

describe('the reporting checklist', () => {
  test('carries all nine categories of the standard', () => {
    assert.equal(MIEO_ORDER.length, 9);
    // Six required, three optional, as the standard marks them.
    const required = MIEO_ORDER.filter((c) => MIEO[c].required);
    assert.equal(required.length, 6);
    assert.deepEqual(
      MIEO_ORDER.filter((c) => !MIEO[c].required),
      ['media-properties', 'selective-agents', 'inducers'],
    );
    for (const category of MIEO_ORDER) {
      assert.ok(MIEO[category].asks.length > 0, `${category} asks for nothing`);
    }
  });

  /**
   * A checklist that printed only what it could fill would be an
   * advertisement. Every category appears whether or not anything here
   * speaks to it, and the ones that cannot be filled say what is owed.
   */
  test('lists every category, filled or not', () => {
    const section = reportingSection([]);
    assert.equal(section.kind, 'table');
    if (section.kind !== 'table') return;
    assert.equal(section.rows.length, 9);
    for (const row of section.rows) {
      assert.equal(row[2].kind === 'text' ? row[2].value : '', 'nothing here');
      assert.ok((row[3].kind === 'text' ? row[3].value : '').length > 0);
    }
  });

  /**
   * The point of `satisfies`: an answered ask stops being asked. Without
   * it the fourth column told the reader to go and record the osmolality
   * in the row that had just given them the osmolality.
   */
  test('stops asking for what was supplied', () => {
    const reported: ReportedFactor[] = [
      {
        category: 'media-properties',
        factor: 'Osmolality',
        level: '300 mOsm/L',
        satisfies: 'osmolality',
      },
    ];
    const section = reportingSection(reported);
    if (section.kind !== 'table') return assert.fail('not a table');
    const row = section.rows.find(
      (r) => r[0].kind === 'text' && r[0].value === 'Media properties',
    );
    assert.ok(row !== undefined);
    const owed = row[3].kind === 'text' ? row[3].value : '';
    assert.equal(owed, 'pH, buffer capacity');
    assert.ok(!owed.includes('osmolality'));
  });

  test('says so when a category is complete', () => {
    const section = reportingSection([
      { category: 'time', factor: 'Growth time', level: '48 h', satisfies: 'growth time' },
    ]);
    if (section.kind !== 'table') return assert.fail('not a table');
    const row = section.rows.find((r) => r[0].kind === 'text' && r[0].value === 'Time');
    assert.equal(row?.[3].kind === 'text' ? row[3].value : '', 'nothing further');
  });

  // A factor that names no ask still shows, and leaves every ask standing.
  test('reports a factor without letting it close an ask', () => {
    const section = reportingSection([
      { category: 'environment', factor: 'Incubator', level: 'shaking, 30 C' },
    ]);
    if (section.kind !== 'table') return assert.fail('not a table');
    const row = section.rows.find(
      (r) => r[0].kind === 'text' && r[0].value === 'Environment',
    );
    assert.ok((row?.[2].kind === 'text' ? row[2].value : '').includes('Incubator'));
    assert.equal(
      row?.[3].kind === 'text' ? row[3].value : '',
      'temperature, relative humidity',
    );
  });

  test('counts coverage without double counting a category', () => {
    const coverage = reportingCoverage([
      { category: 'media-components', factor: 'a', level: '1' },
      { category: 'media-components', factor: 'b', level: '2' },
      { category: 'time', factor: 'c', level: '3' },
    ]);
    assert.deepEqual(coverage, {
      covered: 2,
      total: 9,
      requiredCovered: 2,
      requiredTotal: 6,
    });
  });
});

describe('every calculator reports against the standard', () => {
  test('each document carries the checklist', () => {
    for (const document of everyDocument()) {
      const section = document.sections.find(
        (s) => s.heading === 'Reporting checklist',
      );
      assert.ok(section !== undefined, `${document.kind} has no checklist`);
      assert.equal(section.kind, 'table');
      if (section.kind === 'table') {
        assert.equal(section.rows.length, 9, document.kind);
      }
    }
  });

  /**
   * The honest headline of the whole feature: no single calculator comes
   * close to filling the standard, and the checklist has to show that
   * rather than imply otherwise. If one of them ever fills more than
   * four of the nine, it is claiming something it cannot know.
   */
  test('no calculator claims more of the standard than it can know', () => {
    for (const document of everyDocument()) {
      const section = document.sections.find(
        (s) => s.heading === 'Reporting checklist',
      );
      if (section === undefined || section.kind !== 'table') continue;
      const filled = section.rows.filter(
        (row) => (row[2].kind === 'text' ? row[2].value : '') !== 'nothing here',
      ).length;
      assert.ok(filled >= 1, `${document.kind} fills nothing`);
      assert.ok(
        filled <= 4,
        `${document.kind} claims ${filled} of 9 categories, which is more ` +
          `than a calculator can know about an experiment`,
      );
    }
  });
});

describe('two results that are not actually in conflict', () => {
  const entry = (label: string, level: string) => ({
    kind: 'test',
    title: label,
    label,
    generatedAt: '2026-12-26',
    engineVersion: '0.1.0',
    dataHash: 'x',
    reported: [
      { category: 'media-components' as const, factor: 'Glucose', level },
    ],
  });
  const pair = (a: string, b: string) => ({
    ...EMPTY_RECORD,
    entries: [entry('one', a), entry('two', b)],
  });

  // Levels were compared as strings, so the same measurement written to
  // different precision was reported as a disagreement.
  test('are not reported when only the written precision differs', () => {
    assert.equal(recordConflicts(pair('111.0 mmol/L', '111 mmol/L')).length, 0);
    assert.equal(recordConflicts(pair('111 mmol/L', '111.04 mmol/L')).length, 0);
  });

  // The important one, and the commonest pair of pages: 10.00 g/L of
  // glucose is 55.51 mmol/L exactly. The record said the carbon
  // calculator and the stock planner disagreed about glucose when they
  // agreed. Converting needs a molar mass this module has no business
  // holding, so it says it cannot compare them.
  test('are marked incomparable when the units differ', () => {
    const found = recordConflicts(pair('10.00 g/L', '55.51 mmol/L'));
    assert.equal(found.length, 1);
    assert.equal(found[0].kind, 'incomparable');
  });

  test('and a real disagreement is still a disagreement', () => {
    for (const [a, b] of [
      ['111.0 mmol/L', '222.0 mmol/L'],
      ['10.00 g/L', '10.22 g/L'],
      ['aerobic', 'anaerobic'],
    ] as const) {
      const found = recordConflicts(pair(a, b));
      assert.equal(found.length, 1, `${a} vs ${b}`);
      assert.equal(found[0].kind, 'disagreement', `${a} vs ${b}`);
    }
  });
});

describe('the counts the README and the pages state about MIEO', () => {
  /**
   * Three sentences depend on these, and all three were correct when
   * audited on 28 December 2026 against the paper itself (Hecht et al.,
   * Communications Biology 1:219, 2018). The citation in that audit was
   * the thing that was wrong: it read 1:231 in three files.
   */
  test('the standard has nine categories', () => {
    assert.equal(MIEO_ORDER.length, 9);
  });

  test('no single calculator fills more than two of them', () => {
    for (const document of everyDocument()) {
      const checklist = document.sections.find(
        (section) => section.kind === 'table' && section.heading === 'Reporting checklist',
      );
      if (checklist === undefined || checklist.kind !== 'table') continue;
      const filled = checklist.rows.filter((row) => {
        const cell = row[2];
        return cell.kind === 'text' && cell.value !== 'nothing here';
      });
      assert.ok(
        filled.length <= 2,
        `${document.kind} fills ${filled.length}: ${filled
          .map((row) => (row[0].kind === 'text' ? row[0].value : '?'))
          .join(', ')}`,
      );
    }
  });

  /**
   * The README says of the record glyph that it shows "the nine
   * categories to report, of which three results fill five". The three
   * are named in figures/glyphs.py, which raises if the categories of
   * the standard change; this checks the five.
   */
  test('three results between them fill five', () => {
    const wanted = new Map([
      ['equal-carbon-media', ['Media components', 'Media properties']],
      ['experimental-design', ['Media components', 'Container geometry']],
      ['serial-transfer', ['Time', 'Inoculum']],
    ]);
    const union = new Set<string>();
    for (const document of everyDocument()) {
      const expected = wanted.get(document.kind);
      if (expected === undefined) continue;
      const checklist = document.sections.find(
        (section) => section.kind === 'table' && section.heading === 'Reporting checklist',
      );
      assert.ok(checklist !== undefined && checklist.kind === 'table');
      const filled = checklist.rows
        .filter((row) => row[2].kind === 'text' && row[2].value !== 'nothing here')
        .map((row) => (row[0].kind === 'text' ? row[0].value : '?'));
      assert.deepEqual(filled.sort(), [...expected].sort(), document.kind);
      for (const category of filled) union.add(category);
    }
    assert.equal(wanted.size, 3, 'three results');
    assert.equal(union.size, 5, `they fill ${union.size}, not five`);
  });
});
