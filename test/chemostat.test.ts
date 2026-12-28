import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  equivalentDilutionRate,
  maximumProductivity,
  steadyState,
  type MonodParameters,
} from '../src/core/chemostat.ts';
import { generationsPerCycle } from '../src/core/transfer.ts';

/** Aerobic yeast on glucose, in mg/L for substrate. */
const yeast: MonodParameters = {
  muMaxPerHour: 0.45,
  halfSaturation: 5,
  yield: 0.5 / 1000,
};

describe('steady state', () => {
  test('growth rate equals the dilution rate', () => {
    const state = steadyState(yeast, { dilutionRatePerHour: 0.2, feed: 20000 });
    assert.equal(state.growthRatePerHour, 0.2);
    assert.ok(Math.abs(state.residenceHours - 5) < 1e-12);
  });

  test('residual substrate does not depend on the feed', () => {
    // The property most often got wrong at the bench: feeding more glucose
    // raises the biomass, not the glucose left in the vessel.
    const lean = steadyState(yeast, { dilutionRatePerHour: 0.2, feed: 5000 });
    const rich = steadyState(yeast, { dilutionRatePerHour: 0.2, feed: 50000 });
    assert.ok(
      Math.abs(lean.residualSubstrate! - rich.residualSubstrate!) < 1e-9,
      `${lean.residualSubstrate} vs ${rich.residualSubstrate}`,
    );
    assert.ok(rich.biomass! > lean.biomass! * 9);
    assert.ok(
      lean.notes.some((n) => n.includes('set by the dilution rate alone')),
    );
  });

  test('residual substrate follows the inverted Monod equation', () => {
    const rate = 0.2;
    const state = steadyState(yeast, { dilutionRatePerHour: rate, feed: 20000 });
    const expected = (yeast.halfSaturation * rate) / (yeast.muMaxPerHour - rate);
    assert.ok(Math.abs(state.residualSubstrate! - expected) < 1e-9);
    assert.ok(Math.abs(state.residualSubstrate! - 4) < 0.001, 'Ks D/(mu-D)');
  });

  test('biomass is the yield times the substrate consumed', () => {
    const state = steadyState(yeast, { dilutionRatePerHour: 0.2, feed: 20000 });
    const expected = yeast.yield * (20000 - state.residualSubstrate!);
    assert.ok(Math.abs(state.biomass! - expected) < 1e-12);
    assert.ok(Math.abs(state.biomass! - 10) < 0.01, 'g/L');
  });

  test('washes out at or above the critical dilution rate', () => {
    const state = steadyState(yeast, { dilutionRatePerHour: 0.5, feed: 20000 });
    assert.equal(state.washout, true);
    assert.equal(state.biomass, 0);
    assert.equal(state.growthRatePerHour, 0);
    assert.ok(state.notes.some((n) => n.includes('washes')));
  });

  test('the critical rate approaches but never reaches mu max', () => {
    const state = steadyState(yeast, { dilutionRatePerHour: 0.1, feed: 20000 });
    assert.ok(state.criticalDilutionRatePerHour < yeast.muMaxPerHour);
    assert.ok(state.criticalDilutionRatePerHour > yeast.muMaxPerHour * 0.999);
  });

  test('warns when the setting sits close to washout', () => {
    const state = steadyState(yeast, { dilutionRatePerHour: 0.44, feed: 2000 });
    assert.ok(
      state.notes.some((n) => n.includes('approaching washout')),
      JSON.stringify(state.notes),
    );
  });

  test('reports generations per day and medium consumption', () => {
    const state = steadyState(yeast, {
      dilutionRatePerHour: 0.2,
      feed: 20000,
      volumeMl: 100,
    });
    assert.ok(Math.abs(state.generationsPerDay - 6.93) < 0.01);
    assert.ok(Math.abs(state.mediumPerDayMl! - 480) < 1e-9);
  });

  test('rejects non-positive parameters', () => {
    assert.throws(
      () => steadyState(yeast, { dilutionRatePerHour: 0, feed: 20000 }),
      RangeError,
    );
    assert.throws(
      () =>
        steadyState({ ...yeast, muMaxPerHour: -1 }, {
          dilutionRatePerHour: 0.2,
          feed: 20000,
        }),
      RangeError,
    );
  });
});

describe('productivity', () => {
  test('peaks below the critical dilution rate', () => {
    const feed = 20000;
    const best = maximumProductivity(yeast, feed);
    const critical = (yeast.muMaxPerHour * feed) / (yeast.halfSaturation + feed);
    assert.ok(best.dilutionRatePerHour < critical);
    assert.ok(best.dilutionRatePerHour > 0.4);
  });

  test('beats its neighbours', () => {
    const feed = 20000;
    const best = maximumProductivity(yeast, feed);
    for (const delta of [-0.05, -0.01, 0.01, 0.05]) {
      const rate = best.dilutionRatePerHour + delta;
      if (rate <= 0) continue;
      const state = steadyState(yeast, { dilutionRatePerHour: rate, feed });
      const productivity = state.washout ? 0 : rate * state.biomass!;
      assert.ok(
        productivity <= best.productivity * 1.000001,
        `delta ${delta} gave ${productivity} against ${best.productivity}`,
      );
    }
  });
});

describe('matching a batch protocol', () => {
  test('converts generations per cycle to a dilution rate', () => {
    // 6.64 generations in 24 h is the Lenski regime.
    const rate = equivalentDilutionRate(6.644, 24);
    assert.ok(Math.abs(rate - 0.1919) < 0.001, `${rate}`);
    // Round trip through the chemostat: same generations per day.
    const state = steadyState(yeast, {
      dilutionRatePerHour: rate,
      feed: 20000,
    });
    assert.ok(Math.abs(state.generationsPerDay - 6.644) < 0.01);
  });

  test('rejects a non-positive cycle', () => {
    assert.throws(() => equivalentDilutionRate(6, 0), RangeError);
  });
});

describe('washout is internally consistent', () => {
  test('reports no growth and no generations, not just no biomass', () => {
    // The page surfaced this: a washed-out culture was reporting 18
    // doublings a day alongside a growth rate of zero. The dilution rate
    // demands those doublings -- that is why it washes out -- but the
    // population is not achieving them, and two fields describing the same
    // thing must not disagree.
    const state = steadyState(
      { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 },
      { dilutionRatePerHour: 0.52, feed: 2000 },
    );
    assert.equal(state.washout, true);
    assert.equal(state.growthRatePerHour, 0);
    assert.equal(state.generationsPerDay, 0);
    assert.equal(state.biomass, 0);
    assert.equal(state.residualSubstrate, 2000);
    assert.equal(state.substrateUnused, 1);
  });

  test('and still reports the residence time, which is a property of the pump', () => {
    const state = steadyState(
      { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 },
      { dilutionRatePerHour: 0.52, feed: 2000 },
    );
    assert.ok(Math.abs(state.residenceHours - 1 / 0.52) < 1e-12);
  });

  test('just below the critical rate the culture still holds', () => {
    const state = steadyState(
      { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 },
      { dilutionRatePerHour: 0.49, feed: 2000 },
    );
    assert.equal(state.washout, false);
    assert.ok(state.generationsPerDay > 0);
    assert.ok(state.biomass! > 0);
  });
});

describe('the productivity optimum, rederived', () => {
  test('the closed form is the true maximum of D times biomass', () => {
    // maximumProductivity returns D* = mu(1 - sqrt(Ks/(Ks + Sf))), which is
    // quoted in bioreactor texts. Rather than cite a source nobody here has
    // read, the result is rederived: P(D) = D * Y * (Sf - Ks*D/(mu - D)) is
    // maximised numerically by ternary search and compared with the closed
    // form. Agreement to 1e-7 over a wide spread of parameters establishes
    // the formula independently, which is a stronger claim than an
    // unchecked attribution. See data/sources.json
    // `chemostat-productivity-optimum`.
    const cases: [number, number, number][] = [
      [0.5, 5, 2000],
      [0.3, 0.5, 100],
      [1.2, 50, 10000],
      [0.8, 200, 300],
      [0.45, 1, 50],
    ];

    for (const [muMaxPerHour, halfSaturation, feed] of cases) {
      const productivity = (rate: number) =>
        rate * (feed - (halfSaturation * rate) / (muMaxPerHour - rate));

      let low = 1e-12;
      let high = (muMaxPerHour * feed) / (halfSaturation + feed) - 1e-12;
      for (let i = 0; i < 400; i += 1) {
        const a = low + (high - low) / 3;
        const b = high - (high - low) / 3;
        if (productivity(a) < productivity(b)) low = a;
        else high = b;
      }
      const numeric = (low + high) / 2;

      const closed = maximumProductivity(
        { muMaxPerHour, halfSaturation, yield: 0.45 },
        feed,
      ).dilutionRatePerHour;

      assert.ok(
        Math.abs(numeric - closed) / closed < 1e-7,
        `mu=${muMaxPerHour} Ks=${halfSaturation} Sf=${feed}: ` +
          `${numeric} vs ${closed}`,
      );
    }
  });

  test('the optimum sits below the critical rate, never at it', () => {
    // Practically important: running near washout to maximise output is
    // both wrong and unstable.
    const parameters = { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 };
    const optimum = maximumProductivity(parameters, 2000);
    const critical = steadyState(parameters, {
      dilutionRatePerHour: 0.1,
      feed: 2000,
    }).criticalDilutionRatePerHour;
    assert.ok(optimum.dilutionRatePerHour < critical);
    assert.ok(optimum.dilutionRatePerHour / critical > 0.9);
  });
});

describe('parameters with no physical reading', () => {
  const P = { muMaxPerHour: 1.2, halfSaturation: 12, yield: 0.48 };

  // steadyState checked its inputs from the start and the other two entry
  // points did not, so the same module refused a negative feed in one
  // place and returned a negative dilution rate for it in another.
  test('are refused by maximumProductivity, as by steadyState', () => {
    assert.throws(() => maximumProductivity(P, -5), RangeError);
    assert.throws(() => maximumProductivity(P, 0), RangeError);
    assert.throws(() => maximumProductivity({ ...P, muMaxPerHour: -1 }, 2000), RangeError);
    assert.throws(() => maximumProductivity({ ...P, yield: NaN }, 2000), RangeError);
  });

  // Zero is the interesting one: it says the organism reaches its maximum
  // rate at any concentration above nothing, and it made the optimum
  // evaluate 0/0 and return NaN productivity.
  test('include a half-saturation of zero', () => {
    assert.throws(() => maximumProductivity({ ...P, halfSaturation: 0 }, 2000), RangeError);
  });

  test('and a negative number of generations', () => {
    assert.throws(() => equivalentDilutionRate(-3, 24), RangeError);
    assert.throws(() => equivalentDilutionRate(NaN, 24), RangeError);
    assert.throws(() => equivalentDilutionRate(5, Infinity), RangeError);
    // Zero generations is a real protocol: a culture held without growth.
    assert.equal(equivalentDilutionRate(0, 24), 0);
  });
});

describe('the steady state satisfies the balances it was derived from', () => {
  const P = { muMaxPerHour: 0.45, halfSaturation: 12, yield: 0.48 };
  const feed = 2000;

  // Not a restatement of the formulas the module uses: these are the two
  // differential equations at steady state, written independently, and
  // the module's answer has to satisfy them.
  test('growth balances dilution and substrate balances consumption', () => {
    for (const D of [0.05, 0.2, 0.4, 0.44]) {
      const s = steadyState(P, { dilutionRatePerHour: D, feed });
      const S = s.residualSubstrate!;
      const X = s.biomass!;
      const mu = (P.muMaxPerHour * S) / (P.halfSaturation + S);
      assert.ok(Math.abs(mu - D) < 1e-12, `mu(S) = D at D = ${D}`);
      assert.ok(
        Math.abs(D * (feed - S) - (mu * X) / P.yield) < 1e-9,
        `substrate balance at D = ${D}`,
      );
    }
  });

  // The optimum is a closed form, so it is checked against a search that
  // knows nothing about it.
  test('the productivity optimum is where a search finds it', () => {
    const critical = (P.muMaxPerHour * feed) / (P.halfSaturation + feed);
    const optimum = maximumProductivity(P, feed);
    let best = { rate: 0, productivity: -1 };
    const step = critical / 200_000;
    for (let D = step; D < critical; D += step) {
      const S = (P.halfSaturation * D) / (P.muMaxPerHour - D);
      const productivity = D * P.yield * (feed - S);
      if (productivity > best.productivity) best = { rate: D, productivity };
    }
    assert.ok(
      Math.abs(optimum.dilutionRatePerHour - best.rate) < 1e-4,
      `${optimum.dilutionRatePerHour} vs ${best.rate}`,
    );
    assert.ok(optimum.productivity >= best.productivity - 1e-9);
  });
});

describe('the figures docs/theory/04-chemostat.md quotes', () => {
  test('a 1:100 daily transfer is 6.64 generations and D = 0.192 /h', () => {
    const generations = generationsPerCycle(100);
    assert.ok(Math.abs(generations - 6.64) < 0.005, `${generations}`);
    const rate = equivalentDilutionRate(generations, 24);
    assert.ok(Math.abs(rate - 0.192) < 0.0005, `${rate}`);
  });
});
