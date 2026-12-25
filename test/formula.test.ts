import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  carbonMassFraction,
  degreeOfReduction,
  degreeOfReductionTotal,
  FormulaError,
  molarMass,
  parseFormula,
  particleCount,
} from '../src/core/formula.ts';
import { ELEMENTS } from '../src/core/elements.ts';

const mw = (formula: string) => molarMass(parseFormula(formula));
const gamma = (formula: string) => degreeOfReduction(parseFormula(formula));

describe('parsing', () => {
  test('simple formulae', () => {
    assert.deepEqual(parseFormula('C6H12O6').atoms, { C: 6, H: 12, O: 6 });
  });

  test('nested groups', () => {
    assert.deepEqual(parseFormula('(NH4)2SO4').atoms, {
      N: 2,
      H: 8,
      S: 1,
      O: 4,
    });
  });

  test('hydrates, with every accepted separator', () => {
    for (const separator of ['*', '.', '\u00b7']) {
      const parsed = parseFormula(`C2H3NaO2${separator}3H2O`);
      assert.equal(parsed.hydration, 3, separator);
      // 3 H2O adds 6 H and 3 O to the anhydrous C2H3NaO2.
      assert.deepEqual(parsed.atoms, { C: 2, H: 9, Na: 1, O: 5 }, separator);
    }
  });

  test('charge', () => {
    assert.equal(parseFormula('NH4+').charge, 1);
    assert.equal(parseFormula('C6H12O6').charge, 0);
  });

  test('a trailing digit belongs to the element, not to the charge', () => {
    // The ambiguity that this notation cannot avoid: in C2H3O2- the 2 is
    // two oxygens and the charge is -1; in "HPO4 2-" the 2 is the charge.
    // A magnitude counts only when separated by a space or a caret.
    assert.equal(parseFormula('C2H3O2-').charge, -1);
    assert.deepEqual(parseFormula('C2H3O2-').atoms, { C: 2, H: 3, O: 2 });

    assert.equal(parseFormula('HPO4 2-').charge, -2);
    assert.equal(parseFormula('HPO4^2-').charge, -2);
    assert.deepEqual(parseFormula('HPO4 2-').atoms, { H: 1, P: 1, O: 4 });

    assert.equal(parseFormula('Mg 2+').charge, 2);
    assert.equal(parseFormula('SO4 2-').charge, -2);
  });

  test('rejects malformed input rather than guessing', () => {
    assert.throws(() => parseFormula(''), FormulaError);
    assert.throws(() => parseFormula('C6H12O6)'), FormulaError);
    assert.throws(() => parseFormula('(C6H12O6'), FormulaError);
    assert.throws(() => parseFormula('Xx2O'), FormulaError);
    assert.throws(() => parseFormula('C6H12O6*2NaCl'), FormulaError);
  });
});

describe('molar mass', () => {
  test('agrees with published values', () => {
    // Tolerance covers rounding in the atomic weights.
    assert.ok(Math.abs(mw('C6H12O6') - 180.16) < 0.01, `${mw('C6H12O6')}`);
    assert.ok(Math.abs(mw('C12H22O11') - 342.3) < 0.01);
    assert.ok(Math.abs(mw('C3H8O3') - 92.09) < 0.01);
    assert.ok(Math.abs(mw('C2H6O') - 46.07) < 0.01);
    assert.ok(Math.abs(mw('(NH4)2SO4') - 132.14) < 0.01);
    assert.ok(Math.abs(mw('MgSO4*7H2O') - 246.47) < 0.01);
  });

  test('disodium malate matches the externally published 178.05 g/mol', () => {
    // This is the strongest single check on the atomic mass table: the
    // figure comes from a protocol written by someone else.
    assert.ok(Math.abs(mw('C4H4Na2O5') - 178.05) < 0.01, `${mw('C4H4Na2O5')}`);
  });

  test('hydration is counted', () => {
    const anhydrous = mw('C2H3NaO2');
    const trihydrate = mw('C2H3NaO2*3H2O');
    assert.ok(Math.abs(anhydrous - 82.03) < 0.01);
    assert.ok(Math.abs(trihydrate - 136.08) < 0.01);
    // The ratio is the whole point of the project.
    assert.ok(Math.abs(trihydrate / anhydrous - 1.659) < 0.002);
  });
});

describe('degree of reduction', () => {
  test('canonical values', () => {
    assert.ok(Math.abs(gamma('C6H12O6')! - 4) < 1e-9, 'glucose');
    assert.ok(Math.abs(gamma('C12H22O11')! - 4) < 1e-9, 'sucrose');
    assert.ok(Math.abs(gamma('C2H4O2')! - 4) < 1e-9, 'acetic acid');
    assert.ok(Math.abs(gamma('C2H6O')! - 6) < 1e-9, 'ethanol');
    assert.ok(Math.abs(gamma('C3H8O3')! - 14 / 3) < 1e-9, 'glycerol');
    assert.ok(Math.abs(gamma('CH4')! - 8) < 1e-9, 'methane');
  });

  test('the counterion convention is self-consistent', () => {
    // Acetate written as an anion and as its neutral sodium salt must give
    // the same answer: the chemistry of the carbon skeleton is unchanged.
    assert.ok(Math.abs(gamma('C2H3O2-')! - 4) < 1e-9, 'acetate anion');
    assert.ok(Math.abs(gamma('C2H3NaO2')! - 4) < 1e-9, 'sodium acetate');
    assert.ok(Math.abs(gamma('C2H4O2')! - 4) < 1e-9, 'acetic acid');
  });

  test('gamma is invariant to hydration state', () => {
    // Water contributes 2(+1) + 1(-2) = 0 electron equivalents.
    for (const [dry, wet] of [
      ['C6H12O6', 'C6H12O6*H2O'],
      ['C2H3NaO2', 'C2H3NaO2*3H2O'],
      ['C12H22O11', 'C12H22O11*2H2O'],
      ['C18H32O16', 'C18H32O16*5H2O'],
    ]) {
      assert.ok(
        Math.abs(gamma(dry)! - gamma(wet)!) < 1e-9,
        `${dry} vs ${wet}: ${gamma(dry)} vs ${gamma(wet)}`,
      );
    }
    assert.equal(degreeOfReductionTotal(parseFormula('H2O')), 0);
  });

  test('urea has no reducing power', () => {
    // Its single carbon is already at the oxidation state of CO2.
    assert.equal(gamma('CH4N2O'), 0);
  });

  test('organic acids are more oxidised than sugars', () => {
    assert.ok(Math.abs(gamma('C6H8O7')! - 3) < 1e-9, 'citric acid');
    assert.ok(Math.abs(gamma('C4H6O4')! - 3.5) < 1e-9, 'succinic acid');
    assert.ok(Math.abs(gamma('C4H6O5')! - 3) < 1e-9, 'malic acid');
    assert.ok(Math.abs(gamma('C6H14O6')! - 13 / 3) < 1e-9, 'mannitol');
  });

  test('refuses to guess an ambiguous oxidation state', () => {
    assert.equal(gamma('C6H5FeO7'), null);
    assert.equal(gamma('CuC4H4O6'), null);
  });

  test('returns null for compounds without carbon', () => {
    assert.equal(gamma('(NH4)2SO4'), null);
  });
});

describe('derived quantities', () => {
  test('carbon mass fraction', () => {
    const glucose = carbonMassFraction(parseFormula('C6H12O6'));
    assert.ok(Math.abs(glucose - 0.4) < 0.001, `${glucose}`);
    // The hydrate dilutes the carbon.
    const hydrate = carbonMassFraction(parseFormula('C6H12O6*H2O'));
    assert.ok(hydrate < glucose);
    assert.ok(Math.abs(hydrate / glucose - 180.156 / 198.17) < 0.001);
  });

  test('particle count for osmolality', () => {
    assert.equal(particleCount(parseFormula('C6H12O6')), 1);
    assert.equal(particleCount(parseFormula('C2H3NaO2')), 2);
    assert.equal(particleCount(parseFormula('C4H4Na2O5')), 3);
    assert.equal(particleCount(parseFormula('NaCl')), 2);
    // Water of hydration does not become a particle.
    assert.equal(particleCount(parseFormula('C2H3NaO2*3H2O')), 2);
  });
});

describe('the reduction valences, rederived', () => {
  test('each is the oxidation number of that element in its reference state', () => {
    // The valence table is not a measurement. Once the reference states are
    // chosen -- CO2, H2O, NH3, sulfate and hydrogenphosphate, which this
    // project fixes and documents -- every valence follows from
    // electroneutrality. Deriving them here turns the table from something
    // taken on trust into something checkable, which matters because every
    // degree of reduction in the suite rests on it.
    //
    // Hydrogen at +1 is the single anchor, as it is in any oxidation-state
    // convention; oxygen follows from water, and the rest from oxygen.
    const H = 1;
    const O = -(2 * H); // H2O is neutral: 2(+1) + O = 0.

    const derived: Record<string, number> = {
      H,
      O,
      C: -(2 * O), //          CO2 neutral:   C + 2(-2) = 0  => +4
      N: -(3 * H), //          NH3 neutral:   N + 3(+1) = 0  => -3
      S: -2 - 4 * O, //        SO4(2-):       S + 4(-2) = -2 => +6
      P: -2 - H - 4 * O, //    HPO4(2-):      P + 1 + 4(-2) = -2 => +5
    };

    for (const [symbol, expected] of Object.entries(derived)) {
      assert.equal(
        ELEMENTS[symbol].valence,
        expected,
        `${symbol}: table says ${ELEMENTS[symbol].valence}, the reference ` +
          `state implies ${expected}`,
      );
    }
  });

  test('a metal counterion releases its own charge on oxidation', () => {
    // A neutral formula such as C2H3NaO2 carries sodium as a neutral atom,
    // so oxidising it to Na+ releases one electron. The valence is the
    // cation's charge, and nothing else.
    for (const [symbol, charge] of [
      ['Na', 1],
      ['K', 1],
      ['Li', 1],
      ['Mg', 2],
      ['Ca', 2],
    ] as const) {
      assert.equal(ELEMENTS[symbol].valence, charge, symbol);
    }
  });

  test('an element of ambiguous oxidation state has no valence at all', () => {
    // Iron and copper have no single answer, so the table refuses one and
    // every gamma containing them comes back null rather than wrong.
    assert.equal(ELEMENTS.Fe.valence, null);
    assert.equal(ELEMENTS.Cu.valence, null);
  });

  test('the derivation reproduces the textbook degrees of reduction', () => {
    // The end-to-end check: valences derived above, pushed through the
    // parser, must give the figures every textbook quotes.
    const expected: [string, number][] = [
      ['C6H12O6', 4], // glucose
      ['C3H8O3', 14 / 3], // glycerol, 4.667
      ['C2H6O', 6], // ethanol
      ['C2H4O2', 4], // acetic acid
      ['CH4', 8], // methane
      ['CH2O2', 2], // formic acid
    ];
    for (const [formula, gamma] of expected) {
      const value = degreeOfReduction(parseFormula(formula));
      assert.ok(
        value !== null && Math.abs(value - gamma) < 1e-9,
        `${formula}: ${value} instead of ${gamma}`,
      );
    }
  });
});

describe('particles per formula unit, where the old rule was wrong', () => {
  const count = (formula: string) => particleCount(parseFormula(formula));

  // The rule added exactly one particle for "the anion". That is right
  // when one polyatomic anion carries the whole charge and wrong whenever
  // a divalent cation is balanced by two monovalent ones. The charge
  // cannot settle it: -2 is one sulfate or two chlorides.
  test('a divalent cation with two monovalent anions gives three', () => {
    assert.equal(count('CaCl2'), 3);
    assert.equal(count('MgCl2'), 3);
    assert.equal(count('CaCl2.2H2O'), 3);
    assert.equal(count('MgCl2.6H2O'), 3);
  });

  // Ammonium is not an alkali metal and was left out, so the commonest
  // nitrogen source in defined media counted as a non-electrolyte.
  test('ammonium salts dissociate', () => {
    assert.equal(count('NH4Cl'), 2);
    assert.equal(count('(NH4)2SO4'), 3);
    assert.equal(count('(NH4)2HPO4'), 3);
  });

  // The narrowness of the ammonium test is the point: it must not fire on
  // ammonia, which is a dissolved gas, or on anything with carbon, which
  // is how an amino acid is told from an ammonium salt.
  test('and ammonia and amino acids do not', () => {
    assert.equal(count('NH3'), 1);
    assert.equal(count('C2H5NO2'), 1, 'glycine');
    assert.equal(count('CH4N2O'), 1, 'urea');
  });

  test('the cases that were already right stay right', () => {
    assert.equal(count('C6H12O6'), 1, 'glucose');
    assert.equal(count('NaCl'), 2);
    assert.equal(count('Na2SO4'), 3);
    assert.equal(count('MgSO4'), 2, 'both ions divalent, so two particles');
    assert.equal(count('MgSO4.7H2O'), 2, 'water of hydration is solvent');
    assert.equal(count('Na3C6H5O7'), 4, 'trisodium citrate');
    assert.equal(count('K2HPO4'), 3);
    assert.equal(count('KNO3'), 2);
  });

  // Documented misses, kept as tests so that fixing one is a deliberate
  // act and not a surprise.
  test('what the rule still gets wrong, on purpose and in writing', () => {
    assert.equal(count('NH4NO3'), 1, 'ammonium nitrate: should be 2');
    assert.equal(count('C2H7NO2'), 1, 'ammonium acetate: should be 2');
  });
});
