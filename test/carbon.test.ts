import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  dissipationPerCmolBiomass, equalise, resolveTarget
} from '../src/core/carbon.ts';
import { anhydrousMolarMass, buildCompound } from '../src/core/compound.ts';
import { compound } from '../src/core/library.ts';

const glucose = () => compound('glucose');

describe('equalising on carbon', () => {
  test('reproduces the published worked example', () => {
    // External check: the Foreman Lab carbon source growth assay sets a
    // target of 16.67 mmol C/L, equal to 0.5 g/L glucose, and reports
    // 0.742 g/L for sodium DL-malate. Neither number was computed here.
    const recipe = equalise(
      glucose(),
      { gPerL: 0.5 },
      [compound('disodium-malate')],
      'carbon',
    );

    assert.ok(
      Math.abs(recipe.reference.mmolCarbonPerL - 16.67) < 0.03,
      `reference carbon ${recipe.reference.mmolCarbonPerL}`,
    );
    const malate = recipe.portions[0];
    assert.ok(
      Math.abs(malate.gPerL - 0.742) < 0.002,
      `malate ${malate.gPerL} g/L`,
    );
  });

  test('matches the hand-checked glucose, glycerol and ethanol set', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('glycerol'), compound('ethanol')],
      'carbon',
    );

    assert.ok(Math.abs(recipe.reference.mmolCarbonPerL - 333.0) < 0.5);
    const [glycerol, ethanol] = recipe.portions;
    assert.ok(Math.abs(glycerol.gPerL - 10.224) < 0.005, `${glycerol.gPerL}`);
    assert.ok(Math.abs(ethanol.gPerL - 7.672) < 0.005, `${ethanol.gPerL}`);

    // Carbon matched exactly, electrons deliberately not.
    for (const portion of recipe.portions) {
      assert.ok(Math.abs(portion.carbonRelative - 1) < 1e-9);
    }
    assert.ok(Math.abs(glycerol.electronsRelative! - 7 / 6) < 1e-9);
    assert.ok(Math.abs(ethanol.electronsRelative! - 1.5) < 1e-9);
  });

  test('warns that equal carbon is not equal reducing power', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('ethanol')],
      'carbon',
    );
    assert.ok(
      recipe.warnings.some((w) => w.message.includes('reducing power')),
      JSON.stringify(recipe.warnings),
    );
  });
});

describe('the hydrate trap', () => {
  test('sodium acetate trihydrate needs 22.66 g/L to match 10 g/L glucose', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [
        compound('acetic-acid'),
        compound('sodium-acetate'),
        compound('sodium-acetate-trihydrate'),
      ],
      'carbon',
    );
    const [acid, anhydrous, trihydrate] = recipe.portions;
    assert.ok(Math.abs(acid.gPerL - 10.0) < 0.01, `${acid.gPerL}`);
    assert.ok(Math.abs(anhydrous.gPerL - 13.66) < 0.01, `${anhydrous.gPerL}`);
    assert.ok(Math.abs(trihydrate.gPerL - 22.66) < 0.01, `${trihydrate.gPerL}`);
  });

  test('weighing 10 g/L of the trihydrate delivers 44% of the carbon', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('sodium-acetate-trihydrate')],
      'mass',
    );
    const trihydrate = recipe.portions[0];
    assert.ok(Math.abs(trihydrate.gPerL - 10) < 1e-9, 'same mass by construction');
    assert.ok(
      Math.abs(trihydrate.carbonRelative - 0.441) < 0.002,
      `${trihydrate.carbonRelative}`,
    );
    // And the recipe says so, at error severity.
    assert.ok(
      recipe.warnings.some(
        (w) => w.severity === 'error' && w.message.includes('confounded'),
      ),
      JSON.stringify(recipe.warnings),
    );
  });

  test('every hydrate carries a hydration notice', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('sodium-acetate-trihydrate')],
      'carbon',
    );
    assert.ok(
      recipe.portions[0].warnings.some((w) => w.kind === 'hydrate'),
    );
  });
});

describe('equalising on electrons', () => {
  test('ethanol drops to two thirds of its equal-carbon dose', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('ethanol'), compound('glycerol')],
      'electrons',
    );
    const [ethanol, glycerol] = recipe.portions;
    // gamma 6 against glucose's 4: two thirds of the carbon.
    assert.ok(Math.abs(ethanol.carbonRelative - 2 / 3) < 1e-9);
    assert.ok(Math.abs(glycerol.carbonRelative - 6 / 7) < 1e-9);
    for (const portion of recipe.portions) {
      assert.ok(Math.abs(portion.electronsRelative! - 1) < 1e-9);
    }
    assert.ok(Math.abs(ethanol.gPerL - 5.114) < 0.005, `${ethanol.gPerL}`);
  });

  test('refuses when the degree of reduction is unknown', () => {
    const ferric = buildCompound({
      id: 'ferric-citrate',
      name: 'Ferric citrate',
      formula: 'C6H5FeO7',
    });
    assert.throws(
      () => equalise(glucose(), { gPerL: 10 }, [ferric], 'electrons'),
      /ambiguous/,
    );
    // Carbon still works, with a warning attached.
    const recipe = equalise(glucose(), { gPerL: 10 }, [ferric], 'carbon');
    assert.ok(
      recipe.portions[0].warnings.some((w) => w.kind === 'ambiguous-gamma'),
    );
  });
});

describe('counterions and osmolality', () => {
  test('reports the sodium load an acetate recipe smuggles in', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('sodium-acetate-trihydrate')],
      'carbon',
    );
    const acetate = recipe.portions[0];
    assert.ok(Math.abs(acetate.alkaliMmolPerL - 166.5) < 0.5);
    assert.equal(recipe.reference.alkaliMmolPerL, 0);
    assert.ok(acetate.warnings.some((w) => w.kind === 'counterion'));
  });

  test('flags the osmolality spread across treatments', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('sodium-acetate-trihydrate')],
      'carbon',
    );
    // 55.5 mOsm/L from glucose against 333 from the acetate salt.
    assert.ok(Math.abs(recipe.reference.mOsmPerL - 55.5) < 0.5);
    assert.ok(Math.abs(recipe.portions[0].mOsmPerL - 333) < 1);
    assert.ok(
      recipe.warnings.some((w) => w.message.includes('Osmolality')),
      JSON.stringify(recipe.warnings),
    );
  });
});

describe('purity and solubility', () => {
  test('purity raises the mass to weigh without changing the dose', () => {
    const pure = buildCompound({
      id: 'x-pure',
      name: 'Test substrate',
      formula: 'C6H12O6',
    });
    const impure = buildCompound({
      id: 'x-90',
      name: 'Test substrate, 90%',
      formula: 'C6H12O6',
      purity: 0.9,
    });
    const recipe = equalise(pure, { gPerL: 10 }, [impure], 'carbon');
    assert.ok(Math.abs(recipe.portions[0].gPerL - 10 / 0.9) < 1e-9);
    assert.ok(Math.abs(recipe.portions[0].carbonRelative - 1) < 1e-9);
  });

  test('an insoluble recipe is an error, not a footnote', () => {
    const limited = buildCompound({
      id: 'x-insoluble',
      name: 'Barely soluble substrate',
      formula: 'C6H12O6',
      solubility: { gPerL: 5, celsius: 25 },
    });
    const recipe = equalise(glucose(), { gPerL: 10 }, [limited], 'carbon');
    const warning = recipe.portions[0].warnings.find(
      (w) => w.kind === 'solubility',
    );
    assert.ok(warning !== undefined);
    assert.equal(warning.severity, 'error');
  });

  test('purity is applied when reading a target in g/L', () => {
    const impure = buildCompound({
      id: 'x-50',
      name: 'Half pure',
      formula: 'C6H12O6',
      purity: 0.5,
    });
    // 10 g/L of a 50% material is 5 g/L of compound.
    const mmol = resolveTarget(impure, { gPerL: 10 });
    assert.ok(Math.abs(mmol - (5 * 1000) / 180.156) < 0.01, `${mmol}`);
  });
});

describe('input validation', () => {
  test('requires exactly one target unit', () => {
    assert.throws(() => resolveTarget(glucose(), {}), /exactly one/);
    assert.throws(
      () => resolveTarget(glucose(), { gPerL: 1, mmolPerL: 1 }),
      /exactly one/,
    );
  });

  test('rejects a carbon-free compound as a carbon source', () => {
    assert.throws(
      () =>
        equalise(glucose(), { gPerL: 10 }, [compound('ammonium-sulfate')], 'carbon'),
      /no carbon/,
    );
  });

  test('rejects negative targets', () => {
    assert.throws(() => resolveTarget(glucose(), { gPerL: -1 }), RangeError);
  });
});

describe('liquid reagents', () => {
  test('a liquid reports millilitres, a solid does not', () => {
    const recipe = equalise(
      compound('glucose'),
      { gPerL: 10 },
      [compound('glycerol'), compound('ethanol'), compound('sucrose')],
      'carbon',
    );
    const byId = new Map(
      [recipe.reference, ...recipe.portions].map((p) => [p.compound.spec.id, p]),
    );

    // Glucose and sucrose are weighed.
    assert.equal(byId.get('glucose')!.mlPerL, null);
    assert.equal(byId.get('sucrose')!.mlPerL, null);

    // Ethanol at 7.672 g/L is 9.72 mL/L at 0.7893 g/mL.
    const ethanol = byId.get('ethanol')!;
    assert.ok(Math.abs(ethanol.gPerL - 7.672) < 0.01, `${ethanol.gPerL}`);
    assert.ok(Math.abs(ethanol.mlPerL! - 9.72) < 0.01, `${ethanol.mlPerL}`);

    // Glycerol at 10.224 g/L is 8.11 mL/L at 1.2613 g/mL.
    const glycerol = byId.get('glycerol')!;
    assert.ok(Math.abs(glycerol.mlPerL! - 8.106) < 0.01, `${glycerol.mlPerL}`);
  });

  test('the volume follows the mass, so carbon is still matched', () => {
    // The millilitre figure is a convenience, not a second calculation: it
    // must be exactly the mass divided by the density, or the two numbers on
    // the recipe card would disagree.
    const recipe = equalise(
      compound('glucose'),
      { mmolCarbonPerL: 100 },
      [compound('ethanol')],
      'carbon',
    );
    const ethanol = recipe.portions[0];
    assert.equal(ethanol.mlPerL, ethanol.gPerL / 0.7893);
    assert.ok(Math.abs(ethanol.mmolCarbonPerL - 100) < 1e-9);
  });

  test('a liquid carries a warning telling you not to weigh it', () => {
    const recipe = equalise(
      compound('glucose'),
      { gPerL: 10 },
      [compound('ethanol')],
      'carbon',
    );
    const warning = recipe.portions[0].warnings.find(
      (w) => w.kind === 'volumetric',
    );
    assert.ok(warning !== undefined, 'expected a volumetric warning');
    assert.match(warning.message, /9\.72 mL\/L/);
    assert.match(warning.messageEs, /mide 9\.72 mL\/L/);
  });
});

describe('what a carbon source costs to grow on', () => {
  /**
   * Heijnen and van Dijken's Table VE, aerobic heterotrophic growth, with
   * the carbon number of each substrate and the degree of reduction and
   * dissipation the authors report. The correlation is tested against the
   * data it was fitted to, which is the weakest kind of test, so what is
   * asserted is not agreement but the authors' own claim about the
   * agreement: that equation (1) gives the value "with 30% error".
   *
   * Reproducing their stated accuracy is the evidence that the equation
   * has been transcribed correctly from the paper. An error of 5% would
   * be as suspicious as an error of 100%.
   */
  const tableVE: readonly (readonly [string, number, number, number])[] = [
    ['oxalate', 2, 1, 1399],
    ['formate', 1, 2, 933],
    ['malate', 4, 3, 429],
    ['citrate', 6, 3, 442],
    ['succinate', 4, 3.5, 467],
    ['gluconate', 6, 3.666, 371],
    ['glucose', 6, 4, 308],
    ['lactate', 3, 4, 394],
    ['acetate', 2, 4, 557],
    ['formaldehyde', 1, 4, 587],
    ['mannitol', 6, 4.333, 433],
    ['glycerol', 3, 4.666, 335],
    ['propionate', 3, 4.666, 556],
    ['acetone', 3, 5.33, 813],
    ['ethanol', 2, 6, 765],
    ['methanol', 1, 6, 809],
    ['propanol', 3, 6, 658],
    ['butane', 4, 6.5, 1061],
    ['methane', 1, 8, 1011],
  ];

  test("reproduces the authors' own stated accuracy on their own table", () => {
    const errors = tableVE.map(([, carbons, gamma, measured]) =>
      Math.abs(
        Math.log(dissipationPerCmolBiomass(carbons, gamma).kJPerCmolBiomass / measured),
      ),
    );
    const mean = errors.reduce((a, b) => a + b, 0) / errors.length;
    assert.ok(
      mean > 0.15 && mean < 0.35,
      `the paper claims 30% error; the implementation gives ${(mean * 100).toFixed(0)}%`,
    );
    // And nothing is wildly off, which a transcription error would make it.
    assert.ok(
      Math.max(...errors) < 0.7,
      `worst case ${(Math.max(...errors) * 100).toFixed(0)}%`,
    );
  });

  // The shape of the correlation, independent of the fit: a source further
  // from the degree of reduction of biomass costs more to grow on, and a
  // one-carbon source costs more than a six-carbon one at the same gamma.
  test('is cheapest near the degree of reduction of biomass', () => {
    const at = (gamma: number) => dissipationPerCmolBiomass(6, gamma).kJPerCmolBiomass;
    assert.ok(at(3.8) < at(2));
    assert.ok(at(3.8) < at(6));
    assert.ok(at(3.8) < at(8));
  });

  test('a short carbon chain costs more than a long one', () => {
    const at = (carbons: number) =>
      dissipationPerCmolBiomass(carbons, 4).kJPerCmolBiomass;
    assert.ok(at(1) > at(2));
    assert.ok(at(2) > at(3));
    assert.ok(at(3) > at(6));
  });

  /**
   * Equal carbon is not equal energy, which is the point of computing
   * this on the carbon page at all. Glucose and acetate carry the same
   * degree of reduction, so they carry the same electrons per carbon,
   * and they still differ by most of a factor of two in what a cell has
   * to throw away to grow on them.
   */
  test('separates two sources that the electron count cannot', () => {
    const glucose = dissipationPerCmolBiomass(6, 4).kJPerCmolBiomass;
    const acetate = dissipationPerCmolBiomass(2, 4).kJPerCmolBiomass;
    assert.ok(acetate > glucose * 1.5, `${acetate} against ${glucose}`);
  });

  test('says what it cannot distinguish, and where it is extrapolating', () => {
    const ordinary = dissipationPerCmolBiomass(6, 4);
    assert.ok(ordinary.warnings.some((w) => w.includes('30% error')));
    assert.ok(ordinary.warnings.some((w) => w.includes('reversed electron transport')));
    assert.ok(!ordinary.warnings.some((w) => w.includes('extrapolation')));

    const long = dissipationPerCmolBiomass(16, 6);
    assert.ok(long.warnings.some((w) => w.includes('extrapolation')));
  });

  test('refuses an inorganic carbon source', () => {
    assert.throws(() => dissipationPerCmolBiomass(0, 0), RangeError);
    assert.throws(() => dissipationPerCmolBiomass(6, Number.NaN), RangeError);
  });
});

describe('the figures the README and docs/theory/01 quote', () => {
  /**
   * The README's lead figure and the hydrate table in
   * 01-carbon-equivalence.md are both quoted in prose, and the README's
   * screenshot had already gone stale once by two whole calculators.
   * These pin the numbers the sentences rest on.
   *
   * One of them was wrong when audited on 28 December 2026: the README
   * said the anhydrous molar mass derived from PubChem's condensed
   * formula for sodium acetate trihydrate was "14% out". It is 66% out.
   * 14% is trisodium citrate dihydrate, a different compound from the
   * one the sentence is about.
   */
  const SOURCES = [
    'glucose',
    'glycerol',
    'ethanol',
    'acetic-acid',
    'sodium-acetate',
    'sodium-acetate-trihydrate',
  ] as const;

  /** mmol C/L delivered by 10 g/L of a compound. */
  const carbonAt10 = (id: string) => {
    const c = compound(id);
    return (10 * 1000 * c.carbons) / c.molarMass;
  };

  test('10 g/L of glucose is 333 mmol C/L and 4.00 g C/L', () => {
    const recipe = equalise(glucose(), { gPerL: 10 }, [], 'carbon');
    assert.ok(Math.abs(recipe.reference.mmolCarbonPerL - 333) < 0.5);
    const gramsCarbon = (recipe.reference.mmolCarbonPerL * 12.011) / 1000;
    assert.ok(Math.abs(gramsCarbon - 4.0) < 0.01, `${gramsCarbon}`);
  });

  test('carbon at the same mass runs from 44% to 130% of glucose', () => {
    const reference = carbonAt10('glucose');
    const shares = SOURCES.map((id) => (100 * carbonAt10(id)) / reference);
    assert.ok(Math.abs(Math.min(...shares) - 44) < 0.5, `low ${Math.min(...shares)}`);
    assert.ok(Math.abs(Math.max(...shares) - 130) < 0.5, `high ${Math.max(...shares)}`);
    // And the 44% is sodium acetate trihydrate, which is the compound the
    // README names: penalised twice, by three waters and by a sodium.
    const trihydrate = (100 * carbonAt10('sodium-acetate-trihydrate')) / reference;
    assert.ok(Math.abs(trihydrate - 44) < 0.5, `${trihydrate}`);
  });

  test('the mass that matches it runs from 7.67 to 22.66 g/L', () => {
    const masses = SOURCES.map((id) => {
      const c = compound(id);
      return (carbonAt10('glucose') / 1000 / c.carbons) * c.molarMass;
    });
    assert.ok(Math.abs(Math.min(...masses) - 7.67) < 0.01, `low ${Math.min(...masses)}`);
    assert.ok(Math.abs(Math.max(...masses) - 22.66) < 0.01, `high ${Math.max(...masses)}`);
  });

  test('electrons then run from 100% to 150%', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      SOURCES.slice(1).map((id) => compound(id)),
      'carbon',
    );
    const shares = [recipe.reference, ...recipe.portions].map(
      (portion) => (100 * portion.mmolElectronsPerL!) / recipe.reference.mmolElectronsPerL!,
    );
    assert.ok(Math.abs(Math.min(...shares) - 100) < 0.5, `low ${Math.min(...shares)}`);
    assert.ok(Math.abs(Math.max(...shares) - 150) < 0.5, `high ${Math.max(...shares)}`);
  });

  test('22.66 g/L of the trihydrate brings 166 mmol/L of sodium', () => {
    const recipe = equalise(
      glucose(),
      { gPerL: 10 },
      [compound('sodium-acetate-trihydrate')],
      'carbon',
    );
    const portion = recipe.portions[0];
    assert.ok(Math.abs(portion.gPerL - 22.66) < 0.01, `${portion.gPerL}`);
    assert.ok(Math.abs(portion.alkaliMmolPerL - 166) < 1, `${portion.alkaliMmolPerL}`);
    // And six times the osmolality of the glucose treatment.
    const ratio = portion.mOsmPerL / recipe.reference.mOsmPerL;
    assert.ok(Math.abs(ratio - 6) < 0.1, `osmolality ratio ${ratio}`);
    assert.ok(Math.abs(recipe.reference.mOsmPerL - 55.5) < 0.1, 'glucose 55.5 mOsm/L');
    assert.ok(Math.abs(portion.mOsmPerL - 333) < 1, 'trihydrate 333 mOsm/L');
  });

  test('the hydrate table is the mass penalty the engine computes', () => {
    const expected: ReadonlyArray<readonly [string, number]> = [
      ['magnesium-sulfate-heptahydrate', 2.048],
      ['disodium-succinate-hexahydrate', 1.667],
      ['sodium-acetate-trihydrate', 1.659],
      ['raffinose-pentahydrate', 1.179],
      ['trisodium-citrate-dihydrate', 1.14],
      ['trehalose-dihydrate', 1.105],
      ['glucose-monohydrate', 1.1],
      ['maltose-monohydrate', 1.053],
      ['lactose-monohydrate', 1.053],
    ];
    for (const [id, factor] of expected) {
      const c = compound(id);
      const got = c.molarMass / anhydrousMolarMass(c);
      assert.ok(Math.abs(got - factor) < 0.001, `${id}: ${got} not ${factor}`);
    }
  });

  test('PubChem s condensed formula puts the anhydrous mass 66% out', () => {
    // PubChem returns C2H9NaO5 for sodium acetate trihydrate: the right
    // hydrated mass, with the hydration state lost. A tool that adopted
    // it would report that mass as the anhydrous one too.
    const trihydrate = compound('sodium-acetate-trihydrate');
    const condensed = trihydrate.molarMass;
    const real = anhydrousMolarMass(trihydrate);
    const out = 100 * (condensed / real - 1);
    assert.ok(Math.abs(out - 66) < 1, `${out}% out, not 66%`);
    // The 14% the README used to give belongs to a different compound.
    const citrate = compound('trisodium-citrate-dihydrate');
    const citrateOut = 100 * (citrate.molarMass / anhydrousMolarMass(citrate) - 1);
    assert.ok(Math.abs(citrateOut - 14) < 0.5, `citrate ${citrateOut}%`);
  });

  test('the dissipation figures the carbon document quotes', () => {
    const at = (id: string) => {
      const c = compound(id);
      return dissipationPerCmolBiomass(c.carbons, c.gamma!).kJPerCmolBiomass;
    };
    assert.ok(Math.abs(at('glucose') - 236) < 1, `glucose ${at('glucose')}`);
    assert.ok(Math.abs(at('acetic-acid') - 430) < 3, `acetate ${at('acetic-acid')}`);
    // The reading list's "about three times what glucose does" for ethanol.
    const ratio = at('ethanol') / at('glucose');
    assert.ok(Math.abs(ratio - 3) < 0.05, `ethanol is ${ratio} times glucose`);
  });
});
