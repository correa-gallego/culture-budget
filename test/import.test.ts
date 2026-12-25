import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAgainstPubChem,
  checkMolarMass,
  importMediaDiveMedium,
  ImportError,
  normaliseFormula,
  type MediaDiveMedium,
} from '../src/core/import.ts';
import { molarMass, parseFormula } from '../src/core/formula.ts';

/**
 * MediaDive medium 3, AZOTOBACTER MEDIUM, trimmed from the live
 * /rest/medium/3 response. Kept as a fixture so the tests need no network.
 */
function azotobacter(): MediaDiveMedium {
  return {
    medium: {
      id: 3,
      name: 'AZOTOBACTER MEDIUM',
      complex_medium: 'no',
      min_pH: 7,
      max_pH: 7,
      link: 'https://www.dsmz.de/microorganisms/medium/pdf/DSMZ_Medium3.pdf',
    },
    solutions: [
      {
        name: 'Main sol. 1',
        volume: 1000,
        recipe: [
          { compound: 'Glucose', compound_id: 5, g_l: 5, optional: 0 },
          { compound: 'Mannitol', compound_id: 6, g_l: 5, optional: 0 },
          { compound: 'CaCl2 x 2 H2O', compound_id: 7, g_l: 0.1, optional: 0 },
          { compound: 'MgSO4 x 7 H2O', compound_id: 8, g_l: 0.1, optional: 0 },
          { compound: 'K2HPO4', compound_id: 10, g_l: 0.9, optional: 0 },
          { compound: 'KH2PO4', compound_id: 11, g_l: 0.1, optional: 0 },
          { compound: 'Agar', compound_id: 3, g_l: 15, optional: 0 },
          { compound: 'Distilled water', compound_id: 4, g_l: null, optional: 0 },
        ],
      },
    ],
  };
}

describe('normalising a MediaDive formula', () => {
  test('a plain formula passes through unchanged in Hill order', () => {
    assert.equal(normaliseFormula('C6H12O6').formula, 'C6H12O6');
    assert.equal(normaliseFormula('C2H3NaO2').formula, 'C2H3NaO2');
  });

  test('fragments are summed and the water is collected', () => {
    // SO4.7H2O.Mg is MgSO4 x 7 H2O written with the water in the middle.
    // The project's own parser rejects this outright, which is why the
    // importer exists.
    assert.throws(() => parseFormula('SO4.7H2O.Mg'));

    const result = normaliseFormula('SO4.7H2O.Mg');
    assert.equal(result.formula, 'MgO4S*7H2O');
    assert.equal(result.hydration, 7);
    assert.doesNotThrow(() => parseFormula(result.formula));
  });

  test('accepts the " x " separator used in MediaDive names', () => {
    assert.equal(
      normaliseFormula('MgSO4 x 7 H2O').formula,
      normaliseFormula('SO4.7H2O.Mg').formula,
    );
  });

  test('reproduces the molar mass MediaDive reports', () => {
    // MediaDive gives 246.476 for MgSO4 x 7 H2O; this project computes
    // 246.466 from the IUPAC table. A 0.004% gap is an atomic-weight
    // revision, not a disagreement about the compound.
    const result = normaliseFormula('SO4.7H2O.Mg');
    const check = checkMolarMass(result.formula, 246.476);
    assert.equal(check.agrees, true);
    assert.ok(check.relativeDifference < 0.0001, `${check.relativeDifference}`);
    assert.match(check.verdict, /atomic-weight table revision/);
  });

  test('detects the acid-beside-its-cation notation', () => {
    // H3O4P.K sums to KH3PO4, one hydrogen more than KH2PO4 really has,
    // because the potassium replaced a proton rather than joining it. The
    // mass check is what catches it.
    const result = normaliseFormula('H3O4P.K');
    assert.equal(result.formula, 'H3KO4P');
    const naive = checkMolarMass(result.formula, 136.085);
    assert.equal(naive.agrees, false);

    // The correction is proposed...
    assert.equal(result.alternative, 'H2KO4P');
    assert.ok(
      result.notes.some((n) => n.includes('over-counts hydrogen')),
      result.notes.join(' | '),
    );

    // ...and it is the right one.
    const corrected = checkMolarMass(result.alternative!, 136.085);
    assert.equal(corrected.agrees, true);
  });

  test('never applies the correction on its own', () => {
    // A formula is the one thing this project never guesses. The primary
    // result is always the literal fragment sum.
    const result = normaliseFormula('H3O4P.K');
    assert.notEqual(result.formula, result.alternative);
    assert.ok(
      Math.abs(molarMass(parseFormula(result.formula)) - 137.092) < 0.01,
    );
  });

  test('does not propose stripping hydrogen from a salt already written whole', () => {
    // Trisodium citrate dihydrate carries its sodiums inside the fragment,
    // so there is no proton to remove. An earlier version of this rule
    // fired here and proposed C6H2Na3O7, which is wrong.
    const result = normaliseFormula('2H2O.C6H5Na3O7');
    assert.equal(result.formula, 'C6H5Na3O7*2H2O');
    assert.equal(result.alternative, null);
    assert.ok(
      Math.abs(molarMass(parseFormula(result.formula)) - 294.1) < 0.05,
    );
  });

  test('refuses a formula that is only water', () => {
    assert.throws(() => normaliseFormula('2H2O'), ImportError);
  });

  test('refuses an unreadable fragment with the reason', () => {
    assert.throws(() => normaliseFormula('C6H12O6.Xx'), ImportError);
  });
});

describe('importing a MediaDive medium', () => {
  test('reads the ingredients and keeps the attribution', () => {
    const medium = importMediaDiveMedium(azotobacter());
    assert.equal(medium.id, 3);
    assert.equal(medium.name, 'AZOTOBACTER MEDIUM');
    assert.equal(medium.ingredients.length, 8);
    assert.match(medium.attribution, /CC BY 4\.0/);
    assert.match(medium.attribution, /MediaDive/);
  });

  test('accepts the payload with or without the `data` wrapper', () => {
    const wrapped = { data: azotobacter() };
    assert.equal(
      importMediaDiveMedium(wrapped).name,
      importMediaDiveMedium(azotobacter()).name,
    );
  });

  test('disagrees with MediaDive when a "defined" medium contains agar', () => {
    // MediaDive marks medium 3 as not complex, yet it contains agar and
    // distilled water. Agar has no formula, so the elemental budget of this
    // medium is not fully knowable, and saying so is the useful behaviour.
    const medium = importMediaDiveMedium(azotobacter());
    assert.equal(medium.defined, false);
    assert.ok(
      medium.warnings.some((w) => w.includes('does not mark this medium as complex')),
      medium.warnings.join(' | '),
    );
    assert.ok(medium.ingredients.find((i) => i.name === 'Agar')!.complex);
  });

  test('flags an ingredient with no mass', () => {
    const medium = importMediaDiveMedium(azotobacter());
    const water = medium.ingredients.find((i) => i.name === 'Distilled water')!;
    assert.equal(water.gPerL, null);
    assert.equal(water.complex, true);
  });

  test('refuses a complex medium with a reason, not a silent zero', () => {
    const complex: MediaDiveMedium = {
      medium: { id: 1, name: 'NUTRIENT AGAR', complex_medium: 'yes' },
      solutions: [
        {
          recipe: [
            { compound: 'Peptone', g_l: 5, optional: 0 },
            { compound: 'Meat extract', g_l: 3, optional: 0 },
          ],
        },
      ],
    };
    const medium = importMediaDiveMedium(complex);
    assert.equal(medium.defined, false);
    assert.ok(
      medium.warnings.some((w) => w.includes('unknowable rather than merely unknown')),
      medium.warnings.join(' | '),
    );
  });

  test('refuses a payload that is not a medium', () => {
    assert.throws(() => importMediaDiveMedium({} as MediaDiveMedium), ImportError);
    assert.throws(
      () => importMediaDiveMedium({ medium: { id: 1 }, solutions: [] }),
      /no recipe rows/,
    );
  });

  test('reports optional ingredients as a decision to make', () => {
    const payload = azotobacter();
    const withOptional: MediaDiveMedium = {
      ...payload,
      solutions: [
        {
          recipe: [
            { compound: 'Glucose', g_l: 5, optional: 0 },
            { compound: 'Yeast extract', g_l: 1, optional: 1 },
          ],
        },
      ],
    };
    const medium = importMediaDiveMedium(withOptional);
    assert.ok(
      medium.warnings.some((w) => w.includes('marked optional')),
      medium.warnings.join(' | '),
    );
  });
});

describe('cross-checking against PubChem', () => {
  test('catches the collapsed hydrate, which is the whole point', () => {
    // PubChem returns C2H9NaO5 for sodium acetate trihydrate, CID 23665404.
    // Right mass, right gamma, no hydration state. Adopting that formula
    // would silence the hydrate warning and break anhydrousMolarMass.
    const check = checkAgainstPubChem('C2H3NaO2*3H2O', {
      CID: 23665404,
      MolecularFormula: 'C2H9NaO5',
      MolecularWeight: '136.08',
      Title: 'Sodium Acetate Trihydrate',
    });
    assert.equal(check.hydrationCollapsed, true);
    assert.equal(check.mass!.agrees, true);
    assert.ok(
      check.warnings.some((w) => w.includes('carries no hydration state')),
      check.warnings.join(' | '),
    );
  });

  test('offers the CID as an identifier and nothing else', () => {
    const check = checkAgainstPubChem('C6H12O6', {
      CID: 5793,
      MolecularFormula: 'C6H12O6',
      MolecularWeight: '180.16',
    });
    assert.equal(check.identifier, 'PubChem CID 5793');
    assert.equal(check.hydrationCollapsed, false);
    assert.deepEqual(check.warnings, []);
    // The returned object offers no formula to adopt.
    assert.ok(!('formula' in check));
  });

  test('reports a real mass disagreement', () => {
    const check = checkAgainstPubChem('C6H12O6', {
      CID: 1,
      MolecularWeight: '342.30',
    });
    assert.equal(check.mass!.agrees, false);
    assert.ok(
      check.warnings.some((w) => w.includes('Check the hydration state')),
      check.warnings.join(' | '),
    );
  });

  test('copes with a record that has no mass at all', () => {
    const check = checkAgainstPubChem('C6H12O6', { CID: 5793 });
    assert.equal(check.mass, null);
    assert.equal(check.identifier, 'PubChem CID 5793');
  });
});
