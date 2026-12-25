import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  erfc,
  incompleteBeta,
  logBeta,
  logGamma,
  noncentralStudentCdf,
  normalCdf,
  normalQuantile,
  poissonCdf,
  regularizedGammaP,
  regularizedGammaQ,
  studentCdf,
  studentQuantile,
} from '../src/core/stats.ts';

/**
 * Every function here is a published algorithm, so the test is the whole
 * of the argument that the implementation is faithful. Where a closed form
 * exists it is used; where one does not, the reference value comes from an
 * independent route and the comment says which.
 */

const close = (got: number, want: number, tolerance: number, what: string) => {
  const error = want === 0 ? Math.abs(got) : Math.abs(got - want) / Math.abs(want);
  assert.ok(
    error < tolerance,
    `${what}: got ${got}, want ${want}, relative error ${error.toExponential(2)}`,
  );
};

describe('error function', () => {
  // Published values, good to every digit a double carries.
  test('reproduces published values on both sides of the switch at 2', () => {
    close(1 - erfc(1), 0.8427007929497149, 1e-15, 'erf(1)');
    close(erfc(0.5), 0.4795001221869535, 1e-15, 'erfc(0.5)');
    close(erfc(2), 0.0046777349810472658, 1e-14, 'erfc(2)');
    close(erfc(5), 1.5374597944280351e-12, 1e-14, 'erfc(5)');
    assert.equal(erfc(0), 1);
  });

  // erfc(-x) = 2 - erfc(x) is the definition, not an approximation, and it
  // crosses the switch between the two expansions.
  test('is symmetric about the origin through the switch', () => {
    for (const x of [0.3, 1, 1.9999, 2, 2.0001, 4]) {
      close(erfc(-x), 2 - erfc(x), 1e-15, `erfc(-${x})`);
    }
  });

  test('gives the normal distribution function', () => {
    close(normalCdf(-1.96), 0.024997895148220435, 1e-13, 'Phi(-1.96)');
    close(normalCdf(1.5), 0.9331927987311419, 1e-14, 'Phi(1.5)');
    close(normalCdf(-6), 9.865876450376946e-10, 1e-13, 'Phi(-6)');
    assert.equal(normalCdf(0), 0.5);
  });
});

describe('normal quantile', () => {
  // AS 241 claims about 1e-16, and these are the standard reference points.
  test('reproduces the standard values to the last digits', () => {
    close(normalQuantile(0.975), 1.959963984540054, 1e-14, 'z(0.975)');
    close(normalQuantile(0.995), 2.5758293035489004, 1e-14, 'z(0.995)');
    close(normalQuantile(0.95), 1.6448536269514722, 1e-14, 'z(0.95)');
    assert.equal(normalQuantile(0.5), 0);
  });

  /**
   * All three branches of AS 241 are exercised: |q| <= 0.425, then
   * r <= 5, then r > 5. The far-tail values are those of the same
   * algorithm as implemented in the Python standard library, which is an
   * independent transcription of Wichura's coefficients and therefore
   * checks this one digit for digit where no table reaches.
   */
  test('keeps its accuracy into the far tail', () => {
    close(normalQuantile(1e-10), -6.361340902404057, 1e-14, 'z(1e-10)');
    close(normalQuantile(1e-100), -21.273453560965322, 1e-14, 'z(1e-100)');
    close(normalQuantile(1e-300), -37.0470962993612, 1e-14, 'z(1e-300)');
  });

  test('inverts the distribution function', () => {
    for (const p of [1e-12, 1e-6, 0.001, 0.1, 0.4, 0.6, 0.9, 0.999, 1 - 1e-9]) {
      close(normalCdf(normalQuantile(p)), p, 1e-12, `Phi(z(${p}))`);
    }
  });

  /**
   * Antisymmetry holds to the last bits wherever `1 - p` is itself
   * accurate. It cannot hold in the far tail, and the reason is
   * arithmetic rather than the algorithm: 1 - 1e-8 rounds to a double
   * whose complement is 1.0000000116e-8, a relative error of 1.2e-8 in
   * the argument, and the quantile's slope there turns that into about
   * 3e-9 in the answer. Asking for more would be asking the function to
   * undo a rounding that happened before it was called.
   */
  test('is antisymmetric about a half', () => {
    for (const p of [0.01, 0.1, 0.3, 0.424, 0.426, 0.49]) {
      assert.ok(
        Math.abs(normalQuantile(p) + normalQuantile(1 - p)) < 1e-12,
        `antisymmetry at ${p}`,
      );
    }
    assert.ok(Math.abs(normalQuantile(1e-8) + normalQuantile(1 - 1e-8)) < 1e-8);
  });

  test('rejects a probability outside (0, 1)', () => {
    assert.throws(() => normalQuantile(0), RangeError);
    assert.throws(() => normalQuantile(1), RangeError);
  });
});

describe('gamma and beta', () => {
  test('log gamma reproduces the factorials', () => {
    close(logGamma(10), Math.log(362880), 1e-14, 'lnGamma(10)');
    close(logGamma(0.5), 0.5723649429247001, 1e-14, 'lnGamma(0.5)');
    close(logGamma(1), 0, 1e-14, 'lnGamma(1)');
    assert.throws(() => logGamma(0), RangeError);
  });

  test('log beta matches the closed form for half-integers', () => {
    // B(1/2, 1/2) = pi.
    close(logBeta(0.5, 0.5), Math.log(Math.PI), 1e-14, 'lnB(0.5, 0.5)');
    // B(1, n) = 1/n.
    close(logBeta(1, 7), Math.log(1 / 7), 1e-14, 'lnB(1, 7)');
  });

  // For integer a and b the incomplete beta is a finite polynomial, so the
  // reference values below are exact rather than tabulated.
  test('incomplete beta matches the closed form at integer parameters', () => {
    // I_x(2, 3) = x^2 (6 - 8x + 3x^2); at x = 1/2 that is 0.6875.
    close(incompleteBeta(0.5, 2, 3), 0.6875, 1e-14, 'I_0.5(2,3)');
    // I_x(5, 2) = x^5 (6 - 5x); at x = 0.3 that is 0.010935.
    close(incompleteBeta(0.3, 5, 2), 0.010935, 1e-13, 'I_0.3(5,2)');
    assert.equal(incompleteBeta(0, 2, 3), 0);
    assert.equal(incompleteBeta(1, 2, 3), 1);
  });

  // The reflection is what the continued fraction's two branches have to
  // agree on, and x = (a+1)/(a+b+2) is where they change over.
  test('respects the reflection across the branch point', () => {
    for (const [x, a, b] of [
      [0.2, 3, 4],
      [0.44, 3, 4],
      [0.45, 3, 4],
      [0.8, 3, 4],
      [0.5, 0.5, 12],
    ] as [number, number, number][]) {
      close(
        incompleteBeta(x, a, b),
        1 - incompleteBeta(1 - x, b, a),
        1e-13,
        `I_${x}(${a},${b})`,
      );
    }
  });
});

describe("Student's t", () => {
  // On one degree of freedom t is Cauchy, so the quantile is a tangent and
  // the reference value is exact: tan(pi (p - 1/2)).
  test('matches the Cauchy closed form at one degree of freedom', () => {
    close(
      studentQuantile(0.975, 1),
      Math.tan(Math.PI * 0.475),
      1e-12,
      'qt(0.975, 1)',
    );
    close(studentCdf(1, 1), 0.75, 1e-14, 'pt(1, 1)');
    close(studentCdf(-1, 1), 0.25, 1e-14, 'pt(-1, 1)');
  });

  // On two degrees of freedom there is also a closed form:
  // P(T <= t) = 1/2 (1 + t / sqrt(2 + t^2)).
  test('matches the closed form at two degrees of freedom', () => {
    for (const t of [-3, -0.5, 0.5, 2, 7]) {
      close(
        studentCdf(t, 2),
        0.5 * (1 + t / Math.sqrt(2 + t * t)),
        1e-14,
        `pt(${t}, 2)`,
      );
    }
  });

  test('reproduces the table values', () => {
    close(studentQuantile(0.975, 10), 2.2281388519862735, 1e-11, 'qt(0.975, 10)');
    close(studentQuantile(0.95, 30), 1.6972608865939578, 1e-11, 'qt(0.95, 30)');
    close(studentQuantile(0.025, 4), -2.7764451051977987, 1e-11, 'qt(0.025, 4)');
  });

  test('approaches the normal as the degrees of freedom grow', () => {
    close(
      studentQuantile(0.975, 1e6),
      normalQuantile(0.975),
      1e-5,
      'qt(0.975, 1e6)',
    );
  });

  test('inverts its own distribution function', () => {
    for (const df of [1, 3, 12, 97]) {
      for (const p of [0.001, 0.05, 0.5, 0.9, 0.999]) {
        close(studentCdf(studentQuantile(p, df), df), p, 1e-10, `df ${df}, p ${p}`);
      }
    }
  });

  test('rejects impossible arguments', () => {
    assert.throws(() => studentCdf(1, 0), RangeError);
    assert.throws(() => studentQuantile(1, 5), RangeError);
  });
});

describe('non-central t', () => {
  // With no non-centrality it must be the central distribution exactly.
  test('reduces to the central t at delta = 0', () => {
    for (const [t, df] of [
      [2, 7],
      [-1.3, 13],
      [0, 5],
      [4.4, 2],
    ] as [number, number][]) {
      close(
        noncentralStudentCdf(t, df, 0),
        studentCdf(t, df),
        1e-13,
        `pnt(${t}, ${df}, 0)`,
      );
    }
  });

  /**
   * The reference values below come from an independent evaluation of
   *   P(T' <= t) = E_V[ Phi( t sqrt(V/df) - delta ) ],  V ~ chi-square(df),
   * by composite Simpson over v with 200000 panels, which agrees with the
   * series to about 1e-13 wherever the chi-square density is bounded. At
   * one and two degrees of freedom that integrand is singular at the
   * origin and the quadrature fails, so those two were checked instead
   * against 2e7 Monte Carlo draws and agree within sampling error.
   */
  test('matches an independent evaluation of its own definition', () => {
    const published: [number, number, number, number][] = [
      [2.0, 10, 1.5, 0.6591540724420257],
      [-1.0, 7, 2.0, 0.002027715991666956],
      [3.0, 38, 2.5298221281347035, 0.6647991199728274],
      [5.0, 100, 4.0, 0.8241017020703173],
      [-2.5, 15, -1.0, 0.09164345070439217],
    ];
    for (const [t, df, delta, want] of published) {
      close(noncentralStudentCdf(t, df, delta), want, 1e-12, `pnt(${t}, ${df}, ${delta})`);
    }
  });

  // P(T' <= t | delta) = 1 - P(T' <= -t | -delta) is a symmetry of the
  // distribution, and it exercises the negative branch.
  test('respects the reflection in t and delta together', () => {
    for (const [t, df, delta] of [
      [1.5, 9, 0.8],
      [0.2, 4, 2.5],
      [3, 25, -1.5],
    ] as [number, number, number][]) {
      close(
        noncentralStudentCdf(t, df, delta),
        1 - noncentralStudentCdf(-t, df, -delta),
        1e-12,
        `reflection at (${t}, ${df}, ${delta})`,
      );
    }
  });

  test('is monotone in t and decreasing in delta', () => {
    let previous = 0;
    for (let t = -4; t <= 4; t += 0.25) {
      const value = noncentralStudentCdf(t, 11, 1.2);
      assert.ok(value >= previous, `not monotone in t at ${t}`);
      previous = value;
    }
    previous = 1;
    for (let delta = -3; delta <= 3; delta += 0.25) {
      const value = noncentralStudentCdf(1.5, 11, delta);
      assert.ok(value <= previous, `not decreasing in delta at ${delta}`);
      previous = value;
    }
  });

  // The large-delta branch switches to Abramowitz and Stegun 26.7.10; it
  // has to join the series smoothly rather than jump.
  test('joins its own asymptotic branch', () => {
    close(
      noncentralStudentCdf(40, 5e5, 2),
      noncentralStudentCdf(40, 3.9e5, 2),
      1e-6,
      'across the df = 4e5 switch',
    );
  });
});

describe('the incomplete gamma, and the Poisson distribution through it', () => {
  /**
   * This exists because the obvious implementation of the Poisson
   * distribution function was wrong above lambda = 745 and silent about
   * it. Summing exp(-lambda) lambda^i / i! is exact until exp(-lambda)
   * underflows to zero, after which every probability is zero and every
   * search over it converges on the edge of the underflow.
   */
  test('matches the closed forms', () => {
    // Q(1, x) = e^-x exactly.
    for (const x of [0.5, 2, 10, 50]) {
      close(regularizedGammaQ(1, x), Math.exp(-x), 1e-13, `Q(1, ${x})`);
    }
    // Q(a, x) + P(a, x) = 1, across the series and the fraction.
    for (const [a, x] of [
      [7.5, 3.2],
      [7.5, 20],
      [0.5, 0.1],
      [1000, 1000],
    ] as [number, number][]) {
      close(
        regularizedGammaQ(a, x) + regularizedGammaP(a, x),
        1,
        1e-14,
        `P + Q at (${a}, ${x})`,
      );
    }
  });

  // Where the naive sum is valid, the two must agree exactly.
  test('agrees with direct summation wherever that is valid', () => {
    const naive = (k: number, lambda: number) => {
      let term = Math.exp(-lambda);
      let total = term;
      for (let i = 1; i <= k; i += 1) {
        term *= lambda / i;
        total += term;
      }
      return Math.min(1, total);
    };
    for (const [k, lambda] of [
      [0, 1],
      [5, 3],
      [10, 10],
      [100, 100],
      [250, 283],
      [500, 500],
      [600, 650],
    ] as [number, number][]) {
      close(poissonCdf(k, lambda), naive(k, lambda), 1e-11, `pois(${k}, ${lambda})`);
    }
  });

  /**
   * Past the underflow, where the naive sum returns zero. A Poisson
   * median sits at its mean, so P(X <= lambda) must stay near a half
   * however large lambda gets.
   */
  test('keeps working past the underflow at 745', () => {
    for (const lambda of [800, 1000, 5000, 50000, 1e6]) {
      const value = poissonCdf(lambda, lambda);
      assert.ok(
        value > 0.49 && value < 0.52,
        `P(X <= ${lambda}) at mean ${lambda} is ${value}, which is not near a half`,
      );
    }
    // And it is still a distribution function: rising in k, falling in lambda.
    let previous = 0;
    for (let k = 900; k <= 1100; k += 10) {
      const value = poissonCdf(k, 1000);
      assert.ok(value >= previous, `not rising at k = ${k}`);
      previous = value;
    }
  });

  test('rejects impossible arguments', () => {
    assert.throws(() => regularizedGammaQ(0, 1), RangeError);
    assert.throws(() => regularizedGammaQ(1, -1), RangeError);
    assert.equal(regularizedGammaQ(3, 0), 1);
  });
});
