import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  dilutionForGenerations,
  effectiveSizes,
  generationsPerCycle,
  optimalDilutionFixedCycle,
  relativeAdaptationRate,
  reviewProtocol,
  summarise,
} from '../src/core/transfer.ts';

describe('generations', () => {
  test('are the base-two logarithm of the dilution factor', () => {
    assert.ok(Math.abs(generationsPerCycle(2) - 1) < 1e-12);
    assert.ok(Math.abs(generationsPerCycle(8) - 3) < 1e-12);
    assert.ok(Math.abs(generationsPerCycle(100) - 6.644) < 0.001);
    assert.ok(Math.abs(generationsPerCycle(250) - 7.966) < 0.001);
    assert.ok(Math.abs(generationsPerCycle(1000) - 9.966) < 0.001);
  });

  test('round-trip against the dilution factor', () => {
    for (const generations of [1, 3, 6.64, 10]) {
      const factor = dilutionForGenerations(generations);
      assert.ok(
        Math.abs(generationsPerCycle(factor) - generations) < 1e-9,
        `${generations}`,
      );
    }
  });

  test('the Lenski regime is about 6.6 generations a day', () => {
    const summary = summarise({
      dilutionFactor: 100,
      cycleHours: 24,
      transfers: 500,
    });
    assert.ok(Math.abs(summary.generationsPerCycle - 6.644) < 0.001);
    assert.ok(Math.abs(summary.totalGenerations! - 3322) < 1);
    assert.equal(summary.totalDays, 500);
    assert.ok(Math.abs(summary.impliedDoublingHours! - 3.61) < 0.01);
  });
});

describe('the dilution convention', () => {
  test('survival is the reciprocal of the dilution factor', () => {
    assert.ok(Math.abs(summarise({ dilutionFactor: 250 }).survival - 0.004) < 1e-12);
    // Wahl's "optimal dilution ratio of 0.1-0.2" is this survival value,
    // i.e. a 1:5 to 1:10 transfer, not a 1:0.1 anything.
    assert.ok(Math.abs(summarise({ dilutionFactor: 5 }).survival - 0.2) < 1e-12);
    assert.ok(Math.abs(summarise({ dilutionFactor: 10 }).survival - 0.1) < 1e-12);
  });

  test('cell counts follow the bottleneck and the volume', () => {
    const summary = summarise({
      dilutionFactor: 100,
      bottleneckDensityPerMl: 5e6,
      volumeMl: 10,
    });
    assert.equal(summary.bottleneckCells, 5e7);
    assert.equal(summary.finalCells, 5e9);
  });

  test('rejects a dilution factor below one', () => {
    assert.throws(() => summarise({ dilutionFactor: 0.004 }), />= 1/);
  });
});

describe('effective population size', () => {
  const protocol = {
    dilutionFactor: 250,
    bottleneckDensityPerMl: 5e6,
    volumeMl: 1,
    growthRatePerHour: 1,
  };

  test('returns every estimator, each labelled', () => {
    const estimates = effectiveSizes(protocol);
    assert.equal(estimates.length, 3);
    for (const estimate of estimates) {
      assert.ok(estimate.assumption.length > 40, estimate.id);
      assert.ok(estimate.value !== null, estimate.id);
    }
  });

  test('the estimators disagree, which is the point', () => {
    const values = effectiveSizes(protocol)
      .map((e) => e.value!)
      .sort((a, b) => a - b);
    const spread = values.at(-1)! / values[0];
    assert.ok(spread > 1.5, `spread of only ${spread.toFixed(2)}`);
  });

  test('the harmonic mean matches the closed form', () => {
    // Ne = N0 ln(F) / (1 - 1/F)
    const estimate = effectiveSizes(protocol).find(
      (e) => e.id === 'harmonic-mean',
    )!;
    const expected = (5e6 * Math.log(250)) / (1 - 1 / 250);
    assert.ok(Math.abs(estimate.value! - expected) < 1, `${estimate.value}`);
  });

  test('the adaptation estimate carries its unresolved factor of two', () => {
    const estimate = effectiveSizes(protocol).find(
      (e) => e.id === 'delaney-2023',
    )!;
    assert.ok(estimate.caveat!.includes('factor of two'));
    assert.equal(estimate.citation, '10.1093/genetics/iyad185');
  });

  test('estimates needing unavailable inputs come back null, not wrong', () => {
    const sparse = effectiveSizes({ dilutionFactor: 250 });
    for (const estimate of sparse) {
      assert.equal(estimate.value, null, estimate.id);
    }
  });
});

describe('adaptation rate', () => {
  test('falls monotonically with the bottleneck when the cycle floats', () => {
    const factors = [1.5, 2, 5, 10, 100, 1000];
    const rates = factors.map((f) =>
      relativeAdaptationRate(f, 'stable-population'),
    );
    for (let i = 1; i < rates.length; i += 1) {
      assert.ok(rates[i] < rates[i - 1], `not decreasing at ${factors[i]}`);
    }
  });

  test('has an interior optimum when the cycle is fixed', () => {
    const optimum = optimalDilutionFixedCycle();
    const best = relativeAdaptationRate(optimum, 'fixed-cycle');
    for (const factor of [1.5, 2, 3, 4, 7, 10, 50, 1000]) {
      assert.ok(
        relativeAdaptationRate(factor, 'fixed-cycle') <= best,
        `factor ${factor} beat the claimed optimum`,
      );
    }
  });

  test('the optimum reproduces the published D = 0.2 for a fixed cycle', () => {
    // Independently rederived here: maximising (ln F)^2/(F-1) gives
    // ln F = 2 - 2/F, whose root is F = 4.92, i.e. a survival of 0.203.
    const optimum = optimalDilutionFixedCycle();
    assert.ok(Math.abs(optimum - 4.92) < 0.05, `${optimum}`);
    assert.ok(Math.abs(1 / optimum - 0.2) < 0.01, `survival ${1 / optimum}`);
  });

  test('quantifies what a 1:1000 protocol gives up', () => {
    const best = relativeAdaptationRate(
      optimalDilutionFixedCycle(),
      'fixed-cycle',
    );
    const severe = relativeAdaptationRate(1000, 'fixed-cycle');
    // Delaney et al. report roughly an order of magnitude.
    const ratio = best / severe;
    assert.ok(ratio > 5 && ratio < 50, `${ratio}`);
  });

  test('rejects a dilution factor of one', () => {
    assert.throws(() => relativeAdaptationRate(1, 'fixed-cycle'), RangeError);
  });
});

describe('protocol review', () => {
  test('flags a severe bottleneck with a quantified cost', () => {
    const verdicts = reviewProtocol({ dilutionFactor: 1000 });
    assert.ok(verdicts.length >= 2);
    assert.ok(verdicts.some((v) => v.message.includes('1:5 to 1:10')));
    assert.ok(verdicts.every((v) => v.citation.length > 0));
    assert.ok(verdicts.every((v) => v.messageEs.length > 0));
  });

  test('says nothing about a protocol already in the recommended range', () => {
    assert.equal(reviewProtocol({ dilutionFactor: 8 }).length, 0);
  });
});

describe('the closed forms against methods that know no formula', () => {
  // The harmonic mean is the one estimator here with a derivation this
  // repository can check end to end, so it is checked against the
  // integral it came from rather than against itself.
  test('the harmonic mean is the integral it was derived from', () => {
    const factor = 100;
    const n0 = 1e7;
    const rate = 0.5;
    const estimate = effectiveSizes({
      dilutionFactor: factor,
      bottleneckDensityPerMl: n0 / 10,
      volumeMl: 10,
      growthRatePerHour: rate,
    }).find((e) => e.id === 'harmonic-mean')!.value!;

    const tau = Math.log(factor) / rate;
    const steps = 200_000;
    let integral = 0;
    for (let i = 0; i < steps; i += 1) {
      const t = ((i + 0.5) / steps) * tau;
      integral += 1 / (n0 * Math.exp(rate * t));
    }
    integral *= tau / steps;
    const numeric = tau / integral;

    assert.ok(
      Math.abs(estimate / numeric - 1) < 1e-6,
      `${estimate} vs ${numeric}`,
    );
    // A harmonic mean of a quantity between N0 and N0*F must lie between
    // them, which no amount of algebra error can satisfy by accident.
    assert.ok(estimate > n0 && estimate < n0 * factor);
  });

  test('the fixed-cycle optimum is where a search finds it', () => {
    const optimum = optimalDilutionFixedCycle();
    let best = { factor: 0, value: -1 };
    for (let f = 1.0001; f < 50; f += 1e-4) {
      const value = Math.log(f) ** 2 / (f - 1);
      if (value > best.value) best = { factor: f, value };
    }
    assert.ok(Math.abs(optimum - best.factor) < 1e-3, `${optimum} vs ${best.factor}`);
  });

  // The caveat on this estimator is a claim about its limit, and a claim
  // in a caveat is as checkable as one in a formula.
  test('the published equation tends to half of N times r, as its caveat says', () => {
    const rate = 0.5;
    for (const factor of [1.0001, 1.01]) {
      const protocol = {
        dilutionFactor: factor,
        bottleneckDensityPerMl: 1e6,
        volumeMl: 10,
        growthRatePerHour: rate,
      };
      const final = summarise(protocol).finalCells!;
      const estimate = effectiveSizes(protocol).find((e) => e.id === 'delaney-2023')!.value!;
      assert.ok(Math.abs(estimate / (final * rate) - 0.5) < 0.01);
    }
  });
});

describe('a protocol that is not a protocol', () => {
  // dilutionFactor was checked from the start and the rest was not, so a
  // negative density came back as a negative effective population size.
  test('is refused rather than summarised', () => {
    const base = { dilutionFactor: 100, volumeMl: 10, growthRatePerHour: 0.5 };
    assert.throws(() => summarise({ ...base, bottleneckDensityPerMl: -1e6 }), RangeError);
    assert.throws(() => summarise({ ...base, growthRatePerHour: -0.5 }), RangeError);
    assert.throws(() => summarise({ ...base, volumeMl: 0 }), RangeError);
    assert.throws(() => summarise({ ...base, cycleHours: NaN }), RangeError);
    assert.throws(() => generationsPerCycle(0), RangeError);
    assert.throws(() => generationsPerCycle(-1), RangeError);
  });
});

describe('the figures the theory document quotes', () => {
  // 03-serial-transfer.md said a 1:1000 transfer adapts at "roughly a
  // tenth" of the optimum. It is 7%. A number in prose that nobody
  // recomputes drifts from the engine that produced it, so the ones that
  // matter are pinned here.
  test('are the ones the engine produces', () => {
    const optimum = relativeAdaptationRate(optimalDilutionFixedCycle(), 'fixed-cycle');
    const share = (factor: number) =>
      (100 * relativeAdaptationRate(factor, 'fixed-cycle')) / optimum;
    assert.ok(Math.abs(share(1000) - 7) < 0.5, `1:1000 is ${share(1000)}%`);
    assert.ok(Math.abs(share(100) - 33) < 0.5, `1:100 is ${share(100)}%`);
    assert.ok(Math.abs(share(10) - 91) < 0.5, `1:10 is ${share(10)}%`);
  });

  test('and the optimum itself is the 1:5 the document claims', () => {
    const optimum = optimalDilutionFixedCycle();
    assert.ok(Math.abs(optimum - 4.92) < 0.01, `${optimum}`);
    assert.ok(Math.abs(1 / optimum - 0.203) < 0.001, 'survival 0.203');
  });
});
