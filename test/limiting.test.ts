import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyseLimiting,
  biomassMolarMass,
  criticalRatio,
  limitingSensitivity,
  type BiomassComposition,
  type MediumComponent,
} from '../src/core/limiting.ts';
import { biomass, compound } from '../src/core/library.ts';

/** A defined yeast minimal medium, in mmol/L. */
function medium(glucoseGPerL: number, ammoniumSulfateGPerL: number) {
  const components: MediumComponent[] = [
    {
      compound: compound('glucose'),
      mmolPerL: (glucoseGPerL * 1000) / compound('glucose').molarMass,
    },
    {
      compound: compound('ammonium-sulfate'),
      mmolPerL:
        (ammoniumSulfateGPerL * 1000) / compound('ammonium-sulfate').molarMass,
    },
    {
      compound: compound('potassium-phosphate-monobasic'),
      mmolPerL: 1000 / compound('potassium-phosphate-monobasic').molarMass,
    },
    {
      compound: compound('magnesium-sulfate-heptahydrate'),
      mmolPerL:
        500 / compound('magnesium-sulfate-heptahydrate').molarMass,
    },
  ];
  return components;
}

describe('biomass molar mass', () => {
  test('the CHON part alone gives the quoted 24.62 g per C-mol', () => {
    // The cited source quotes 24.62 g/C-mol for CH1.8O0.5N0.2. That figure
    // is for the CHON formula only, so it is checked against the CHON
    // formula only -- otherwise adding a real element would look like a
    // regression.
    const { P: _p, S: _s, ...chon } = biomass('generic-bacterium');
    const mass = biomassMolarMass(chon as BiomassComposition);
    assert.ok(Math.abs(mass - 24.62) < 0.02, `${mass}`);
  });

  test('phosphorus and sulfur add about 1 g per C-mol', () => {
    // CH1.8O0.5N0.2P0.0238S0.0095 weighs more than CH1.8O0.5N0.2, and the
    // biomass really does contain phosphorus and sulfur. Predicted dry
    // weights are therefore about 4% higher than before they were entered.
    const mass = biomassMolarMass(biomass('generic-bacterium'));
    assert.ok(Math.abs(mass - 25.67) < 0.02, `${mass}`);
  });

  /**
   * Yeast weighs more per C-mol than the bacterial default, and it does
   * so for two reasons that pull in opposite directions: less nitrogen,
   * which lightens it, and more oxygen and phosphorus, which do not.
   * The figure moved when Battley's measured composition replaced a
   * three-element stand-in, and the number here is the measured one.
   */
  test('yeast differs enough to matter', () => {
    const yeast = biomassMolarMass(biomass('s-cerevisiae'));
    const generic = biomassMolarMass(biomass('generic-bacterium'));
    assert.ok(Math.abs(yeast - 26.16) < 0.02, `${yeast}`);
    assert.notEqual(yeast.toFixed(1), generic.toFixed(1));
  });
});

describe('critical C:N ratio', () => {
  test('is 10 for a generic bacterium at a yield of 0.5', () => {
    const ratio = criticalRatio('N', biomass('generic-bacterium'), 0.5);
    assert.ok(Math.abs(ratio! - 10) < 1e-9, `${ratio}`);
  });

  test('is about a quarter higher for yeast', () => {
    const yeast = criticalRatio('N', biomass('s-cerevisiae'), 0.5)!;
    const generic = criticalRatio('N', biomass('generic-bacterium'), 0.5)!;
    assert.ok(Math.abs(yeast - 12.66) < 0.01, `${yeast}`);
    assert.ok(yeast / generic > 1.2 && yeast / generic < 1.3);
  });

  /**
   * The gap this used to test closed: yeast had no phosphorus, and now
   * it has a measured one. The behaviour still has to be tested, so it
   * is tested on an element that really is uncharacterized. The generic
   * bacterium has no potassium, and the honest answer there is still
   * null rather than a number.
   */
  test('is unavailable for an uncharacterized element', () => {
    assert.equal(criticalRatio('K', biomass('generic-bacterium'), 0.5), null);
    assert.equal(criticalRatio('Mg', biomass('generic-bacterium'), 0.5), null);
    // And yeast, which now has all five, answers for all five.
    for (const element of ['N', 'P', 'S', 'K', 'Mg'] as const) {
      assert.ok(
        criticalRatio(element, biomass('s-cerevisiae'), 0.5) !== null,
        `yeast should now answer for ${element}`,
      );
    }
  });
});

describe('limiting nutrient', () => {
  /**
   * And the potassium in that medium is a third of a percent away from
   * being the thing that runs out instead, which is the kind of result
   * this calculator exists to surface. It only appeared once Battley's
   * measured yeast composition replaced a three-element stand-in: a
   * composition with no potassium in it cannot report a potassium
   * limitation, it can only fail to mention one.
   */
  test('a standard yeast minimal medium is carbon-limited, but only just', () => {
    const analysis = analyseLimiting(
      medium(20, 5),
      biomass('s-cerevisiae'),
      0.5,
    );
    assert.equal(analysis.limiting, 'C');
    // 20 g/L glucose at a yield of 0.5 C-mol/C-mol.
    assert.ok(
      Math.abs(analysis.maxBiomassCmmolPerL! - 333) < 2,
      `${analysis.maxBiomassCmmolPerL}`,
    );
    // 26.16 g per C-mol of yeast, from the measured composition.
    assert.ok(
      Math.abs(analysis.maxBiomassGPerL! - 8.71) < 0.1,
      `${analysis.maxBiomassGPerL}`,
    );

    const potassium = analysis.budgets.find((b) => b.element === 'K');
    assert.ok(potassium?.ceilingCmmolPerL != null);
    assert.ok(
      Math.abs(potassium.ceilingCmmolPerL / analysis.maxBiomassCmmolPerL! - 1) < 0.01,
      `potassium should be within a percent of carbon, was ` +
        `${potassium.ceilingCmmolPerL} against ${analysis.maxBiomassCmmolPerL}`,
    );
    assert.ok(
      analysis.notes.some((n) => n.includes('co-limit')),
      analysis.notes.join(' | '),
    );
  });

  test('cutting the nitrogen source switches the limitation', () => {
    const analysis = analyseLimiting(
      medium(20, 0.5),
      biomass('s-cerevisiae'),
      0.5,
    );
    assert.equal(analysis.limiting, 'N');
    assert.ok(analysis.maxBiomassCmmolPerL! < 60);
  });

  test('the yield changes the answer, so it cannot be left implicit', () => {
    // At a low yield, carbon buys less biomass and nitrogen goes further.
    const low = analyseLimiting(medium(20, 2), biomass('s-cerevisiae'), 0.2);
    const high = analyseLimiting(medium(20, 2), biomass('s-cerevisiae'), 0.9);
    assert.equal(low.limiting, 'C');
    assert.equal(high.limiting, 'N');
  });

  /**
   * An element the composition does not characterize must be reported
   * as un-analyzed and never as non-limiting, because the two look the
   * same in a table and mean opposite things. Yeast used to be the
   * example and no longer is: Battley measured its phosphorus. The
   * generic bacterium has no potassium, so it is the example now.
   */
  test('an uncharacterized element is reported as un-analyzed, not as non-limiting', () => {
    const analysis = analyseLimiting(
      medium(20, 5),
      biomass('generic-bacterium'),
      0.5,
    );
    assert.ok(analysis.unanalysed.includes('K'), `${analysis.unanalysed}`);
    assert.ok(
      analysis.notes.some((n) => n.includes('could still be limiting')),
      JSON.stringify(analysis.notes),
    );
    const potassium = analysis.budgets.find((b) => b.element === 'K');
    assert.ok(potassium !== undefined);
    assert.equal(potassium.ceilingCmmolPerL, null);

    // Yeast, which now has all five, reports none of them as un-analyzed.
    const yeast = analyseLimiting(medium(20, 5), biomass('s-cerevisiae'), 0.5);
    assert.deepEqual([...yeast.unanalysed], []);
  });

  test('a near-tie is reported as co-limitation', () => {
    // Tune the nitrogen so the two ceilings land within 15%.
    const yeast = biomass('s-cerevisiae');
    const carbonCeiling = ((20 * 1000) / compound('glucose').molarMass) * 6 * 0.5;
    const neededN = carbonCeiling * yeast.N * 1.05;
    const grams =
      (neededN / 2) * (compound('ammonium-sulfate').molarMass / 1000);
    const analysis = analyseLimiting(medium(20, grams), yeast, 0.5);
    assert.ok(
      analysis.notes.some((n) => n.includes('co-limited')),
      JSON.stringify(analysis.notes),
    );
  });

  test('traces which compound supplied a limiting element', () => {
    const analysis = analyseLimiting(
      medium(20, 5),
      biomass('s-cerevisiae'),
      0.5,
    );
    const sulfur = analysis.budgets.find((b) => b.element === 'S');
    assert.ok(sulfur !== undefined);
    // Ammonium sulfate and magnesium sulfate both contribute.
    assert.equal(sulfur.contributors.length, 2);
    assert.equal(sulfur.contributors[0].id, 'ammonium-sulfate');
  });

  test('rejects a yield outside (0, 1]', () => {
    assert.throws(
      () => analyseLimiting(medium(20, 5), biomass('s-cerevisiae'), 50),
      /not a percentage/,
    );
    assert.throws(
      () => analyseLimiting(medium(20, 5), biomass('s-cerevisiae'), 0),
      RangeError,
    );
  });
});

describe('sensitivity to the composition', () => {
  test('yeast has no ranges, so there is nothing to vary', () => {
    const result = limitingSensitivity(
      medium(20, 5),
      biomass('s-cerevisiae'),
      0.5,
    );
    assert.equal(result.length, 0);
  });

  test('reports both ends of every published range', () => {
    const result = limitingSensitivity(
      medium(20, 5),
      biomass('generic-bacterium'),
      0.5,
    );
    assert.deepEqual(
      result.map((r) => r.element),
      ['P', 'S'],
    );
    for (const entry of result) {
      assert.ok(entry.range.high > entry.range.low);
      // A higher demand per C-mol supports less biomass, never more.
      assert.ok(
        entry.ceilingAtHighCmmolPerL! <= entry.ceilingAtLowCmmolPerL!,
        `${entry.element}: ${entry.ceilingAtLowCmmolPerL} -> ` +
          `${entry.ceilingAtHighCmmolPerL}`,
      );
    }
  });

  test('a phosphate-poor medium is where the spread decides the answer', () => {
    // Ten millimolar phosphate against 111 mM glucose: whether phosphorus or
    // carbon runs out first depends on which end of the published P range is
    // used, which is exactly the situation the caveat exists for.
    //
    // The window where the spread decides is narrow and it moved when the
    // P range was corrected from a weight to a molar basis: it used to be
    // around 12 mM and is now from about 6 to 11. That is the point of
    // pinning it. A test that only asked "does the range ever flip the
    // call" would have passed through the unit error without noticing.
    const components: MediumComponent[] = [
      {
        compound: compound('glucose'),
        mmolPerL: 111,
      },
      { compound: compound('ammonium-sulfate'), mmolPerL: 38 },
      { compound: compound('potassium-phosphate-monobasic'), mmolPerL: 10 },
    ];
    const result = limitingSensitivity(
      components,
      biomass('generic-bacterium'),
      0.5,
    );
    const phosphorus = result.find((r) => r.element === 'P')!;
    assert.ok(phosphorus.changesCall, 'expected the P range to flip the call');
    assert.equal(phosphorus.limitingAtLow, 'C');
    assert.equal(phosphorus.limitingAtHigh, 'P');

    // And the headline analysis must say so rather than reporting "C" flatly.
    const analysis = analyseLimiting(
      components,
      biomass('generic-bacterium'),
      0.5,
    );
    assert.equal(analysis.limiting, 'C');
    assert.ok(
      analysis.notes.some((n) => n.includes('not robust')),
      analysis.notes.join(' | '),
    );
  });

  test('a phosphate-rich medium is robust to the same spread', () => {
    const result = limitingSensitivity(
      medium(5, 5),
      biomass('generic-bacterium'),
      0.5,
    );
    for (const entry of result) {
      assert.equal(entry.changesCall, false, `${entry.element} flipped`);
    }
  });
});

describe('the worked example in the theory document', () => {
  // 02-limiting-nutrient.md quoted 8.25 g/L and a sulfur supply of
  // 40.1 mmol/L, both from before phosphorus, sulfur, potassium and
  // magnesium entered the compositions. Prose goes stale silently; this
  // makes it fail instead.
  const yeastMedium = () =>
    (
      [
        ['glucose', 20],
        ['ammonium-sulfate', 5],
        ['potassium-phosphate-monobasic', 1],
        ['magnesium-sulfate-heptahydrate', 0.5],
      ] as const
    ).map(([id, gPerL]) => ({
      compound: compound(id),
      mmolPerL: (gPerL * 1000) / compound(id).molarMass,
    }));

  test('is the medium the engine analyses', () => {
    const analysis = analyseLimiting(yeastMedium(), biomass('s-cerevisiae'), 0.5);
    assert.equal(analysis.limiting, 'C');
    assert.ok(Math.abs(analysis.maxBiomassCmmolPerL! - 333.0) < 0.5);
    assert.ok(Math.abs(analysis.maxBiomassGPerL! - 8.71) < 0.02);
    const sulfur = analysis.budgets.find((b) => b.element === 'S')!;
    assert.ok(Math.abs(sulfur.suppliedMmolPerL - 39.9) < 0.1, `${sulfur.suppliedMmolPerL}`);
  });

  // The point the document now makes: potassium is a third of a percent
  // from carbon, so naming a single winner would be false precision.
  test('is carbon- and potassium-limited together, not carbon-limited', () => {
    const analysis = analyseLimiting(yeastMedium(), biomass('s-cerevisiae'), 0.5);
    const ceiling = (element: string) =>
      analysis.budgets.find((b) => b.element === element)!.ceilingCmmolPerL!;
    assert.ok(Math.abs(ceiling('K') / ceiling('C') - 1) < 0.01, 'within one percent');
  });

  // And what it refuses: the generic bacterium carries no potassium or
  // magnesium, so those come back unanalysed rather than unlimiting.
  test('reports the elements a composition does not carry', () => {
    const analysis = analyseLimiting(yeastMedium(), biomass('generic-bacterium'), 0.5);
    assert.deepEqual([...analysis.unanalysed].sort(), ['K', 'Mg']);
  });
});
