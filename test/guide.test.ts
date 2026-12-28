import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { equalise } from '../src/core/carbon.ts';
import { analyseLimiting } from '../src/core/limiting.ts';
import { bufferRecipe } from '../src/core/solution.ts';
import { detectableEffect, replicatesNeeded } from '../src/core/design.ts';
import { steadyState } from '../src/core/chemostat.ts';
import { plateCount } from '../src/core/counting.ts';
import { biomass, compound } from '../src/core/library.ts';

/**
 * The guide is the only page on this site written to teach rather than to
 * calculate, which means every figure in it is typed by hand into prose
 * and cannot be recomputed when something changes.
 *
 * That is exactly the failure this project kept finding in itself: a
 * worked example stale in five figures, a ratio quoted as six that was
 * four and a half, an adaptation rate quoted as a tenth that was 7%. So
 * every number the guide states is read back out of the page here and
 * checked against the engine that produced it. If one drifts, this fails
 * before a reader meets it.
 */
const page = readFileSync(
  fileURLToPath(new URL('../web/guide.html', import.meta.url)),
  'utf8',
);

/** Whether the page states this text, ignoring how it is wrapped. */
function states(text: string): boolean {
  return page.replace(/\s+/g, ' ').includes(text);
}

describe('every figure the guide quotes', () => {
  test('step 1: the masses that match 10 g/L of glucose on carbon', () => {
    const recipe = equalise(
      compound('glucose'),
      { gPerL: 10 },
      [compound('ethanol'), compound('glycerol'), compound('sodium-acetate-trihydrate')],
      'carbon',
    );
    const byName = new Map(recipe.portions.map((p) => [p.compound.spec.id, p.gPerL]));
    assert.ok(states(`${byName.get('ethanol')!.toFixed(3)} g/L`), 'ethanol');
    assert.ok(states(`${byName.get('glycerol')!.toFixed(3)} g/L`), 'glycerol');
    const acetate = byName.get('sodium-acetate-trihydrate')!;
    assert.ok(states(`${acetate.toFixed(3)} g/L`), 'acetate');
    // And the two claims made about the acetate in words.
    assert.ok(states(`${(acetate / 10).toFixed(2)} times the mass`), 'the ratio');
    assert.ok(states(`${Math.round((10 / acetate) * 100)}% of the carbon`), 'the shortfall');
  });

  test('step 2: carbon and potassium a third of a percent apart', () => {
    const medium = (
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
    const analysis = analyseLimiting(medium, biomass('s-cerevisiae'), 0.5);
    const ceiling = (element: string) =>
      analysis.budgets.find((b) => b.element === element)!.ceilingCmmolPerL!;
    assert.ok(states(`${ceiling('C').toFixed(1)} C-mmol/L`), 'the carbon ceiling');
    assert.ok(states(`<b>${ceiling('K').toFixed(1)}</b>`), 'the potassium ceiling');
    assert.ok(Math.abs(ceiling('K') / ceiling('C') - 1) < 0.01, 'still within one percent');
  });

  test('step 3: what the uncorrected pKa makes you weigh', () => {
    const corrected = bufferRecipe(compound('citric-acid'), 6.4, 50, {
      ionicStrengthMolPerL: 0.1,
    });
    const tabulated = bufferRecipe(compound('citric-acid'), 6.4, 50, {
      ionicStrengthMolPerL: 0,
    });
    assert.ok(states(`${tabulated.acidMmolPerL.toFixed(1)} mmol/L acid`), 'uncorrected');
    assert.ok(states(`${corrected.acidMmolPerL.toFixed(1)} mmol/L acid`), 'corrected');
    const ratio = tabulated.acidMmolPerL / corrected.acidMmolPerL;
    assert.ok(states(`${ratio.toFixed(2)} times as much acid`), `the ratio was ${ratio}`);
  });

  test('step 5: what triplicate detects, and what each effect costs', () => {
    const spread = { coefficientOfVariation: 0.1, power: 0.8, alpha: 0.05, comparisons: 1 };
    const detects = detectableEffect({ replicates: 3, ...spread });
    assert.ok(states(`detects a ${Math.round(detects * 100)}% difference`), 'the headline');
    for (const [effect, replicates] of [
      [0.31, 3],
      [0.3, 4],
      [0.2, 6],
    ] as const) {
      const plan = replicatesNeeded({ effect, ...spread });
      assert.equal(plan.replicates, replicates, `${effect} needs ${plan.replicates}`);
      assert.ok(states(`a ${Math.round(effect * 100)}% difference`), `${effect} in the text`);
    }
  });

  test('step 7: the residual that ignores the feed, and the biomass that does not', () => {
    const parameters = { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 };
    const low = steadyState(parameters, { dilutionRatePerHour: 0.2, feed: 2000 });
    const high = steadyState(parameters, { dilutionRatePerHour: 0.2, feed: 10000 });
    assert.equal(
      low.residualSubstrate!.toFixed(2),
      high.residualSubstrate!.toFixed(2),
      'the residual must not move with the feed',
    );
    assert.ok(states(`${low.residualSubstrate!.toFixed(2)} mg/L of substrate`), 'the residual');
    assert.ok(
      states(`from ${low.biomass!.toFixed(0)} to ${high.biomass!.toFixed(0)} mg/L`),
      'the biomass',
    );
  });

  test('step 8: why a countable plate holds between 30 and 300', () => {
    for (const colonies of [15, 50, 300]) {
      const count = plateCount({ colonies, volumeMl: 0.1, dilutionFactor: 1e4 });
      const halfWidth =
        (100 * (count.interval.high - count.interval.low)) / 2 / count.cfuPerMl;
      assert.ok(
        states(`&plusmn;${halfWidth.toFixed(1)}%`),
        `${colonies} colonies is ${halfWidth.toFixed(1)}%`,
      );
    }
  });
});

describe('the guide as a page', () => {
  // Its whole premise is handing the reader a calculator with the example
  // already in it, so a link that has rotted takes the premise with it.
  test('links only to pages that exist', () => {
    const local = [...page.matchAll(/href="([^"#:]+\.html)/g)].map((m) => m[1]);
    assert.ok(local.length > 8, `found ${local.length} local links`);
    for (const name of new Set(local)) {
      assert.doesNotThrow(
        () => readFileSync(fileURLToPath(new URL(`../web/${name}`, import.meta.url))),
        `guide.html links to ${name}, which does not exist`,
      );
    }
  });

  test('is reachable from every other page', () => {
    for (const name of [
      'index', 'design', 'carbon', 'buffers', 'stocks', 'limiting',
      'counting', 'transfer', 'chemostat', 'lookup', 'record',
    ]) {
      const other = readFileSync(
        fileURLToPath(new URL(`../web/${name}.html`, import.meta.url)),
        'utf8',
      );
      assert.ok(other.includes('guide.html'), `${name}.html does not link to the guide`);
    }
  });
});
