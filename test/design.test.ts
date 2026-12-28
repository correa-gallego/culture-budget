import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockAcrossPlates,
  MOST_PLATES,
  crossFactors,
  detectableEffect,
  dilutionPlan,
  factorialSize,
  plateLayout,
  replicatesNeeded,
  series,
  seriesFoldStep,
  standardisedEffect,
  twoSamplePower,
} from '../src/core/design.ts';

describe('concentration series', () => {
  test('a log series is evenly spaced in ratio', () => {
    const values = series({ top: 100, bottom: 1, steps: 3, mode: 'log' });
    assert.equal(values.length, 3);
    assert.ok(Math.abs(values[0] - 100) < 1e-9);
    assert.ok(Math.abs(values[1] - 10) < 1e-9);
    assert.ok(Math.abs(values[2] - 1) < 1e-9);
    assert.ok(Math.abs(seriesFoldStep({ top: 100, bottom: 1, steps: 3, mode: 'log' }) - 10) < 1e-9);
  });

  test('a linear series is evenly spaced in difference', () => {
    const values = series({ top: 10, bottom: 2, steps: 5, mode: 'linear' });
    assert.deepEqual(
      values.map((v) => Number(v.toFixed(6))),
      [10, 8, 6, 4, 2],
    );
  });

  test('an explicit zero control can be appended', () => {
    const values = series({
      top: 10,
      bottom: 1,
      steps: 2,
      mode: 'log',
      includeZero: true,
    });
    assert.deepEqual([...values], [10, 1, 0]);
  });

  test('rejects a log series through zero', () => {
    assert.throws(
      () => series({ top: 10, bottom: 0, steps: 3, mode: 'log' }),
      /greater than zero/,
    );
  });

  test('rejects an inverted or degenerate range', () => {
    assert.throws(
      () => series({ top: 1, bottom: 10, steps: 3, mode: 'log' }),
      RangeError,
    );
    assert.throws(
      () => series({ top: 10, bottom: 1, steps: 1, mode: 'log' }),
      RangeError,
    );
  });
});

describe('dilution plan', () => {
  const targets = [100, 10, 1];

  test('direct dilution takes every point from the stock', () => {
    const plan = dilutionPlan({
      stockConcentration: 100,
      targets,
      finalVolume: 1000,
      strategy: 'direct',
    });
    assert.equal(plan.length, 3);
    assert.ok(plan.every((step) => step.from === 'stock'));
    assert.ok(Math.abs(plan[1].transferVolume - 100) < 1e-9);
    assert.ok(Math.abs(plan[1].diluentVolume - 900) < 1e-9);
    assert.ok(plan.every((step) => step.warnings.length === 0));
  });

  test('serial dilution chains, and says that error accumulates', () => {
    const plan = dilutionPlan({
      stockConcentration: 100,
      targets,
      finalVolume: 1000,
      strategy: 'serial',
    });
    assert.equal(plan[0].from, 'stock');
    assert.equal(plan[1].from, 'previous');
    assert.equal(plan[2].from, 'previous');
    // Each later step takes a tenth of the previous concentration.
    assert.ok(Math.abs(plan[2].transferVolume - 100) < 1e-9);
    assert.ok(
      plan[2].warnings.some((w) => w.includes('propagates')),
      JSON.stringify(plan[2].warnings),
    );
  });

  test('flags a transfer below the pipette minimum', () => {
    const plan = dilutionPlan({
      stockConcentration: 1000,
      targets: [0.5],
      finalVolume: 1000,
      minimumPipetteVolume: 2,
      strategy: 'direct',
    });
    assert.ok(
      plan[0].warnings.some((w) => w.includes('below the')),
      JSON.stringify(plan[0].warnings),
    );
  });

  test('refuses a target above the stock', () => {
    assert.throws(
      () =>
        dilutionPlan({
          stockConcentration: 10,
          targets: [100],
          finalVolume: 1000,
          strategy: 'direct',
        }),
      /more concentrated stock/,
    );
  });
});

describe('plate layout', () => {
  const spec = {
    rows: 8,
    columns: 12,
    treatments: ['glucose', 'glycerol', 'ethanol', 'acetate'],
    replicates: 6,
    edgePolicy: 'leave-empty' as const,
    seed: 20261223,
  };

  test('the same seed reproduces the same layout', () => {
    const a = plateLayout(spec);
    const b = plateLayout(spec);
    assert.deepEqual(
      a.wells.map((w) => w.treatment),
      b.wells.map((w) => w.treatment),
    );
  });

  test('a different seed gives a different layout', () => {
    const a = plateLayout(spec);
    const b = plateLayout({ ...spec, seed: spec.seed + 1 });
    assert.notDeepEqual(
      a.wells.map((w) => w.treatment),
      b.wells.map((w) => w.treatment),
    );
  });

  test('every treatment appears exactly as many times as requested', () => {
    const layout = plateLayout(spec);
    for (const treatment of spec.treatments) {
      const count = layout.wells.filter((w) => w.treatment === treatment).length;
      assert.equal(count, spec.replicates, treatment);
    }
  });

  test('leaving the edge empty keeps samples off the outer ring', () => {
    const layout = plateLayout(spec);
    assert.equal(layout.usableWells, 60); // 6 x 10 interior of a 96-well plate
    for (const well of layout.wells) {
      if (well.isEdge) assert.equal(well.treatment, null, well.label);
    }
    assert.ok(layout.notes.some((n) => n.includes('outer ring')));
  });

  test('using the edge warns about the confound', () => {
    const layout = plateLayout({ ...spec, edgePolicy: 'use', replicates: 12 });
    assert.equal(layout.usableWells, 96);
    assert.ok(
      layout.notes.some((n) => n.includes('confounded with treatment')),
      JSON.stringify(layout.notes),
    );
  });

  test('wells carry A1-style labels', () => {
    const layout = plateLayout(spec);
    assert.equal(layout.wells[0].label, 'A1');
    assert.equal(layout.wells[11].label, 'A12');
    assert.equal(layout.wells[12].label, 'B1');
    assert.equal(layout.wells.at(-1)!.label, 'H12');
  });

  test('refuses a design that does not fit, and says why', () => {
    assert.throws(
      () => plateLayout({ ...spec, replicates: 20 }),
      /only 60 are available/,
    );
  });
});

describe('factorial size', () => {
  test('multiplies out the levels and replicates', () => {
    // 4 carbon sources x 5 concentrations x 3 strains, in triplicate.
    assert.equal(factorialSize([4, 5, 3], 3), 180);
    // Which does not fit on two 96-well plates with the edges left empty.
    assert.ok(180 > 2 * 60);
  });
});

describe('replicate planning', () => {
  /**
   * Power of the two-sided two-sample t test. The reference values were
   * produced two independent ways and agree to nine decimals: the
   * non-central t series used here, and a composite-Simpson integration
   * of P(T' <= t) = E_V[Phi(t sqrt(V/df) - delta)] over the chi-square
   * denominator. They also match the figures quoted for these standard
   * cases in the power-analysis literature to the three decimals those
   * are given to.
   */
  test('reproduces the standard power values', () => {
    const cases: [number, number, number][] = [
      [10, 1.0, 0.562006647],
      [64, 0.5, 0.801459558],
      [3, 1.0, 0.158790870],
      [20, 0.8, 0.693404197],
      [5, 2.0, 0.790542378],
    ];
    for (const [replicates, standardisedEffect, want] of cases) {
      const got = twoSamplePower({ replicates, standardisedEffect });
      assert.ok(
        Math.abs(got - want) < 1e-8,
        `n = ${replicates}, d = ${standardisedEffect}: got ${got}, want ${want}`,
      );
    }
  });

  // With no effect the test rejects at exactly its significance level.
  test('falls to alpha when there is no effect', () => {
    for (const alpha of [0.01, 0.05, 0.1]) {
      assert.ok(
        Math.abs(twoSamplePower({ replicates: 8, standardisedEffect: 0, alpha }) - alpha) <
          1e-12,
      );
    }
  });

  test('rises with replicates and with the effect', () => {
    let previous = 0;
    for (let n = 2; n <= 40; n += 1) {
      const power = twoSamplePower({ replicates: n, standardisedEffect: 0.7 });
      assert.ok(power > previous, `not rising at n = ${n}`);
      previous = power;
    }
    previous = 0;
    for (let d = 0; d <= 3; d += 0.1) {
      const power = twoSamplePower({ replicates: 6, standardisedEffect: d });
      assert.ok(power >= previous - 1e-15, `not rising at d = ${d}`);
      previous = power;
    }
  });

  test('refuses a single replicate', () => {
    assert.throws(
      () => twoSamplePower({ replicates: 1, standardisedEffect: 1 }),
      RangeError,
    );
  });

  /**
   * The standardised effect is a ratio of two quantities expressed in the
   * same units, so it must not depend on the scale at all. Doubling both
   * the difference and the spread leaves it alone.
   */
  test('the standardised effect is scale free', () => {
    assert.equal(standardisedEffect(0.2, 0.1), 2);
    assert.equal(standardisedEffect(-0.2, 0.1), 2);
    assert.equal(standardisedEffect(0.4, 0.2), standardisedEffect(0.2, 0.1));
    assert.throws(() => standardisedEffect(0.2, 0), RangeError);
  });

  /**
   * The point of the whole section, in one assertion: triplicate against a
   * 10% coefficient of variation cannot see a 20% difference. Checked both
   * ways round, since the two functions are inverses of each other and are
   * computed by different searches.
   */
  test('says what triplicate actually buys', () => {
    const plan = replicatesNeeded({ effect: 0.2, coefficientOfVariation: 0.1 });
    assert.ok(plan.replicates !== null);
    assert.ok(
      plan.replicates! > 3,
      `triplicate should not suffice, got ${plan.replicates}`,
    );
    assert.ok(plan.achievedPower >= 0.8);
    assert.ok(plan.powerBelow < 0.8);

    const smallest = detectableEffect({ replicates: 3, coefficientOfVariation: 0.1 });
    assert.ok(
      smallest > 0.2,
      `with three replicates the detectable difference should exceed 20%, got ${
        (smallest * 100).toFixed(1)
      }%`,
    );
    // The two functions have to agree: at the detectable effect, the plan
    // should come back with exactly those replicates.
    const back = replicatesNeeded({
      effect: smallest,
      coefficientOfVariation: 0.1,
    });
    assert.equal(back.replicates, 3);
  });

  /**
   * Lehr's rule, n = 16/d^2 per group for 80% power at 5%, is the
   * approximation a reviewer will check against. It should land within a
   * replicate or two of the exact answer over the range it was proposed
   * for, and the exact answer should be the larger of the two, since the
   * rule drops the term that accounts for estimating the variance.
   */
  test('brackets Lehr\u2019s rule of thumb', () => {
    for (const d of [0.5, 0.8, 1.0, 1.5]) {
      const plan = replicatesNeeded({ effect: d * 0.1, coefficientOfVariation: 0.1 });
      const lehr = plan.lehrApproximation;
      assert.ok(Math.abs(lehr - 16 / (d * d)) < 1e-9);
      assert.ok(
        plan.replicates! >= Math.floor(lehr) - 1 && plan.replicates! <= Math.ceil(lehr) + 2,
        `d = ${d}: exact ${plan.replicates}, Lehr ${lehr.toFixed(1)}`,
      );
    }
  });

  test('splits the significance level between comparisons', () => {
    const one = replicatesNeeded({ effect: 0.3, coefficientOfVariation: 0.12 });
    const five = replicatesNeeded({
      effect: 0.3,
      coefficientOfVariation: 0.12,
      comparisons: 5,
    });
    assert.equal(five.alphaPerComparison, 0.01);
    assert.ok(five.replicates! > one.replicates!);
    assert.ok(five.warnings.some((w) => w.includes('Dunnett')));
  });

  test('gives up rather than returning a useless number', () => {
    const plan = replicatesNeeded({
      effect: 0.01,
      coefficientOfVariation: 0.5,
      limit: 50,
    });
    assert.equal(plan.replicates, null);
    assert.ok(plan.warnings.some((w) => w.includes('not an experiment')));
  });

  test('refuses an effect of zero', () => {
    assert.throws(
      () => replicatesNeeded({ effect: 0, coefficientOfVariation: 0.1 }),
      RangeError,
    );
  });

  // Every plan says out loud that it rests on the spread it was given.
  test('always names the assumption it rests on', () => {
    const plan = replicatesNeeded({ effect: 0.25, coefficientOfVariation: 0.08 });
    assert.ok(plan.warnings.some((w) => w.includes('coefficient of variation')));
    assert.ok(plan.warnings.some((w) => w.includes('two-sided t test')));
  });
});

describe('crossing factors and blocking across plates', () => {
  test('a cross is every combination, in order', () => {
    const treatments = crossFactors([
      { name: 'Carbon', levels: ['Glucose', 'Glycerol', 'Acetate'] },
      { name: 'Temperature', levels: ['25 C', '37 C'] },
    ]);
    assert.equal(treatments.length, 6);
    assert.equal(treatments[0].label, 'Glucose, 25 C');
    assert.equal(treatments[5].label, 'Acetate, 37 C');
    assert.deepEqual(treatments[3].levels, {
      Carbon: 'Glycerol',
      Temperature: '37 C',
    });
    // Every level of every factor appears the same number of times.
    for (const level of ['Glucose', 'Glycerol', 'Acetate']) {
      assert.equal(
        treatments.filter((t) => t.levels.Carbon === level).length,
        2,
      );
    }
  });

  // One factor is a plain list of treatments, with no special case.
  test('one factor gives back its own levels', () => {
    const treatments = crossFactors([
      { name: 'Carbon', levels: ['Glucose', 'Glycerol'] },
    ]);
    assert.deepEqual(treatments.map((t) => t.label), ['Glucose', 'Glycerol']);
  });

  test('the size matches the count', () => {
    const factors = [
      { name: 'a', levels: ['1', '2', '3'] },
      { name: 'b', levels: ['x', 'y'] },
      { name: 'c', levels: ['p', 'q', 'r', 's'] },
    ];
    assert.equal(crossFactors(factors).length, 3 * 2 * 4);
    assert.equal(
      factorialSize(factors.map((f) => f.levels.length), 5),
      3 * 2 * 4 * 5,
    );
  });

  test('refuses a factor with no levels', () => {
    assert.throws(() => crossFactors([{ name: 'a', levels: [] }]), RangeError);
    assert.deepEqual(crossFactors([]), []);
  });

  /**
   * The statistical point of the whole function: when a design outgrows
   * one plate, every plate must still carry every treatment, or the
   * difference between treatments and the difference between plates are
   * the same number.
   */
  test('every plate carries every treatment', () => {
    const treatments = Array.from({ length: 20 }, (_, i) => `T${i + 1}`);
    const design = blockAcrossPlates({
      rows: 8,
      columns: 12,
      treatments,
      replicates: 4,
      edgePolicy: 'fill-with-water',
      seed: 1,
    });
    assert.equal(design.verdict, 'complete-block');
    assert.ok(design.plates.length > 1);
    for (const [index, plate] of design.plates.entries()) {
      const present = new Set(
        plate.wells.map((well) => well.treatment).filter((t) => t !== null),
      );
      assert.equal(
        present.size,
        treatments.length,
        `plate ${index + 1} is missing treatments`,
      );
    }
    // And the replicates add up to what was asked for.
    const total = design.plates.flatMap((plate) =>
      plate.wells.filter((well) => well.treatment === 'T1'),
    ).length;
    assert.equal(total, 4);
  });

  test('stays on one plate when it fits, and says so', () => {
    const design = blockAcrossPlates({
      rows: 8,
      columns: 12,
      treatments: ['a', 'b', 'c', 'd', 'e'],
      replicates: 6,
      edgePolicy: 'fill-with-water',
      seed: 1,
    });
    assert.equal(design.verdict, 'single-plate');
    assert.equal(design.plates.length, 1);
    assert.ok(design.notes.some((n) => n.includes('no plate effect')));
  });

  test('each plate gets its own reproducible seed', () => {
    const spec = {
      rows: 8,
      columns: 12,
      treatments: Array.from({ length: 20 }, (_, i) => `T${i + 1}`),
      replicates: 4,
      edgePolicy: 'fill-with-water' as const,
      seed: 7,
    };
    const first = blockAcrossPlates(spec);
    const again = blockAcrossPlates(spec);
    assert.deepEqual(
      first.plates.map((p) => p.wells.map((w) => w.treatment)),
      again.plates.map((p) => p.wells.map((w) => w.treatment)),
    );
    // Different plates are different shuffles, not the same one twice.
    assert.notDeepEqual(
      first.plates[0].wells.map((w) => w.treatment),
      first.plates[1].wells.map((w) => w.treatment),
    );
    assert.deepEqual(
      first.plates.map((p) => p.seed),
      [7, 8],
    );
  });

  /**
   * When one replicate does not fit on a plate there is no blocked
   * design, and the function refuses rather than returning a layout
   * that looks fine and is confounded.
   */
  test('refuses a design that cannot be blocked at all', () => {
    assert.throws(
      () =>
        blockAcrossPlates({
          rows: 8,
          columns: 12,
          treatments: Array.from({ length: 61 }, (_, i) => `T${i + 1}`),
          replicates: 2,
          edgePolicy: 'fill-with-water',
          seed: 1,
        }),
      /has to fit on a plate/,
    );
  });

  test('says when the last plate is short', () => {
    const design = blockAcrossPlates({
      rows: 8,
      columns: 12,
      treatments: Array.from({ length: 20 }, (_, i) => `T${i + 1}`),
      replicates: 5,
      edgePolicy: 'fill-with-water',
      seed: 1,
    });
    // 60 usable, 3 replicates per plate, 5 asked for: 3 + 2.
    assert.equal(design.replicatesPerPlate, 3);
    assert.equal(design.plates.length, 2);
    assert.ok(design.notes.some((n) => n.includes('not quite balanced')));
  });
});

describe('a replicate count that would exhaust memory', () => {
  const spec = {
    rows: 8,
    columns: 12,
    treatments: ['a', 'b', 'c', 'd'],
    edgePolicy: 'fill-with-water' as const,
    seed: 1,
  };

  test('is refused rather than built', () => {
    // Before this guard the function accepted any positive integer and
    // materialized one plate object per plate, so a slip of the keyboard
    // asked for millions of plates and exhausted the heap instead of
    // returning. A core function must not be a memory bomb for a caller
    // with no interface to protect it.
    assert.throws(
      () => blockAcrossPlates({ ...spec, replicates: 1_000_000_000 }),
      /past the 1000 this will build/,
    );
  });

  test('builds the largest design it accepts', () => {
    // The limit has to be reachable, or it is a number nobody tested. One
    // plate under it must still come back whole.
    const perPlate = Math.floor(60 / spec.treatments.length);
    const design = blockAcrossPlates({
      ...spec,
      replicates: perPlate * (MOST_PLATES - 1),
    });
    assert.equal(design.plates.length, MOST_PLATES - 1);
    assert.equal(design.verdict, 'complete-block');
  });

  test('still refuses one plate past it', () => {
    const perPlate = Math.floor(60 / spec.treatments.length);
    assert.throws(
      () =>
        blockAcrossPlates({ ...spec, replicates: perPlate * MOST_PLATES + 1 }),
      RangeError,
    );
  });
});

describe('the table docs/theory/06-replicates.md prints', () => {
  /**
   * "The table is not stored anywhere. It is computed by the engine,"
   * says that document, and this is what makes the sentence true. Every
   * cell is the smallest difference detectable between two groups at 80%
   * power and alpha 0.05, as a percentage of the control mean. All
   * twenty were correct when audited on 28 December 2026; they are
   * pinned so that they stay that way.
   */
  const REPLICATES = [3, 4, 6, 8, 12] as const;
  const ROWS: ReadonlyArray<readonly [number, readonly number[]]> = [
    [0.05, [15, 12, 9, 8, 6]],
    [0.1, [31, 24, 18, 15, 12]],
    [0.15, [46, 36, 27, 23, 18]],
    [0.2, [61, 48, 36, 30, 24]],
  ];

  for (const [cv, expected] of ROWS) {
    test(`a CV of ${100 * cv}% gives ${expected.join(', ')}%`, () => {
      REPLICATES.forEach((replicates, index) => {
        const effect =
          100 * detectableEffect({ replicates, coefficientOfVariation: cv });
        assert.ok(
          Math.abs(Math.round(effect) - expected[index]) <= 0,
          `n=${replicates}: ${effect.toFixed(1)}% rounds to ` +
            `${Math.round(effect)}, not ${expected[index]}`,
        );
      });
    });
  }

  test('triplicate at a 10% CV cannot see a 20% difference', () => {
    const detectable = detectableEffect({
      replicates: 3,
      coefficientOfVariation: 0.1,
    });
    assert.ok(detectable > 0.2, `${detectable} should exceed 0.20`);
    // Which is the sentence the landscape document quotes: triplicate
    // against a 10% CV detects a 31% difference and nothing smaller.
    assert.ok(Math.abs(100 * detectable - 31) < 0.5, `${100 * detectable}`);
  });

  test('a 10% difference at a 10% CV takes 17 replicates', () => {
    const plan = replicatesNeeded({ effect: 0.1, coefficientOfVariation: 0.1 });
    assert.equal(plan.replicates, 17);
  });

  test('the measured-CV sentence on the design page holds', () => {
    // "your own plate scattered by 5.7%, against the 10% you entered, so
    // this design needs 3 replicates rather than 6", quoted in both
    // docs/landscape.md and docs/theory/08-reading-the-plate.md. The
    // difference being detected is the 18% that six replicates buy at a
    // 10% CV, which is the row above.
    const entered = replicatesNeeded({ effect: 0.18, coefficientOfVariation: 0.1 });
    const measured = replicatesNeeded({ effect: 0.18, coefficientOfVariation: 0.057 });
    assert.equal(entered.replicates, 6);
    assert.equal(measured.replicates, 3);
  });
});
