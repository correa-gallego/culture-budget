import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MINIMUM_PIPETTE_ML,
  defaultSterilisation,
  planBatch,
  prepareStock,
  rescaleBatch,
  type BatchComponent,
} from '../src/core/stock.ts';
import { compound } from '../src/core/library.ts';

describe('preparing a stock', () => {
  test('weighs the hydrate as the hydrate', () => {
    // 1 M, 100 mL of the trihydrate is 0.1 mol x 136.08 g/mol = 13.608 g.
    // The anhydrous salt would be 8.203 g. Weighing one as the other is the
    // 1.66-fold error the whole project exists to catch.
    const stock = prepareStock({
      compound: compound('sodium-acetate-trihydrate'),
      mmolPerL: 1000,
      volumeMl: 100,
    });
    assert.ok(Math.abs(stock.grams - 13.608) < 0.001, `${stock.grams}`);
    assert.ok(
      stock.warnings.some((w) => w.includes('8.203 g')),
      stock.warnings.join(' | '),
    );
  });

  test('a liquid is measured, not weighed', () => {
    // 1 M, 100 mL of glycerol is 9.209 g, which is 7.302 mL at 1.2613 g/mL.
    const stock = prepareStock({
      compound: compound('glycerol'),
      mmolPerL: 1000,
      volumeMl: 100,
    });
    assert.ok(Math.abs(stock.grams - 9.209) < 0.001, `${stock.grams}`);
    assert.ok(Math.abs(stock.millilitres! - 7.302) < 0.001, `${stock.millilitres}`);
  });

  test('a solid reports no volume', () => {
    const stock = prepareStock({
      compound: compound('glucose'),
      mmolPerL: 1000,
      volumeMl: 100,
    });
    assert.equal(stock.millilitres, null);
  });

  test('checks the stock against solubility', () => {
    // Glucose dissolves to 479 g/L at 20 C. A 2 M stock is 360 g/L: fine.
    // A 3 M stock is 540 g/L: it will not dissolve.
    const fine = prepareStock({
      compound: compound('glucose'),
      mmolPerL: 2000,
      volumeMl: 50,
    });
    assert.equal(fine.dissolves, 'yes');

    const tooMuch = prepareStock({
      compound: compound('glucose'),
      mmolPerL: 3000,
      volumeMl: 50,
    });
    assert.equal(tooMuch.dissolves, 'no');
    assert.ok(
      tooMuch.warnings.some((w) => w.includes('will not dissolve')),
      tooMuch.warnings.join(' | '),
    );
  });

  test('warns near the solubility limit, before it is exceeded', () => {
    // 2.5 M glucose is 450 g/L against a limit of 479: it dissolves warm and
    // crystallises cold, which is worth saying before the cold room says it.
    const near = prepareStock({
      compound: compound('glucose'),
      mmolPerL: 2500,
      volumeMl: 50,
    });
    assert.equal(near.dissolves, 'yes');
    assert.ok(
      near.warnings.some((w) => w.includes('crystallize')),
      near.warnings.join(' | '),
    );
  });

  test('says when solubility is simply unknown', () => {
    const unknown = prepareStock({
      compound: compound('sodium-acetate-trihydrate'),
      mmolPerL: 1000,
      volumeMl: 100,
    });
    assert.equal(unknown.dissolves, 'unknown');
    assert.ok(unknown.warnings.some((w) => w.includes('No solubility')));
  });

  test('reports the fold concentration when a final is given', () => {
    const stock = prepareStock({
      compound: compound('glucose'),
      mmolPerL: 2000,
      volumeMl: 50,
      finalMmolPerL: 100,
    });
    assert.equal(stock.foldConcentration, 20);
  });

  test('refuses a stock weaker than the medium it must make', () => {
    assert.throws(
      () =>
        prepareStock({
          compound: compound('glucose'),
          mmolPerL: 50,
          volumeMl: 50,
          finalMmolPerL: 100,
        }),
      /has to be the more concentrated/,
    );
  });
});

describe('sterilisation', () => {
  test('sugars and polyols are filtered, mineral salts autoclaved', () => {
    assert.equal(defaultSterilisation(compound('glucose')), 'filter');
    assert.equal(defaultSterilisation(compound('sucrose')), 'filter');
    assert.equal(defaultSterilisation(compound('glycerol')), 'filter');
    assert.equal(
      defaultSterilisation(compound('potassium-phosphate-monobasic')),
      'autoclave',
    );
    assert.equal(defaultSterilisation(compound('sodium-chloride')), 'autoclave');
  });

  test('a batch separates the two and says why the order matters', () => {
    const plan = planBatch({
      volumeMl: 1000,
      components: [
        {
          compound: compound('glucose'),
          stockMmolPerL: 2000,
          finalMmolPerL: 111,
        },
        {
          compound: compound('potassium-phosphate-monobasic'),
          stockMmolPerL: 1000,
          finalMmolPerL: 22,
        },
      ],
    });
    assert.equal(plan.filter.length, 1);
    assert.equal(plan.autoclave.length, 1);
    assert.equal(plan.filter[0].compound.spec.id, 'glucose');
    assert.ok(
      plan.warnings.some((w) => w.includes('after the autoclaved base')),
      plan.warnings.join(' | '),
    );
  });

  test('an explicit choice overrides the class default', () => {
    const plan = planBatch({
      volumeMl: 1000,
      components: [
        {
          compound: compound('glucose'),
          stockMmolPerL: 2000,
          finalMmolPerL: 111,
          sterilisation: 'autoclave',
        },
      ],
    });
    assert.equal(plan.autoclave.length, 1);
    assert.equal(plan.filter.length, 0);
  });
});

describe('planning a batch', () => {
  function m9Stocks(): BatchComponent[] {
    return [
      { compound: compound('glucose'), stockMmolPerL: 2000, finalMmolPerL: 111 },
      {
        compound: compound('ammonium-chloride'),
        stockMmolPerL: 1000,
        finalMmolPerL: 18.7,
      },
      {
        compound: compound('potassium-phosphate-monobasic'),
        stockMmolPerL: 1000,
        finalMmolPerL: 22,
      },
      {
        compound: compound('magnesium-sulfate-heptahydrate'),
        stockMmolPerL: 1000,
        finalMmolPerL: 2,
      },
    ];
  }

  test('aliquots and diluent add up to the batch volume', () => {
    const plan = planBatch({ volumeMl: 1000, components: m9Stocks() });
    const added = plan.aliquots.reduce((sum, a) => sum + a.volumeMl, 0);
    assert.ok(Math.abs(added + plan.diluentMl - 1000) < 1e-9);
  });

  test('each aliquot is the batch volume over the fold dilution', () => {
    const plan = planBatch({ volumeMl: 1000, components: m9Stocks() });
    const glucose = plan.aliquots[0];
    assert.ok(Math.abs(glucose.volumeMl - 55.5) < 1e-9, `${glucose.volumeMl}`);
    assert.ok(Math.abs(glucose.fold - 2000 / 111) < 1e-9);
  });

  test('refuses a final concentration above the stock', () => {
    assert.throws(
      () =>
        planBatch({
          volumeMl: 100,
          components: [
            {
              compound: compound('glucose'),
              stockMmolPerL: 100,
              finalMmolPerL: 200,
            },
          ],
        }),
      /exceeds the stock/,
    );
  });

  test('warns when the stocks are barely concentrates', () => {
    const plan = planBatch({
      volumeMl: 100,
      components: [
        { compound: compound('glucose'), stockMmolPerL: 150, finalMmolPerL: 111 },
      ],
    });
    assert.ok(
      plan.warnings.some((w) => w.includes('barely concentrates')),
      plan.warnings.join(' | '),
    );
  });
});

describe('the pipetting floor', () => {
  test('a trace component in a small batch falls below it', () => {
    // 10 uM final from a 1 M stock into 10 mL is 0.1 uL: correct arithmetic,
    // impossible at the bench.
    const plan = planBatch({
      volumeMl: 10,
      components: [
        {
          compound: compound('magnesium-sulfate-heptahydrate'),
          stockMmolPerL: 1000,
          finalMmolPerL: 0.01,
        },
      ],
    });
    const aliquot = plan.aliquots[0];
    assert.ok(Math.abs(aliquot.volumeMl - 0.0001) < 1e-12);
    assert.equal(aliquot.belowPipetteFloor, true);
  });

  test('and is given an intermediate that actually fixes it', () => {
    const plan = planBatch({
      volumeMl: 10,
      components: [
        {
          compound: compound('magnesium-sulfate-heptahydrate'),
          stockMmolPerL: 1000,
          finalMmolPerL: 0.01,
        },
      ],
    });
    const intermediate = plan.aliquots[0].intermediate!;
    assert.ok(intermediate !== null);

    // The suggested aliquot must clear the floor with room to spare, and the
    // arithmetic must be self-consistent: diluting the stock by `fold` and
    // taking `aliquotMl` must deliver the requested final concentration.
    assert.ok(intermediate.aliquotMl >= DEFAULT_MINIMUM_PIPETTE_ML);
    assert.equal(intermediate.mmolPerL, 1000 / intermediate.fold);
    const delivered = (intermediate.aliquotMl * intermediate.mmolPerL) / 10;
    assert.ok(Math.abs(delivered - 0.01) < 1e-12, `${delivered}`);

    // And making the intermediate must not itself need a sub-floor transfer.
    assert.ok(intermediate.fromStockMl >= DEFAULT_MINIMUM_PIPETTE_ML);
    assert.ok(
      Math.abs(
        intermediate.fromStockMl + intermediate.diluentMl -
          intermediate.makeVolumeMl,
      ) < 1e-12,
    );
  });

  test('a steep intermediate is flagged for splitting in two', () => {
    const plan = planBatch({
      volumeMl: 10,
      components: [
        {
          compound: compound('magnesium-sulfate-heptahydrate'),
          stockMmolPerL: 1000,
          finalMmolPerL: 0.01,
        },
      ],
    });
    const aliquot = plan.aliquots[0];
    assert.equal(aliquot.intermediate!.singleStep, false);
    assert.ok(
      aliquot.warnings.some((w) => w.includes('split it into two')),
      aliquot.warnings.join(' | '),
    );
  });

  test('says plainly when no round dilution can rescue the plan', () => {
    const plan = planBatch({
      volumeMl: 10,
      components: [
        {
          compound: compound('magnesium-sulfate-heptahydrate'),
          stockMmolPerL: 1000,
          finalMmolPerL: 0.0001,
        },
      ],
    });
    assert.equal(plan.aliquots[0].intermediate, null);
    assert.ok(
      plan.aliquots[0].warnings.some((w) => w.includes('No round intermediate')),
      plan.aliquots[0].warnings.join(' | '),
    );
  });

  test('a large enough batch needs no intermediate at all', () => {
    const plan = planBatch({
      volumeMl: 1000,
      components: [
        {
          compound: compound('magnesium-sulfate-heptahydrate'),
          stockMmolPerL: 1000,
          finalMmolPerL: 0.01,
        },
      ],
    });
    assert.equal(plan.aliquots[0].belowPipetteFloor, false);
    assert.equal(plan.aliquots[0].intermediate, null);
  });
});

describe('rescaling', () => {
  test('scaling down re-checks the floor rather than scaling the volumes', () => {
    // This is the reason rescaleBatch rebuilds the plan: the aliquots scale
    // linearly but the pipette does not, so a plan that works at 1 L can
    // become unexecutable at 10 mL.
    const components: BatchComponent[] = [
      {
        compound: compound('magnesium-sulfate-heptahydrate'),
        stockMmolPerL: 1000,
        finalMmolPerL: 0.01,
      },
    ];
    const large = planBatch({ volumeMl: 1000, components });
    assert.equal(large.aliquots[0].belowPipetteFloor, false);

    const small = rescaleBatch(large, 10);
    assert.equal(small.aliquots[0].belowPipetteFloor, true);
    assert.ok(small.aliquots[0].intermediate !== null);
  });

  test('preserves the sterilisation choices', () => {
    const large = planBatch({
      volumeMl: 1000,
      components: [
        {
          compound: compound('glucose'),
          stockMmolPerL: 2000,
          finalMmolPerL: 111,
          sterilisation: 'autoclave',
        },
      ],
    });
    assert.equal(rescaleBatch(large, 100).autoclave.length, 1);
  });

  test('volumes scale linearly', () => {
    const components: BatchComponent[] = [
      { compound: compound('glucose'), stockMmolPerL: 2000, finalMmolPerL: 111 },
    ];
    const large = planBatch({ volumeMl: 1000, components });
    const small = rescaleBatch(large, 100);
    assert.ok(
      Math.abs(large.aliquots[0].volumeMl / 10 - small.aliquots[0].volumeMl) <
        1e-12,
    );
  });
});
