import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCalibration,
  calibrateOpticalDensity,
  evaluatePolynomial,
  mostProbableNumber,
  plateCount,
  poissonInterval,
  type CalibrationPoint,
  type MpnLevel,
} from '../src/core/counting.ts';

describe('exact Poisson intervals', () => {
  test('reproduce the published table', () => {
    // Standard exact (Garwood) 95% limits. These are tabulated in every
    // statistics-of-counting reference; reproducing them from first
    // principles checks the CDF and the inversion together.
    const published: [number, number, number][] = [
      [0, 0, 3.689],
      [1, 0.0253, 5.572],
      [5, 1.623, 11.668],
      [10, 4.795, 18.39],
      [50, 37.11, 65.92],
      [100, 81.36, 121.63],
    ];
    for (const [count, low, high] of published) {
      const interval = poissonInterval(count);
      assert.ok(Math.abs(interval.low - low) < 0.01, `n=${count} low ${interval.low}`);
      assert.ok(Math.abs(interval.high - high) < 0.01, `n=${count} high ${interval.high}`);
    }
  });

  test('zero colonies gives an upper bound, not zero', () => {
    // "No colonies" is not "no cells", and -ln(0.025) is where that bound
    // sits for a one-sided reading of the two-sided interval.
    const interval = poissonInterval(0);
    assert.equal(interval.low, 0);
    assert.ok(Math.abs(interval.high - 3.689) < 0.01, `${interval.high}`);
  });

  test('relative precision improves as the square root of the count', () => {
    const narrow = poissonInterval(400);
    const wide = poissonInterval(100);
    const narrowRelative = (narrow.high - narrow.low) / 400;
    const wideRelative = (wide.high - wide.low) / 100;
    // Four times the count, half the relative width.
    assert.ok(Math.abs(wideRelative / narrowRelative - 2) < 0.05);
  });

  test('rejects a non-integer count', () => {
    assert.throws(() => poissonInterval(12.5), RangeError);
    assert.throws(() => poissonInterval(-1), RangeError);
  });
});

describe('plate counts', () => {
  test('scale by dilution and volume', () => {
    const result = plateCount({
      colonies: 50,
      volumeMl: 0.1,
      dilutionFactor: 1e4,
    });
    assert.equal(result.cfuPerMl, 5e6);
    assert.ok(Math.abs(result.interval.low - 3.711e6) < 1e4);
    assert.ok(Math.abs(result.interval.high - 6.592e6) < 1e4);
  });

  test('relative precision depends only on the colonies counted', () => {
    // Diluting further moves the estimate but buys no precision. This is
    // the point people miss when they report a CFU/mL to four figures.
    const a = plateCount({ colonies: 50, volumeMl: 0.1, dilutionFactor: 1e4 });
    const b = plateCount({ colonies: 50, volumeMl: 1, dilutionFactor: 1e7 });
    assert.ok(Math.abs(a.relativePrecision - b.relativePrecision) < 1e-12);
    assert.notEqual(a.cfuPerMl, b.cfuPerMl);
  });

  test('a 50-colony plate is only good to about 30%', () => {
    const result = plateCount({
      colonies: 50,
      volumeMl: 0.1,
      dilutionFactor: 1e4,
    });
    assert.ok(result.relativePrecision > 0.25 && result.relativePrecision < 0.32);
  });

  // The countable range is a convention, and the standards bodies publish
  // three different ones. The warnings have to say which standard a count
  // falls outside of rather than assert a single range.
  test('places a count against the standards that disagree', () => {
    const veryLow = plateCount({ colonies: 7, volumeMl: 0.1, dilutionFactor: 10 });
    assert.ok(veryLow.warnings.some((w) => w.includes('below every published')));

    // 20 is countable by ISO 4833 and the current FDA manual, and below
    // the APHA, AOAC and USDA ranges.
    const between = plateCount({ colonies: 20, volumeMl: 0.1, dilutionFactor: 10 });
    assert.ok(between.warnings.some((w) => w.includes('ISO 4833')));
    assert.ok(between.warnings.some((w) => w.includes('standards disagree')));

    // 275 is over the APHA limit of 250 and inside everyone else's 300.
    const busy = plateCount({ colonies: 275, volumeMl: 0.1, dilutionFactor: 10 });
    assert.ok(busy.warnings.some((w) => w.includes("APHA compendium's upper limit")));

    const crowded = plateCount({
      colonies: 400,
      volumeMl: 0.1,
      dilutionFactor: 10,
    });
    assert.ok(crowded.warnings.some((w) => w.includes('under-count')));
    assert.ok(crowded.warnings.some((w) => w.includes('every published')));
  });

  // A count comfortably inside all three ranges should say nothing at all.
  test('says nothing about the range when the count is inside all of them', () => {
    const fine = plateCount({ colonies: 120, volumeMl: 0.1, dilutionFactor: 1e4 });
    assert.equal(fine.warnings.length, 0);
  });

  test('zero colonies reports a limit of detection', () => {
    const result = plateCount({
      colonies: 0,
      volumeMl: 0.1,
      dilutionFactor: 100,
    });
    assert.equal(result.cfuPerMl, 0);
    assert.ok(result.interval.high > 0);
    assert.ok(
      result.warnings.some((w) => w.includes('not zero cells')),
      result.warnings.join(' | '),
    );
  });
});

describe('most probable number', () => {
  /** The classic 3-tube series: 10 mL, 1 mL and 0.1 mL. */
  function series(pattern: readonly [number, number, number]): MpnLevel[] {
    return [10, 1, 0.1].map((volumeMl, index) => ({
      volumeMl,
      tubes: 3,
      positive: pattern[index],
    }));
  }

  test('reproduces the published three-tube table', () => {
    // Solving the likelihood equation directly must reproduce the table
    // everyone reads MPN off. Agreement to better than 1% is as close as
    // the table's own rounding allows -- it is published to two figures.
    const published: [[number, number, number], number][] = [
      [[1, 0, 0], 3.6],
      [[2, 0, 0], 9.2],
      [[3, 0, 0], 23],
      [[3, 1, 0], 43],
      [[3, 2, 0], 93],
      [[3, 2, 1], 150],
      [[3, 3, 1], 460],
      [[3, 3, 2], 1100],
    ];
    for (const [pattern, expected] of published) {
      const result = mostProbableNumber(series(pattern));
      const per100mL = result.perMl! * 100;
      const relative = Math.abs(per100mL - expected) / expected;
      assert.ok(
        relative < 0.01,
        `${pattern.join('-')}: ${per100mL.toFixed(1)} vs ${expected}`,
      );
    }
  });

  test('all tubes negative gives an upper bound from the total volume', () => {
    // 3 x 10 + 3 x 1 + 3 x 0.1 = 33.3 mL tested, so the 95% bound is
    // -ln(0.05)/33.3 = 0.0900 per mL. Using the largest single tube instead
    // would give 0.300, more than three times too high: nine tubes beat one.
    const result = mostProbableNumber(series([0, 0, 0]));
    assert.equal(result.perMl, null);
    assert.ok(
      Math.abs(result.interval!.high - 0.08996) < 1e-4,
      `${result.interval!.high}`,
    );
    assert.ok(result.warnings[0].includes('upper bound'));
  });

  test('all tubes positive gives a lower bound from the whole series', () => {
    // Solves prod (1 - e^(-lambda v))^3 = 0.05 across all three levels,
    // giving 4.651 per mL. Taking only the smallest tube would give 29.96.
    const result = mostProbableNumber(series([3, 3, 3]));
    assert.equal(result.perMl, null);
    assert.ok(
      Math.abs(result.interval!.low - 4.6514) < 1e-3,
      `${result.interval!.low}`,
    );
    assert.equal(result.interval!.high, Number.POSITIVE_INFINITY);
  });

  test('the estimate sits inside its own interval', () => {
    for (const pattern of [
      [1, 0, 0],
      [3, 1, 0],
      [3, 2, 1],
    ] as [number, number, number][]) {
      const result = mostProbableNumber(series(pattern));
      assert.ok(result.interval!.low < result.perMl!);
      assert.ok(result.perMl! < result.interval!.high);
    }
  });

  test('flags a pattern that cannot have come from a dilution series', () => {
    // 0-3-0: every 10 mL tube negative while every 1 mL tube is positive.
    // That is a pipetting error, not an unusual sample, and saying so is
    // more useful than returning a confident number.
    const result = mostProbableNumber([
      { volumeMl: 10, tubes: 3, positive: 0 },
      { volumeMl: 1, tubes: 3, positive: 3 },
      { volumeMl: 0.1, tubes: 3, positive: 0 },
    ]);
    assert.ok(result.patternProbability! < 0.01);
    assert.ok(
      result.warnings.some((w) => w.includes('pipetting or reading')),
      result.warnings.join(' | '),
    );
  });

  test('always says the interval is approximate', () => {
    const result = mostProbableNumber(series([3, 2, 1]));
    assert.ok(
      result.warnings.some((w) => w.includes('asymptotic log-normal')),
      result.warnings.join(' | '),
    );
    assert.ok(result.warnings.some((w) => w.includes('factor of about three')));
  });

  test('handles a series the published tables do not cover', () => {
    // Five tubes at two levels: no table, same equation.
    const result = mostProbableNumber([
      { volumeMl: 1, tubes: 5, positive: 3 },
      { volumeMl: 0.1, tubes: 5, positive: 1 },
    ]);
    assert.ok(result.perMl! > 0 && Number.isFinite(result.perMl!));
    assert.ok(result.interval!.low < result.perMl!);
  });

  test('rejects impossible input', () => {
    assert.throws(() => mostProbableNumber([]), RangeError);
    assert.throws(
      () => mostProbableNumber([{ volumeMl: 1, tubes: 3, positive: 4 }]),
      RangeError,
    );
    assert.throws(
      () => mostProbableNumber([{ volumeMl: 0, tubes: 3, positive: 1 }]),
      RangeError,
    );
  });
});

describe('optical density calibration', () => {
  /** Points from a curve that bends, as a real OD series does. */
  function points(): CalibrationPoint[] {
    return [0.05, 0.1, 0.2, 0.4, 0.8].map((opticalDensity) => ({
      opticalDensity,
      value: 8e8 * opticalDensity * (1 - 0.25 * opticalDensity),
    }));
  }

  test('a quadratic recovers a quadratic exactly', () => {
    const fit = calibrateOpticalDensity(points(), 'quadratic');
    assert.ok(fit.rSquared > 0.9999, `${fit.rSquared}`);
    // The generating curve is 8e8*x - 2e8*x^2.
    assert.ok(Math.abs(fit.coefficients[1] - 8e8) < 1e6);
    assert.ok(Math.abs(fit.coefficients[2] + 2e8) < 1e6);
  });

  test('a straight line through a bending curve is visibly worse', () => {
    const linear = calibrateOpticalDensity(points(), 'linear');
    const quadratic = calibrateOpticalDensity(points(), 'quadratic');
    assert.ok(linear.rSquared < quadratic.rSquared);
    assert.ok(
      linear.warnings.some((w) => w.includes('systematically under-reads')),
      linear.warnings.join(' | '),
    );
  });

  test('warns that forcing the origin hides a blank error', () => {
    const fit = calibrateOpticalDensity(points(), 'linear-through-origin');
    assert.equal(fit.coefficients[0], 0);
    assert.ok(
      fit.warnings.some((w) => w.includes('residual blank offset')),
      fit.warnings.join(' | '),
    );
  });

  test('refuses to extrapolate silently', () => {
    const fit = calibrateOpticalDensity(points(), 'quadratic');
    const inside = applyCalibration(fit, 0.3);
    assert.equal(inside.extrapolated, false);
    assert.deepEqual(inside.warnings, []);

    const outside = applyCalibration(fit, 2.5);
    assert.equal(outside.extrapolated, true);
    assert.ok(
      outside.warnings.some((w) => w.includes('turn back on itself')),
      outside.warnings.join(' | '),
    );
  });

  test('needs enough points for the model', () => {
    assert.throws(
      () => calibrateOpticalDensity(points().slice(0, 2), 'quadratic'),
      /at least 3 points/,
    );
  });

  test('refuses degenerate points rather than returning nonsense', () => {
    assert.throws(
      () =>
        calibrateOpticalDensity(
          [
            { opticalDensity: 0.2, value: 1 },
            { opticalDensity: 0.2, value: 2 },
            { opticalDensity: 0.2, value: 3 },
          ],
          'linear',
        ),
      /degenerate/,
    );
  });

  test('evaluates polynomials consistently with the fit', () => {
    const fit = calibrateOpticalDensity(points(), 'quadratic');
    for (const point of points()) {
      const applied = applyCalibration(fit, point.opticalDensity).value;
      const direct = evaluatePolynomial(fit.coefficients, point.opticalDensity);
      assert.equal(applied, direct);
      assert.ok(Math.abs(applied - point.value) / point.value < 0.001);
    }
  });
});

describe('the Poisson interval at counts nobody expected', () => {
  /**
   * The bug this pins: the distribution function underflowed above
   * lambda = 745 and returned zero, so every interval endpoint for a
   * count above about 690 was clamped to 745.13. At a thousand colonies
   * the reported interval was [745.13, 745.13], which does not contain
   * the estimate it belongs to.
   *
   * Plates with a thousand colonies are counted. The module warns about
   * them, which is right, but a warning is not a licence to return a
   * wrong number.
   */
  test('always contains the count it belongs to', () => {
    for (const count of [1, 5, 50, 250, 500, 690, 700, 745, 746, 1000, 5000, 50000]) {
      const interval = poissonInterval(count);
      assert.ok(
        interval.low <= count && count <= interval.high,
        `the interval for ${count} is [${interval.low}, ${interval.high}]`,
      );
      assert.ok(interval.low < interval.high, `degenerate interval at ${count}`);
    }
  });

  // Nothing is clamped: the limits keep growing with the count.
  test('keeps growing past the old ceiling of 745', () => {
    let previousLow = 0;
    let previousHigh = 0;
    for (const count of [600, 700, 800, 1000, 2000, 10000]) {
      const interval = poissonInterval(count);
      assert.ok(interval.low > previousLow, `low stalled at ${count}`);
      assert.ok(interval.high > previousHigh, `high stalled at ${count}`);
      previousLow = interval.low;
      previousHigh = interval.high;
    }
  });

  /**
   * At a large count the exact interval approaches the normal one,
   * count +/- 1.96 sqrt(count). Asserting a tolerance would only say
   * that the two are close; asserting the RATE says the exact interval
   * is converging on the right thing, which is an independent check on
   * the whole chain rather than a restatement of it.
   *
   * The Edgeworth correction to a Poisson interval is of order
   * 1/sqrt(count), so each tenfold rise in the count should shrink the
   * relative discrepancy by about sqrt(10).
   */
  test('converges on the normal approximation at the expected rate', () => {
    const discrepancies = [1000, 10000, 100000].map((count) => {
      const interval = poissonInterval(count);
      const halfWidth = 1.959963984540054 * Math.sqrt(count);
      return (
        Math.abs(interval.high - (count + halfWidth)) / halfWidth
      );
    });
    for (const discrepancy of discrepancies) {
      assert.ok(discrepancy < 0.05, `too far from normal: ${discrepancy}`);
    }
    for (let i = 1; i < discrepancies.length; i += 1) {
      const rate = discrepancies[i - 1] / discrepancies[i];
      assert.ok(
        rate > 2.6 && rate < 3.8,
        `a tenfold count should shrink the gap by about sqrt(10); it ` +
          `shrank by ${rate.toFixed(2)}`,
      );
    }
    // The exact interval is the conservative one, so it sits outside.
    for (const count of [1000, 10000, 100000]) {
      const interval = poissonInterval(count);
      const halfWidth = 1.959963984540054 * Math.sqrt(count);
      assert.ok(interval.high > count + halfWidth, `at ${count}`);
      assert.ok(interval.low > count - halfWidth, `at ${count}`);
    }
  });

  // And the small-count values, which were always right, stay right.
  test('leaves the published small-count limits alone', () => {
    const published: [number, number, number][] = [
      [0, 0, 3.689],
      [1, 0.0253, 5.572],
      [5, 1.623, 11.668],
      [50, 37.11, 65.92],
    ];
    for (const [count, low, high] of published) {
      const interval = poissonInterval(count);
      assert.ok(Math.abs(interval.low - low) < 0.01, `low at ${count}: ${interval.low}`);
      assert.ok(Math.abs(interval.high - high) < 0.01, `high at ${count}: ${interval.high}`);
    }
  });
});
