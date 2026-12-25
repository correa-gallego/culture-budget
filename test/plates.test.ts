import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  blankDrift,
  joinToLayout,
  measuredVariation,
  mergedRows,
  normalizeWell,
  parsePlateReader,
  PlateReadError,
} from '../src/core/plates.ts';
import { plateLayout } from '../src/core/design.ts';

/** A small plate, so the fixtures can be written out by hand. */
function layout() {
  return plateLayout({
    rows: 4,
    columns: 6,
    treatments: ['A', 'B'],
    replicates: 4,
    edgePolicy: 'leave-empty',
    seed: 11,
  });
}

describe('well labels', () => {
  test('A1 and A01 are the same well', () => {
    assert.equal(normalizeWell('A1'), 'A1');
    assert.equal(normalizeWell('A01'), 'A1');
    assert.equal(normalizeWell(' a 1 '), 'A1');
    assert.equal(normalizeWell('H12'), 'H12');
    assert.equal(normalizeWell('AA24'), 'AA24');
  });

  test('refuses what is not a well', () => {
    for (const bad of ['Time', '', 'A', '13', 'A0', 'A99', 'Temp(C)']) {
      assert.equal(normalizeWell(bad), null, bad);
    }
  });
});

describe('reading a plate reader file', () => {
  /** The wide shape: a time column and a column per well. */
  const wide = [
    'Time (h),A1,A2,B2,B3,C2,C3',
    '0,0.051,0.049,0.050,0.052,0.048,0.051',
    '4,0.210,0.198,0.205,0.215,0.201,0.209',
    '8,0.880,0.830,0.870,0.900,0.845,0.875',
  ].join('\n');

  test('reads the wide shape every reader exports', () => {
    const parsed = parsePlateReader(wide);
    assert.equal(parsed.shape, 'wide');
    assert.equal(parsed.delimiter, 'comma');
    assert.equal(parsed.timeLabel, 'Time (h)');
    assert.deepEqual([...parsed.times], [0, 4, 8]);
    assert.equal(parsed.wells.length, 6);
    assert.equal(parsed.readings.length, 18);
    const first = parsed.readings[0];
    assert.equal(first.well, 'A1');
    assert.equal(first.time, 0);
    assert.equal(first.value, 0.051);
  });

  test('reads tabs and semicolons, and a comma decimal mark', () => {
    const tabbed = wide.replace(/,/g, '\t');
    assert.equal(parsePlateReader(tabbed).delimiter, 'tab');
    // A European export: semicolons between fields, commas inside numbers.
    const european = [
      'Zeit;A1;A2;B2;B3',
      '0;0,051;0,049;0,050;0,052',
      '4;0,210;0,198;0,205;0,215',
    ].join('\n');
    const parsed = parsePlateReader(european);
    assert.equal(parsed.delimiter, 'semicolon');
    assert.equal(parsed.readings[0].value, 0.051);
  });

  test('reads the long shape too', () => {
    const long = [
      'Well,Time,OD600',
      'A1,0,0.051',
      'A1,4,0.210',
      'A02,0,0.049',
      'A02,4,0.198',
    ].join('\n');
    const parsed = parsePlateReader(long);
    assert.equal(parsed.shape, 'long');
    assert.deepEqual([...parsed.wells], ['A1', 'A2']);
    assert.equal(parsed.readings.length, 4);
  });

  /**
   * Readers write a block of instrument settings above the data, and
   * people paste the whole thing. Those rows have no readable time, so
   * they are skipped and said to have been skipped.
   */
  test('skips the settings block a reader writes above the data', () => {
    const messy = ['Instrument,SpectraMax', 'Protocol,growth', '', wide].join('\n');
    const parsed = parsePlateReader(messy);
    assert.equal(parsed.readings.length, 18);
    assert.ok(parsed.warnings.some((w) => w.includes('skipped')));
  });

  test('carries empty and overflow cells through as absent, not as zero', () => {
    const gappy = ['Time,A1,A2', '0,0.051,', '4,OVRFLW,0.198'].join('\n');
    const parsed = parsePlateReader(gappy);
    assert.equal(parsed.readings.length, 2);
    assert.ok(!parsed.readings.some((r) => r.value === 0));
  });

  test('says so rather than guessing when it cannot tell', () => {
    assert.throws(() => parsePlateReader('one line only'), PlateReadError);
    assert.throws(
      () => parsePlateReader('alpha,beta,gamma\n1,2,3'),
      /does not look like a plate reader file/,
    );
    assert.throws(() => parsePlateReader('Well,Time\nA1,0'), /needs a column of measurements/);
  });
});

describe('joining the file to the design', () => {
  const assigned = () =>
    layout()
      .wells.filter((w) => w.treatment !== null)
      .map((w) => w.label);

  /** A file covering exactly the plate, with a known spread. */
  function fileFor(wells: readonly string[], scatter = 0): string {
    const header = ['Time', ...wells].join(',');
    const rows = [0, 8].map((time) =>
      [
        time,
        ...wells.map((_, index) =>
          (time === 0 ? 0.05 : 0.8 + (index % 3) * scatter).toFixed(4),
        ),
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }

  test('attaches the treatment to every reading', () => {
    const map = layout();
    const join = joinToLayout(parsePlateReader(fileFor(map.wells.map((w) => w.label))), map);
    assert.equal(join.unexpected.length, 0);
    assert.equal(join.missing.length, 0);
    assert.ok(join.rows.every((row) => typeof row.isEdge === 'boolean'));
    const treated = join.rows.filter((row) => row.treatment !== null);
    assert.equal(treated.length, 8 * 2, 'eight assigned wells at two times');
  });

  /**
   * The point of the join. A reader file and a plate map agree on
   * nothing but well names, so a disagreement is the only evidence that
   * the plate read is the plate designed, and nothing downstream looks
   * for it.
   */
  test('reports a well the design never assigned', () => {
    const map = layout();
    const join = joinToLayout(parsePlateReader(fileFor(['A1', 'B2', 'H11'])), map);
    assert.deepEqual([...join.unexpected], ['H11']);
    assert.ok(join.warnings.some((w) => w.includes('not on this plate')));
  });

  test('reports a treatment whose well never arrived', () => {
    const map = layout();
    const short = assigned().slice(0, -2);
    const join = joinToLayout(parsePlateReader(fileFor(short)), map);
    assert.equal(join.missing.length, 2);
    assert.ok(join.warnings.some((w) => w.includes('absent from the')));
  });

  test('says plainly when the two agree', () => {
    const map = layout();
    const join = joinToLayout(parsePlateReader(fileFor(map.wells.map((w) => w.label))), map);
    assert.ok(
      join.warnings.some((w) => w.includes('the plate that was designed')),
      join.warnings.join(' | '),
    );
  });

  test('merges into the long shape an analysis reads', () => {
    const map = layout();
    const join = joinToLayout(parsePlateReader(fileFor(assigned())), map);
    const rows = mergedRows(join);
    assert.equal(rows.length, join.rows.length);
    assert.equal(rows[0].length, 5);
    assert.ok(rows.every((row) => row[1] !== ''));
  });
});

describe('what the plate measures about itself', () => {
  /**
   * The coefficient of variation is the one number the replicate planner
   * has to be told and cannot work out. Here it is measured, and the
   * test builds a file whose spread is known exactly so the measurement
   * can be checked rather than merely produced.
   */
  test('measures a spread that is known by construction', () => {
    const map = plateLayout({
      rows: 4,
      columns: 6,
      treatments: ['A', 'B'],
      replicates: 4,
      edgePolicy: 'leave-empty',
      seed: 5,
    });
    // Give treatment A the values 0.9, 1.0, 1.1, 1.0 and B a flat 1.0.
    const aValues = [0.9, 1.0, 1.1, 1.0];
    const perWell = new Map<string, number>();
    let a = 0;
    for (const well of map.wells) {
      if (well.treatment === 'A') perWell.set(well.label, aValues[a++]);
      else if (well.treatment === 'B') perWell.set(well.label, 1.0);
    }
    const wells = [...perWell.keys()];
    const file = [
      ['Time', ...wells].join(','),
      ['10', ...wells.map((w) => perWell.get(w))].join(','),
    ].join('\n');

    const variation = measuredVariation(joinToLayout(parsePlateReader(file), map));
    assert.equal(variation.atTime, 10);
    const forA = variation.perTreatment.find((t) => t.treatment === 'A')!;
    // mean 1.0, sample sd of (0.9, 1.0, 1.1, 1.0) is sqrt(0.02/3).
    assert.ok(Math.abs(forA.mean - 1) < 1e-12);
    assert.ok(Math.abs(forA.standardDeviation - Math.sqrt(0.02 / 3)) < 1e-12);
    assert.ok(Math.abs(forA.coefficientOfVariation - Math.sqrt(0.02 / 3)) < 1e-12);

    const forB = variation.perTreatment.find((t) => t.treatment === 'B')!;
    assert.equal(forB.coefficientOfVariation, 0);

    // Pooled over both, weighted by degrees of freedom: 3 from A, 3 from
    // B, so half of A's squared coefficient.
    assert.ok(
      Math.abs(variation.pooled! - Math.sqrt(0.02 / 3 / 2)) < 1e-12,
      `${variation.pooled}`,
    );
  });

  test('takes the last time unless told otherwise', () => {
    const map = layout();
    const wells = map.wells.filter((w) => w.treatment !== null).map((w) => w.label);
    const file = [
      ['Time', ...wells].join(','),
      ['0', ...wells.map(() => '0.05')].join(','),
      ['9', ...wells.map((_, i) => (1 + i * 0.01).toFixed(3))].join(','),
    ].join('\n');
    const join = joinToLayout(parsePlateReader(file), map);
    assert.equal(measuredVariation(join).atTime, 9);
    assert.equal(measuredVariation(join, { atTime: 0 }).atTime, 0);
    // At time zero every well is identical, so the spread is zero.
    assert.equal(measuredVariation(join, { atTime: 0 }).pooled, 0);
  });

  test('refuses to pretend a single well is a spread', () => {
    const map = plateLayout({
      rows: 4,
      columns: 6,
      treatments: ['A'],
      replicates: 1,
      edgePolicy: 'leave-empty',
      seed: 2,
    });
    const well = map.wells.find((w) => w.treatment === 'A')!.label;
    const join = joinToLayout(
      parsePlateReader(`Time,${well}\n0,0.5\n8,1.2`),
      map,
    );
    const variation = measuredVariation(join);
    assert.equal(variation.pooled, null);
    assert.ok(variation.warnings.some((w) => w.includes('needs replicates')));
  });

  test('warns when the pooled spread rests on almost nothing', () => {
    const map = plateLayout({
      rows: 4,
      columns: 6,
      treatments: ['A'],
      replicates: 2,
      edgePolicy: 'leave-empty',
      seed: 3,
    });
    const wells = map.wells.filter((w) => w.treatment !== null).map((w) => w.label);
    const join = joinToLayout(
      parsePlateReader(`Time,${wells.join(',')}\n8,1.0,1.1`),
      map,
    );
    assert.ok(
      measuredVariation(join).warnings.some((w) => w.includes('degree')),
    );
  });
});

describe('the wells with nothing in them', () => {
  function withBlanks(firstBlank: number, lastBlank: number) {
    const map = layout();
    const wells = map.wells.map((w) => w.label);
    const value = (label: string, time: number) => {
      const well = map.wells.find((w) => w.label === label)!;
      if (well.treatment === null) return time === 0 ? firstBlank : lastBlank;
      return time === 0 ? 0.05 : 0.9;
    };
    const file = [
      ['Time', ...wells].join(','),
      ['0', ...wells.map((w) => value(w, 0))].join(','),
      ['12', ...wells.map((w) => value(w, 12))].join(','),
    ].join('\n');
    return joinToLayout(parsePlateReader(file), map);
  }

  /**
   * A blank that is not constant cannot be subtracted as one, and a
   * rising blank is the evaporation the design page can only reason
   * about in the abstract. This is the only direct evidence of it the
   * project can ever have.
   */
  test('notices a blank that drifts', () => {
    const drift = blankDrift(withBlanks(0.04, 0.06))!;
    assert.ok(drift !== null);
    assert.ok(Math.abs(drift.relativeChange - 0.5) < 1e-9);
    assert.ok(drift.warnings.some((w) => w.includes('evaporation')));
    assert.ok(drift.wells > 0);
  });

  test('says a steady blank is steady', () => {
    const drift = blankDrift(withBlanks(0.04, 0.041))!;
    assert.ok(Math.abs(drift.relativeChange - 0.025) < 1e-9);
    assert.ok(drift.warnings.some((w) => w.includes('subtract as a constant')));
  });

  test('reports nothing when there are no blanks to report on', () => {
    const map = plateLayout({
      rows: 4,
      columns: 6,
      treatments: ['A', 'B'],
      replicates: 4,
      edgePolicy: 'leave-empty',
      seed: 11,
    });
    const assigned = map.wells.filter((w) => w.treatment !== null).map((w) => w.label);
    const join = joinToLayout(
      parsePlateReader(
        [`Time,${assigned.join(',')}`, `0,${assigned.map(() => '0.05').join(',')}`,
         `8,${assigned.map(() => '0.9').join(',')}`].join('\n'),
      ),
      map,
    );
    assert.equal(blankDrift(join), null);
  });
});
