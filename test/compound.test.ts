import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  anhydrousMolarMass,
  buildCompound,
  gramsPerLitre,
  isCarbonSource,
  millilitresForMass,
} from '../src/core/compound.ts';
import { compound } from '../src/core/library.ts';
import { prepareStock } from '../src/core/stock.ts';

describe('building a compound from its spec', () => {
  test('derives everything the formula implies', () => {
    const glucose = buildCompound({
      id: 'glucose-test',
      name: 'Glucose',
      formula: 'C6H12O6',
    });
    assert.ok(Math.abs(glucose.molarMass - 180.156) < 0.01);
    assert.equal(glucose.carbons, 6);
    assert.ok(Math.abs(glucose.gamma! - 4) < 1e-9, 'gamma is 4 for glucose');
    assert.equal(glucose.particles, 1);
    assert.ok(Math.abs(glucose.carbonMassFraction - (6 * 12.011) / 180.156) < 1e-4);
  });

  test('defaults purity to 1 and refuses one outside (0, 1]', () => {
    assert.equal(buildCompound({ id: 'a', name: 'A', formula: 'NaCl' }).purity, 1);
    assert.equal(
      buildCompound({ id: 'b', name: 'B', formula: 'NaCl', purity: 0.9 }).purity,
      0.9,
    );
    for (const purity of [0, -0.5, 1.5]) {
      assert.throws(
        () => buildCompound({ id: 'c', name: 'C', formula: 'NaCl', purity }),
        RangeError,
      );
    }
  });

  // A declared speciation that does not balance would silently corrupt
  // every ionic strength computed from it, so it is refused at build.
  test('refuses declared ions that do not balance the formula', () => {
    assert.throws(
      () =>
        buildCompound({
          id: 'd',
          name: 'D',
          formula: 'NaCl',
          ions: [{ name: 'Na', charge: 1, count: 1 }],
        }),
      RangeError,
    );
  });

  test('knows a carbon source from a salt', () => {
    assert.equal(isCarbonSource(compound('glucose')), true);
    assert.equal(isCarbonSource(compound('sodium-chloride')), false);
    assert.equal(isCarbonSource(compound('ammonium-sulfate')), false);
  });
});

describe('hydration', () => {
  // The hydrate penalty is the point of the carbon calculator, so the
  // anhydrous mass has to be the hydrate's minus its water, exactly.
  test('the anhydrous mass is the hydrate less its water', () => {
    const hydrate = compound('sodium-acetate-trihydrate');
    const water = 3 * (2 * 1.008 + 15.999);
    assert.ok(Math.abs(anhydrousMolarMass(hydrate) - (hydrate.molarMass - water)) < 1e-9);
    assert.ok(anhydrousMolarMass(hydrate) < hydrate.molarMass);
  });

  test('and is the molar mass itself when there is no water', () => {
    const dry = compound('sodium-acetate');
    assert.equal(anhydrousMolarMass(dry), dry.molarMass);
  });

  // Hydration water is solvent once dissolved, so it changes the mass to
  // weigh and not the particle count.
  test('changes the mass to weigh, not the particles released', () => {
    assert.equal(
      compound('sodium-acetate-trihydrate').particles,
      compound('sodium-acetate').particles,
    );
    assert.ok(
      compound('sodium-acetate-trihydrate').molarMass >
        compound('sodium-acetate').molarMass,
    );
  });
});

describe('liquids are measured, not weighed', () => {
  test('a reagent with a density converts mass to volume', () => {
    const ethanol = compound('ethanol');
    const millilitres = millilitresForMass(ethanol, 7.893);
    assert.ok(millilitres !== null);
    assert.ok(Math.abs(millilitres - 10) < 0.01, `${millilitres}`);
  });

  test('and a solid returns null rather than a guessed volume', () => {
    assert.equal(millilitresForMass(compound('glucose'), 10), null);
  });
});

describe('one conversion from concentration to mass', () => {
  // The conversion lived twice: in stock.ts, dividing by purity, and
  // inline on the buffers page, not dividing by it. Every compound in the
  // library is currently pure, so the two agreed and nothing failed. They
  // would have diverged the day a purity was recorded, and two pages
  // would then have asked for different masses of the same salt.
  test('accounts for purity, so an impure reagent needs more weighed', () => {
    const pure = buildCompound({ id: 'x', name: 'X', formula: 'NaCl' });
    const impure = buildCompound({
      id: 'y',
      name: 'Y',
      formula: 'NaCl',
      purity: 0.8,
    });
    assert.ok(Math.abs(gramsPerLitre(pure, 100) - 5.844) < 0.01);
    assert.ok(
      Math.abs(gramsPerLitre(impure, 100) / gramsPerLitre(pure, 100) - 1.25) < 1e-12,
      'eighty percent pure means a quarter more material',
    );
  });

  test('is the same calculation the stock planner uses', () => {
    const impure = buildCompound({
      id: 'z',
      name: 'Z',
      formula: 'C6H12O6',
      purity: 0.95,
    });
    const plan = prepareStock({ compound: impure, mmolPerL: 50, volumeMl: 1000 });
    assert.ok(
      Math.abs(plan.grams - gramsPerLitre(impure, 50)) < 1e-9,
      `${plan.grams} vs ${gramsPerLitre(impure, 50)}`,
    );
  });
});
