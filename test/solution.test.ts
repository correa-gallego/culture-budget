import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  activityCoefficient,
  apparentPKa,
  bufferComposition,
  DAVIES_SIGN_CHANGE,
  bufferIonicStrength,
  bufferRecipe,
  protonationFractions,
  ionicStrength,
  ionicStrengthFactor,
  meanProtonsBound,
  osmolality,
  type SolutionComponent,
} from '../src/core/solution.ts';
import { parseFormula } from '../src/core/formula.ts';
import { compound } from '../src/core/library.ts';

/** An M9-like defined minimal medium, mmol/L. */
function m9(): SolutionComponent[] {
  return [
    { compound: compound('glucose'), mmolPerL: 111 },
    { compound: compound('ammonium-chloride'), mmolPerL: 18.7 },
    { compound: compound('potassium-phosphate-monobasic'), mmolPerL: 22 },
    { compound: compound('sodium-phosphate-dibasic'), mmolPerL: 42 },
    { compound: compound('sodium-chloride'), mmolPerL: 8.6 },
    { compound: compound('magnesium-sulfate-heptahydrate'), mmolPerL: 2 },
  ];
}

describe('ionic strength factors', () => {
  test('follow from electroneutrality, not from a lookup table', () => {
    const cases: [string, number][] = [
      ['C6H12O6', 0], // non-electrolyte
      ['NaCl', 1], // 1:1
      ['KH2PO4', 1], // 1:1
      ['Na2HPO4', 3], // 2:1
      ['MgSO4*7H2O', 4], // 2:2
      ['C6H5Na3O7*2H2O', 6], // 3:1, trisodium citrate
    ];
    for (const [formula, expected] of cases) {
      assert.equal(
        ionicStrengthFactor(parseFormula(formula)),
        expected,
        formula,
      );
    }
  });

  test('hydration water does not change the factor', () => {
    assert.equal(
      ionicStrengthFactor(parseFormula('C2H3NaO2')),
      ionicStrengthFactor(parseFormula('C2H3NaO2*3H2O')),
    );
  });
});

describe('ionic strength of a medium', () => {
  test('M9 comes out near 0.18 mol/L', () => {
    // The textbook figure for M9 is about 0.2 mol/L. Getting it from the
    // formulae alone, with no tabulated value anywhere in the repository,
    // is the check that the ion bookkeeping is right.
    const result = ionicStrength(m9());
    assert.ok(
      Math.abs(result.molPerL - 0.1833) < 0.0005,
      `${result.molPerL}`,
    );
  });

  test('glucose contributes nothing, phosphate dominates', () => {
    const withGlucose = ionicStrength(m9()).molPerL;
    const withoutGlucose = ionicStrength(
      m9().filter((c) => c.compound.spec.id !== 'glucose'),
    ).molPerL;
    assert.equal(withGlucose, withoutGlucose);
  });

  test('ammonium salts are counted from their declared ions', () => {
    // (NH4)2SO4 parses to N2H8SO4; nothing in those counts says "ammonium".
    // It is counted only because data/compounds.json declares the ions.
    const result = ionicStrength([
      { compound: compound('ammonium-sulfate'), mmolPerL: 1000 },
    ]);
    assert.equal(result.molPerL, 3); // 2 x (+1) + 1 x (-2) => 1/2(2+4) = 3
  });

  test('urea declares no ions and so contributes nothing', () => {
    const result = ionicStrength([
      { compound: compound('urea'), mmolPerL: 1000 },
    ]);
    assert.equal(result.molPerL, 0);
  });

  test('a weak acid without a pH is undetermined, not zero', () => {
    const result = ionicStrength([
      { compound: compound('citric-acid'), mmolPerL: 100 },
    ]);
    assert.equal(result.fromWeakAcidsMolPerL, null);
    assert.deepEqual(result.undetermined, ['citric-acid']);
    assert.ok(result.notes.some((n) => n.includes('lower bound')));
  });

  test('the protonation distribution is exact, not step-by-step', () => {
    // Citric acid at pH 7, pKa 3.13 / 4.76 / 6.40. The exact mean of z^2
    // over the protonation states is 7.99. Treating each deprotonation as
    // independent would give 1 + 4 + 9 = 14, a 75% overestimate, because
    // the three pKa values are too close for the steps to be independent.
    const result = ionicStrength(
      [{ compound: compound('citric-acid'), mmolPerL: 1000 }],
      { pH: 7 },
    );
    const meanSquareCharge = 2 * result.molPerL;
    assert.ok(
      Math.abs(meanSquareCharge - 7.988) < 0.005,
      `${meanSquareCharge}`,
    );
    assert.ok(meanSquareCharge < 14);
  });

  test('a weak acid is nearly uncharged below its first pKa', () => {
    const low = ionicStrength(
      [{ compound: compound('citric-acid'), mmolPerL: 1000 }],
      { pH: 2 },
    );
    assert.ok(low.molPerL < 0.05, `${low.molPerL}`);
  });

  test('warns that titrating a free acid adds its own counter-cations', () => {
    const result = ionicStrength(
      [{ compound: compound('acetic-acid'), mmolPerL: 100 }],
      { pH: 7 },
    );
    assert.ok(result.notes.some((n) => n.includes('counter-cations')));
  });

  test('rejects an impossible pH', () => {
    assert.throws(() => ionicStrength(m9(), { pH: 15 }), RangeError);
  });
});

describe('activity coefficients', () => {
  test('a monovalent ion in M9 sits near 0.75', () => {
    const I = ionicStrength(m9()).molPerL;
    const gamma = activityCoefficient(1, I);
    assert.ok(Math.abs(gamma.coefficient - 0.75) < 0.01, `${gamma.coefficient}`);
    assert.equal(gamma.withinValidRange, true);
  });

  test('falls steeply with charge', () => {
    const I = 0.1833;
    const one = activityCoefficient(1, I).coefficient;
    const two = activityCoefficient(2, I).coefficient;
    const three = activityCoefficient(3, I).coefficient;
    assert.ok(one > two && two > three);
    // log gamma scales as z^2, so gamma(2) = gamma(1)^4.
    assert.ok(Math.abs(two - one ** 4) < 1e-9);
    assert.ok(Math.abs(three - one ** 9) < 1e-9);
  });

  test('is 1 at zero ionic strength', () => {
    assert.equal(activityCoefficient(2, 0).coefficient, 1);
  });

  test('says so when pushed past its range of validity', () => {
    const high = activityCoefficient(1, 1.5);
    assert.equal(high.withinValidRange, false);
    assert.match(high.note, /ABOVE its/);
  });
});

describe('osmolality', () => {
  test('a defined minimal medium lands in the expected range', () => {
    const result = osmolality(m9());
    assert.ok(result.mOsmPerL > 200 && result.mOsmPerL < 350, `${result.mOsmPerL}`);
  });

  test('names the largest contributor, which is not the carbon source', () => {
    // The point of reporting this per medium: in M9 the disodium phosphate
    // contributes more osmolality than the glucose does.
    const result = osmolality(m9());
    assert.equal(result.contributors[0].id, 'sodium-phosphate-dibasic');
  });

  test('always says it is an upper bound', () => {
    const result = osmolality(m9());
    assert.ok(result.notes.some((n) => n.includes('upper bound')));
  });

  test('flags a hyperosmotic medium', () => {
    const result = osmolality([
      { compound: compound('sodium-chloride'), mmolPerL: 500 },
    ]);
    assert.ok(result.notes.some((n) => n.includes('hyperosmotic')));
  });
});

describe('buffer composition', () => {
  test('at pH = pKa the mix is 1:1 and capacity is maximal', () => {
    const buffer = bufferComposition(compound('acetic-acid'), 4.76, 100);
    assert.ok(Math.abs(buffer.acidMmolPerL - 50) < 1e-9);
    assert.ok(Math.abs(buffer.baseMmolPerL - 50) < 1e-9);
    assert.ok(Math.abs(buffer.baseOverAcid - 1) < 1e-9);
    // beta = 2.303 * C * 0.25 = 0.5758 * C, plus a negligible water term.
    assert.ok(
      Math.abs(buffer.capacityMmolPerLPerPh - 57.6) < 0.1,
      `${buffer.capacityMmolPerLPerPh}`,
    );
    assert.equal(
      buffer.capacityMmolPerLPerPh,
      buffer.maximumCapacityMmolPerLPerPh,
    );
  });

  test('capacity falls to 40/121 of maximum one pH unit away', () => {
    // One unit above the pKa, the base fraction is 10/11, so
    // alpha(1-alpha) = 10/121 against 1/4 at the pKa: a ratio of exactly
    // 40/121 = 0.3306. Not "about a quarter", which is the figure intuition
    // suggests and which this test exists to have corrected.
    const atPka = bufferComposition(compound('acetic-acid'), 4.76, 100);
    const oneAway = bufferComposition(compound('acetic-acid'), 5.76, 100);
    const ratio = oneAway.capacityMmolPerLPerPh / atPka.capacityMmolPerLPerPh;
    assert.ok(Math.abs(ratio - 40 / 121) < 0.005, `${ratio}`);
  });

  test('warns when the target pH is out of the buffer range', () => {
    const buffer = bufferComposition(compound('acetic-acid'), 7, 100);
    assert.ok(
      buffer.warnings.some((w) => w.includes('within about one pH')),
      buffer.warnings.join(' | '),
    );
  });

  test('picks the pKa nearest the target for a polyprotic acid', () => {
    const buffer = bufferComposition(compound('citric-acid'), 6.3, 100);
    assert.equal(buffer.pKaUsed, 6.4);
    assert.equal(buffer.pKaIndex, 3);
  });

  test('warns that a carbon-containing buffer is also a substrate', () => {
    const buffer = bufferComposition(compound('citric-acid'), 6.4, 50);
    assert.ok(
      buffer.warnings.some((w) => w.includes('300 mmol C/L')),
      buffer.warnings.join(' | '),
    );
  });

  test('refuses a compound with no pKa rather than guessing one', () => {
    assert.throws(
      () => bufferComposition(compound('glucose'), 7, 100),
      /no pKa recorded/,
    );
  });

  test('rejects a non-positive concentration', () => {
    assert.throws(
      () => bufferComposition(compound('acetic-acid'), 4.76, 0),
      RangeError,
    );
  });
});

describe('the apparent pKa at a real ionic strength', () => {
  /**
   * The tabulated pKa is a thermodynamic constant, defined where every
   * activity coefficient is one. A medium is not there. This was the gap
   * a unit audit found: the Davies machinery sat in the same module and
   * the buffer calculation did not use it.
   *
   * The correction follows from Henderson-Hasselbalch written in
   * activities rather than concentrations:
   *
   *     pH = pKa + log([A]/[HA]) + log(gamma_A / gamma_HA)
   *
   * so the apparent pKa is pKa + log(gamma_A) - log(gamma_HA), and with
   * Davies that is pKa - A f(I) (2i - 2 z0 - 1) for the i-th dissociation
   * of an acid whose protonated form carries charge z0.
   */
  const daviesF = (I: number) => Math.sqrt(I) / (1 + Math.sqrt(I)) - 0.3 * I;

  test('matches the closed form for a neutral parent acid', () => {
    for (const [pKa, step] of [
      [4.76, 1],
      [5.64, 2],
      [6.4, 3],
      [3.13, 1],
    ] as [number, number][]) {
      for (const I of [0.01, 0.1, 0.25]) {
        const want = pKa - 0.509 * daviesF(I) * (2 * step - 1);
        const got = apparentPKa(pKa, step, I);
        assert.ok(
          Math.abs(got - want) < 1e-12,
          `pKa ${pKa} step ${step} at I ${I}: got ${got}, want ${want}`,
        );
      }
    }
  });

  // Every correction lowers a carboxylic acid's pKa, and a later
  // dissociation moves further because the charges are larger.
  test('moves further for each successive dissociation', () => {
    const shifts = [1, 2, 3].map((step) => apparentPKa(5, step, 0.15) - 5);
    assert.ok(shifts.every((shift) => shift < 0));
    assert.ok(shifts[1] < shifts[0]);
    assert.ok(shifts[2] < shifts[1]);
    // The ratios are exactly 1 : 3 : 5, from (2i - 1).
    assert.ok(Math.abs(shifts[1] / shifts[0] - 3) < 1e-9);
    assert.ok(Math.abs(shifts[2] / shifts[0] - 5) < 1e-9);
  });

  /**
   * A cationic acid is the case the default gets wrong, so it is pinned.
   * Ammonium loses a proton to leave neutral ammonia, so the charged
   * species is the acid and the correction raises the pKa instead.
   */
  test('reverses for a cationic acid', () => {
    const neutral = apparentPKa(9.25, 1, 0.1, 0);
    const cationic = apparentPKa(9.25, 1, 0.1, 1);
    assert.ok(neutral < 9.25, 'a neutral parent acid should fall');
    assert.ok(cationic > 9.25, 'a cationic acid should rise');
    assert.ok(Math.abs(cationic - 9.25 + (neutral - 9.25)) < 1e-12);
  });

  test('does nothing at zero ionic strength', () => {
    assert.equal(apparentPKa(4.76, 1, 0), 4.76);
    assert.equal(apparentPKa(6.4, 3, 0), 6.4);
  });

  /**
   * The practical consequence, which is the reason this matters: at an
   * ordinary medium ionic strength the acetate ratio to mix is nearly a
   * third different from the uncorrected one.
   */
  test('changes the ratio a bench worker would mix', () => {
    const uncorrected = bufferComposition(compound('acetic-acid'), 4.76, 100);
    const corrected = bufferComposition(compound('acetic-acid'), 4.76, 100, {
      ionicStrengthMolPerL: 0.1,
    });
    assert.equal(uncorrected.pKaThermodynamic, 4.76);
    assert.equal(uncorrected.pKaUsed, 4.76);
    assert.equal(uncorrected.pKaShift, 0);
    assert.equal(uncorrected.ionicStrengthMolPerL, null);

    assert.ok(Math.abs(corrected.pKaUsed - 4.65298) < 1e-4);
    assert.ok(Math.abs(corrected.pKaShift + 0.107019) < 1e-5);
    assert.equal(corrected.ionicStrengthMolPerL, 0.1);

    const factor = corrected.baseOverAcid / uncorrected.baseOverAcid;
    assert.ok(
      Math.abs(factor - 1.2794) < 1e-3,
      `the ratio should move by about 28%, moved by ${factor}`,
    );
    // The total is conserved whichever pKa is used.
    assert.ok(
      Math.abs(corrected.acidMmolPerL + corrected.baseMmolPerL - 100) < 1e-9,
    );
  });

  // Silence would be the dangerous outcome, so both branches say which
  // pKa they used.
  test('says which pKa it used, corrected or not', () => {
    const uncorrected = bufferComposition(compound('acetic-acid'), 4.76, 100);
    assert.ok(
      uncorrected.warnings.some((w) => w.includes('zero ionic strength')),
      uncorrected.warnings.join(' | '),
    );
    const corrected = bufferComposition(compound('acetic-acid'), 4.76, 100, {
      ionicStrengthMolPerL: 0.1,
    });
    assert.ok(
      corrected.warnings.some((w) => w.includes('apparent pKa is 4.65')),
      corrected.warnings.join(' | '),
    );
  });
});

describe('making a buffer up from the acid and its salt', () => {
  /**
   * For a monoprotic buffer the proton balance must reduce to
   * Henderson-Hasselbalch exactly, because there is only one
   * equilibrium and the two species on the shelf are the two species in
   * it. That is the check that the balance is not merely plausible.
   */
  test('reduces to Henderson-Hasselbalch when there is one proton', () => {
    for (const pH of [3.76, 4.26, 4.76, 5.26, 5.76, 6.76]) {
      const recipe = bufferRecipe(compound('acetic-acid'), pH, 100);
      const split = bufferComposition(compound('acetic-acid'), pH, 100);
      assert.ok(
        Math.abs(recipe.acidMmolPerL - split.acidMmolPerL) < 1e-9,
        `at pH ${pH}: recipe ${recipe.acidMmolPerL}, Henderson-Hasselbalch ` +
          `${split.acidMmolPerL}`,
      );
      assert.ok(Math.abs(recipe.acidMmolPerL + recipe.saltMmolPerL - 100) < 1e-9);
    }
  });

  /**
   * A polyprotic buffer at the middle of its range is the symmetric
   * case: half the protons are on, so half the mass is acid, whatever
   * the individual pKa values are. Citric acid's middle is its second
   * pKa, and the answer there is half to four figures.
   *
   * Not by symmetry, which is what this test used to claim. Setting the
   * mean protons bound at [H+] = K2 equal to 1.5 reduces to K2^2 = K1 K3,
   * so the half is exact only when the middle pKa is midway between the
   * other two. Citric acid nearly satisfies that and no triprotic acid
   * has to.
   */
  test('is half and half at the middle of a polyprotic range', () => {
    const recipe = bufferRecipe(compound('citric-acid'), 4.76, 100);
    assert.ok(Math.abs(recipe.protonsBound - 1.5) < 2e-3, `${recipe.protonsBound}`);
    assert.ok(Math.abs(recipe.acidMmolPerL - 50) < 0.1, `${recipe.acidMmolPerL}`);
  });

  // The condition itself, which is what makes the line above an
  // observation about citric acid rather than a law about triprotic
  // acids. Mean protons bound at the middle constant, from the
  // distribution directly, with no buffer machinery involved.
  test('and is exactly half only when the middle pKa is midway', () => {
    const bound = (pKa: readonly [number, number, number]) => {
      const k = pKa.map((p) => 10 ** -p);
      const h = k[1];
      const weights = [h ** 3, k[0] * h ** 2, k[0] * k[1] * h, k[0] * k[1] * k[2]];
      const protons = [3, 2, 1, 0];
      const total = weights.reduce((a, b) => a + b, 0);
      return weights.reduce((sum, w, i) => sum + w * protons[i], 0) / total;
    };
    // Midway: exact.
    assert.ok(Math.abs(bound([3, 5, 7]) - 1.5) < 1e-12);
    assert.ok(Math.abs(bound([2, 6, 10]) - 1.5) < 1e-12);
    // Not midway: not exact, in both directions.
    assert.ok(Math.abs(bound([3, 4.5, 7]) - 1.5) > 0.01);
    assert.ok(Math.abs(bound([3, 5.5, 7]) - 1.5) > 0.01);
    // Citric acid's own constants: close, and not exact.
    const citric = bound([3.13, 4.76, 6.4]);
    assert.ok(Math.abs(citric - 1.5) < 1e-3 && citric !== 1.5, `${citric}`);
  });

  // At a pH well above every pKa the buffer is fully deprotonated, so
  // the recipe is all salt; well below, all acid.
  test('runs to all salt and all acid at the ends', () => {
    const high = bufferRecipe(compound('citric-acid'), 11, 100);
    assert.ok(high.acidMmolPerL < 0.01, `${high.acidMmolPerL}`);
    assert.ok(Math.abs(high.protonsBound) < 1e-4);
    const low = bufferRecipe(compound('citric-acid'), 1, 100);
    assert.ok(low.saltMmolPerL < 0.5, `${low.saltMmolPerL}`);
    assert.ok(Math.abs(low.protonsBound - 3) < 0.02);
  });

  /**
   * The practical payoff of the ionic-strength correction, and the
   * reason it is not a detail: at an ordinary medium ionic strength the
   * citrate recipe changes by more than a factor of two.
   */
  test('the ionic-strength correction changes what you weigh', () => {
    const plain = bufferRecipe(compound('citric-acid'), 6.4, 100);
    const corrected = bufferRecipe(compound('citric-acid'), 6.4, 100, {
      ionicStrengthMolPerL: 0.15,
    });
    assert.ok(Math.abs(plain.acidMmolPerL - 17.23) < 0.05, `${plain.acidMmolPerL}`);
    assert.ok(Math.abs(corrected.acidMmolPerL - 6.86) < 0.05, `${corrected.acidMmolPerL}`);
    assert.ok(plain.acidMmolPerL / corrected.acidMmolPerL > 2);
    // Every pKa moved down, and the later ones moved further.
    const shifts = corrected.pKaUsed.map(
      (value, index) => value - (compound('citric-acid').spec.pKa ?? [])[index],
    );
    assert.ok(shifts.every((shift) => shift < 0));
    assert.ok(shifts[2] < shifts[1] && shifts[1] < shifts[0]);
  });

  test('the protonation fractions are a distribution', () => {
    for (const pH of [1, 4, 7, 10]) {
      const fractions = protonationFractions([3.13, 4.76, 6.4], pH);
      assert.equal(fractions.length, 4);
      assert.ok(Math.abs(fractions.reduce((a, b) => a + b, 0) - 1) < 1e-12);
      assert.ok(fractions.every((f) => f >= 0 && f <= 1));
    }
  });

  test('says what the balance leaves out, and what is missing', () => {
    const recipe = bufferRecipe(compound('citric-acid'), 6.4, 100);
    assert.ok(recipe.warnings.some((w) => w.includes('hydroxide')));
    assert.ok(recipe.warnings.some((w) => w.includes('zero ionic strength')));
    assert.ok(recipe.warnings.some((w) => w.includes('proton balance')));
  });

  test('refuses a compound with no pKa', () => {
    assert.throws(() => bufferRecipe(compound('glucose'), 7, 100), RangeError);
  });
});

describe('what the buffer costs the medium', () => {
  /**
   * The buffer ion is one pool, not two. Adding the salt and the free
   * acid as separate compounds charges the salt's anion at its formula
   * charge whatever the pH, and then counts a second independent pool
   * for the acid. The right figure takes the counterions from what was
   * weighed and the buffer charge from the pH.
   */
  test('counts the buffer ion once, at the charge it carries', () => {
    const acid = compound('citric-acid');
    const salt = compound('trisodium-citrate-dihydrate');
    const recipe = bufferRecipe(acid, 6.4, 50, { ionicStrengthMolPerL: 0.15 });
    const careful = bufferIonicStrength({
      salt,
      saltMmolPerL: recipe.saltMmolPerL,
      totalMmolPerL: 50,
      pH: 6.4,
      pKa: recipe.pKaUsed,
    });
    const componentWise = ionicStrength(
      [
        { compound: salt, mmolPerL: recipe.saltMmolPerL },
        { compound: acid, mmolPerL: recipe.acidMmolPerL },
      ],
      { pH: 6.4 },
    ).molPerL;
    assert.ok(Math.abs(careful - 0.2692) < 1e-3, `${careful}`);
    // The component-wise figure is the higher one, and by about 8%.
    assert.ok(componentWise > careful);
    assert.ok(Math.abs(componentWise / careful - 1.079) < 0.01);
  });

  /**
   * Well above every pKa the buffer is fully deprotonated, so the two
   * routes have to meet: the careful figure becomes the ionic strength
   * of the salt alone.
   */
  test('converges on the salt alone once fully deprotonated', () => {
    const salt = compound('trisodium-citrate-dihydrate');
    const careful = bufferIonicStrength({
      salt,
      saltMmolPerL: 50,
      totalMmolPerL: 50,
      pH: 11,
      pKa: compound('citric-acid').spec.pKa ?? [],
    });
    const alone = ionicStrength([{ compound: salt, mmolPerL: 50 }]).molPerL;
    assert.ok(Math.abs(careful - alone) / alone < 1e-4, `${careful} vs ${alone}`);
  });

  /**
   * The number worth knowing: a triply charged ion costs nine times what
   * a singly charged one does per mole, so a modest citrate buffer is
   * not a modest addition to the ionic strength.
   */
  test('shows what a trivalent buffer does to the ionic strength', () => {
    const citrate = bufferIonicStrength({
      salt: compound('trisodium-citrate-dihydrate'),
      saltMmolPerL: 50,
      totalMmolPerL: 50,
      pH: 7,
      pKa: compound('citric-acid').spec.pKa ?? [],
    });
    const acetate = bufferIonicStrength({
      salt: compound('sodium-acetate'),
      saltMmolPerL: 50,
      totalMmolPerL: 50,
      pH: 7,
      pKa: compound('acetic-acid').spec.pKa ?? [],
    });
    // Same molarity, six times the ionic strength.
    assert.ok(citrate / acetate > 5.5 && citrate / acetate < 6.5, `${citrate / acetate}`);
    assert.ok(citrate > 0.25, `a 50 mmol/L citrate buffer is ${citrate} mol/L`);
  });

  test('a buffer with no salt is still counted', () => {
    const only = bufferIonicStrength({
      salt: null,
      saltMmolPerL: 0,
      totalMmolPerL: 100,
      pH: 4.76,
      pKa: [4.76],
    });
    // Half ionized at its pKa: 0.5 * 0.1 * 0.5.
    assert.ok(Math.abs(only - 0.025) < 1e-9, `${only}`);
  });
});

describe('where the Davies equation stops meaning anything', () => {
  /**
   * The constant is derived, not chosen, so the test derives it again
   * rather than trusting it. The bracket sqrt(I)/(1 + sqrt(I)) - 0.3 I
   * has a root, and above it every activity coefficient would exceed
   * one and the pKa correction would run backwards.
   */
  test('the sign change is where the bracket vanishes', () => {
    const bracket = (I: number) => Math.sqrt(I) / (1 + Math.sqrt(I)) - 0.3 * I;
    let low = 1;
    let high = 4;
    for (let i = 0; i < 200; i += 1) {
      const middle = (low + high) / 2;
      if (bracket(middle) > 0) low = middle;
      else high = middle;
    }
    assert.ok(
      Math.abs((low + high) / 2 - DAVIES_SIGN_CHANGE) < 1e-9,
      `derived ${(low + high) / 2}, constant ${DAVIES_SIGN_CHANGE}`,
    );
    assert.ok(bracket(DAVIES_SIGN_CHANGE - 0.01) > 0);
    assert.ok(bracket(DAVIES_SIGN_CHANGE + 0.01) < 0);
  });

  /**
   * An absurd ionic strength used to produce Infinity and carry it into
   * the page. It now produces nothing, with a reason.
   */
  test('refuses rather than returning a number it cannot stand behind', () => {
    for (const I of [DAVIES_SIGN_CHANGE + 0.001, 2, 10, 1e9]) {
      assert.throws(
        () => apparentPKa(4.76, 1, I),
        RangeError,
        `should refuse I = ${I}`,
      );
      assert.throws(
        () =>
          bufferComposition(compound('acetic-acid'), 5, 50, {
            ionicStrengthMolPerL: I,
          }),
        RangeError,
      );
    }
    assert.throws(() => apparentPKa(4.76, 1, Number.POSITIVE_INFINITY), RangeError);
    assert.throws(() => apparentPKa(4.76, 1, Number.NaN), RangeError);
    assert.throws(() => apparentPKa(4.76, 1, -1), RangeError);
  });

  test('still answers just below the boundary, and says it is out of range', () => {
    const value = apparentPKa(4.76, 1, DAVIES_SIGN_CHANGE - 0.001);
    assert.ok(Number.isFinite(value));
    const buffer = bufferComposition(compound('acetic-acid'), 5, 50, {
      ionicStrengthMolPerL: 1,
    });
    assert.ok(
      buffer.warnings.some((w) => w.includes('above the range')),
      buffer.warnings.join(' | '),
    );
    // And inside the conventional range it does not cry wolf.
    const ordinary = bufferComposition(compound('acetic-acid'), 5, 50, {
      ionicStrengthMolPerL: 0.15,
    });
    assert.ok(!ordinary.warnings.some((w) => w.includes('above the range')));
  });
});

describe('the figures docs/theory/07-buffers.md quotes', () => {
  /**
   * Three of these were wrong when the document was audited on 28
   * December 2026, and all three were wrong quietly: the arithmetic in
   * the code was right throughout and only the prose had drifted. The
   * ionic strength of a citrate buffer was given as 0.27 mol/L against
   * the engine's 0.22, its ratio to acetate as six against about four
   * and a half, and the cost of adding the two compounds separately as
   * 8% against 11%. Pinning them makes the next drift fail.
   */
  const citric = () => compound('citric-acid');
  const citrateSalt = () => compound('trisodium-citrate-dihydrate');

  test('the Davies factor at I = 0.1 is 0.107', () => {
    const factor = -Math.log10(activityCoefficient(1, 0.1).coefficient);
    assert.ok(Math.abs(factor - 0.107) < 0.0005, `${factor}`);
  });

  test('the apparent pKa table is the one the engine produces', () => {
    // Buffer, dissociation, tabulated pKa, apparent, and the factor the
    // base-to-acid ratio moves by.
    const rows = [
      [1, 4.76, 4.65, 1.28],
      [2, 5.64, 5.32, 2.1],
      [3, 6.4, 5.86, 3.4],
    ] as const;
    for (const [dissociation, tabulated, apparent, moves] of rows) {
      const got = apparentPKa(tabulated, dissociation, 0.1, 0);
      assert.ok(
        Math.abs(got - apparent) < 0.005,
        `dissociation ${dissociation}: ${got} not ${apparent}`,
      );
      const ratio = 10 ** (tabulated - got);
      assert.ok(
        Math.abs(ratio - moves) < 0.05,
        `dissociation ${dissociation}: ratio moves ${ratio}, not ${moves}`,
      );
    }
  });

  test('citric acid is half dissociated at its middle pKa to four figures', () => {
    const pKa = citric().spec.pKa!;
    const nu = meanProtonsBound(pKa, pKa[1]);
    assert.ok(Math.abs(nu - 1.5004) < 0.0001, `${nu}`);
    // And the reason, which the document had wrong until 26 December
    // 2026: the half is exact only when pK2 is the midpoint of the other
    // two, and citric acid very nearly satisfies that.
    const midpoint = (pKa[0] + pKa[2]) / 2;
    assert.ok(Math.abs(midpoint - 4.765) < 0.0005, `midpoint ${midpoint}`);
    assert.ok(Math.abs(nu - 1.5) > 0, 'not exactly a half');
    assert.ok(Math.abs(nu - 1.5) < 0.0005, 'but within 0.0005 of one');
  });

  test('a 50 mmol/L citrate buffer carries 300 mmol C/L', () => {
    assert.equal(50 * citric().carbons, 300);
  });

  test('its ionic strength at pH 6.4 is 0.22 mol/L, not 0.27', () => {
    const recipe = bufferRecipe(citric(), 6.4, 50);
    const strength = bufferIonicStrength({
      salt: citrateSalt(),
      saltMmolPerL: recipe.saltMmolPerL,
      totalMmolPerL: 50,
      pH: 6.4,
      pKa: recipe.pKaUsed,
    });
    assert.ok(Math.abs(strength - 0.22) < 0.005, `${strength}`);
    // Above what the same document calls a typical defined medium, which
    // is the point the page makes when it happens.
    assert.ok(strength > 0.2, 'more than a typical medium carries in total');
  });

  test('which is about four and a half times acetate at the same pH', () => {
    const atPh = (acid: ReturnType<typeof compound>, salt: ReturnType<typeof compound>) => {
      const recipe = bufferRecipe(acid, 6.4, 50);
      return bufferIonicStrength({
        salt,
        saltMmolPerL: recipe.saltMmolPerL,
        totalMmolPerL: 50,
        pH: 6.4,
        pKa: recipe.pKaUsed,
      });
    };
    const ratio =
      atPh(citric(), citrateSalt()) /
      atPh(compound('acetic-acid'), compound('sodium-acetate'));
    assert.ok(Math.abs(ratio - 4.6) < 0.2, `${ratio}, not about four and a half`);
    // The figure the document used to give, six, is the ratio of the
    // fully ionized forms, which is a different quantity.
    const fullyIonized =
      ionicStrength([{ compound: citrateSalt(), mmolPerL: 50 }]).molPerL /
      ionicStrength([{ compound: compound('sodium-acetate'), mmolPerL: 50 }]).molPerL;
    assert.ok(Math.abs(fullyIonized - 6) < 0.05, `fully ionized ${fullyIonized}`);
  });

  test('adding the salt and the acid separately comes out 11% high', () => {
    const recipe = bufferRecipe(citric(), 6.4, 50);
    const pooled = bufferIonicStrength({
      salt: citrateSalt(),
      saltMmolPerL: recipe.saltMmolPerL,
      totalMmolPerL: 50,
      pH: 6.4,
      pKa: recipe.pKaUsed,
    });
    const separately = ionicStrength([
      { compound: citrateSalt(), mmolPerL: recipe.saltMmolPerL },
      { compound: citric(), mmolPerL: recipe.acidMmolPerL },
    ]).molPerL;
    const excess = 100 * (separately / pooled - 1);
    assert.ok(Math.abs(excess - 11) < 1, `${excess}% high, not 11%`);
    assert.ok(excess > 0, 'and always in the same direction');
  });
});

describe('buffer capacity counts every dissociation', () => {
  /**
   * It used to count one. Van Slyke's `2.303 C f (1 - f)` is the capacity
   * of a monoprotic buffer, and the module applied it with whichever pKa
   * sat nearest the target pH. For citrate that reported about half the
   * real capacity between two dissociations, where both are working, and
   * the curve jumped vertically wherever the nearest pKa changed.
   */
  const citrate = () => compound('citric-acid');
  const CONCENTRATION = 50;

  /** The exact capacity, from the proton balance, with no water term. */
  const fromBalance = (pH: number) => {
    const pKa = citrate().spec.pKa!;
    const step = 1e-5;
    return (
      (-CONCENTRATION *
        (meanProtonsBound(pKa, pH + step) - meanProtonsBound(pKa, pH - step))) /
      (2 * step)
    );
  };

  test('matches the proton balance between the pKa values, not half of it', () => {
    for (const pH of [3.95, 4.76, 5.6, 6.4]) {
      const reported = bufferComposition(citrate(), pH, CONCENTRATION)
        .capacityMmolPerLPerPh;
      const exact = fromBalance(pH);
      assert.ok(
        Math.abs(reported / exact - 1) < 0.02,
        `at pH ${pH}: reported ${reported}, exact ${exact}`,
      );
    }
  });

  /**
   * The check that settled it. Capacity is the derivative of titratable
   * base against pH, so integrating it over the whole range has to give
   * back the base the buffer can absorb: three protons per molecule.
   * No error in the derivative reproduces that by accident.
   */
  test('integrates to the protons the buffer actually has', () => {
    const steps = 40_000;
    const width = 14 / steps;
    let total = 0;
    for (let index = 0; index < steps; index += 1) {
      total += fromBalance((index + 0.5) * width) * width;
    }
    assert.ok(
      Math.abs(total - 3 * CONCENTRATION) < 0.05,
      `${total} against ${3 * CONCENTRATION}`,
    );
  });

  // The generalization has to contain the special case, or it is a
  // different formula rather than a wider one.
  test('still gives Van Slyke his maximum for a monoprotic buffer', () => {
    const acetate = bufferComposition(compound('acetic-acid'), 4.76, 100);
    const vanSlyke = (Math.LN10 * 100) / 4;
    assert.ok(
      Math.abs(acetate.capacityMmolPerLPerPh - vanSlyke) < 0.05,
      `${acetate.capacityMmolPerLPerPh} against ${vanSlyke}`,
    );
    assert.equal(
      acetate.capacityMmolPerLPerPh,
      acetate.maximumCapacityMmolPerLPerPh,
      'a monoprotic buffer is at its best at its pKa',
    );
  });

  // And the maximum, which was reported as the monoprotic one whatever
  // the buffer, understating citrate by about a sixth.
  test('reports a maximum a polyprotic buffer can actually reach', () => {
    const best = bufferComposition(citrate(), 4.76, CONCENTRATION)
      .maximumCapacityMmolPerLPerPh;
    assert.ok(best > (Math.LN10 * CONCENTRATION) / 4 * 1.1, `${best}`);
    // No pH may beat the reported maximum.
    for (let pH = 2; pH <= 9; pH += 0.1) {
      assert.ok(
        bufferComposition(citrate(), pH, CONCENTRATION).capacityMmolPerLPerPh <=
          best + 1e-6,
        `pH ${pH} beat the maximum`,
      );
    }
  });

  // The symptom that gave it away: a capacity curve must be continuous,
  // and the old one stepped wherever the nearest pKa changed.
  test('is continuous across the pH range', () => {
    let previous = bufferComposition(citrate(), 2, CONCENTRATION)
      .capacityMmolPerLPerPh;
    for (let pH = 2.01; pH <= 9; pH += 0.01) {
      const here = bufferComposition(citrate(), pH, CONCENTRATION)
        .capacityMmolPerLPerPh;
      assert.ok(
        Math.abs(here - previous) < 0.5,
        `jumped by ${Math.abs(here - previous).toFixed(2)} at pH ${pH.toFixed(2)}`,
      );
      previous = here;
    }
  });
});
