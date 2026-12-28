import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  anhydrousMolarMass,
  buildCompound,
  gramsPerLitre,
  isCarbonSource,
  millilitresForMass,
} from '../src/core/compound.ts';
import { compound, loadLibrary } from '../src/core/library.ts';
import { particleCount } from '../src/core/formula.ts';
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

describe('the dissolved-particle count of every compound in the library', () => {
  /**
   * The count that nothing else checks.
   *
   * Molar mass announces a bad formula: it comes out implausible and
   * somebody notices. The particle count does not. It is a small integer,
   * every value of it looks reasonable, and it feeds the osmolality
   * straight through to a page. Two bugs of exactly this kind have been
   * found in this repository already: calcium chloride counted as two
   * particles instead of three, and ammonium sulfate as one instead of
   * three.
   *
   * So the whole library is listed here with the count the chemistry
   * gives, reasoned per compound rather than computed, which is the only
   * way this test is worth anything. A new compound has to be added to
   * the list, and getting its formula wrong means contradicting the
   * number written beside it.
   */
  const EXPECTED: Readonly<Record<string, number>> = {
    // Non-electrolytes: sugars, polyols, alcohols.
    glucose: 1, 'glucose-monohydrate': 1, fructose: 1, galactose: 1,
    mannose: 1, xylose: 1, arabinose: 1, ribose: 1,
    'rhamnose-monohydrate': 1, sucrose: 1, maltose: 1,
    'maltose-monohydrate': 1, 'lactose-monohydrate': 1, cellobiose: 1,
    'trehalose-dihydrate': 1, 'raffinose-pentahydrate': 1, melibiose: 1,
    glycerol: 1, mannitol: 1, sorbitol: 1, inositol: 1, xylitol: 1,
    erythritol: 1, ethanol: 1, methanol: 1,
    // Weak acids, undissociated as weighed.
    'acetic-acid': 1, 'succinic-acid': 1, 'citric-acid': 1, 'malic-acid': 1,
    'formic-acid': 1, 'propionic-acid': 1, 'fumaric-acid': 1,
    'alpha-ketoglutaric-acid': 1, 'phosphoric-acid': 1, 'boric-acid': 1,
    edta: 1, 'nitrilotriacetic-acid': 1,
    // Alkali salts of monoprotic acids: cation plus anion.
    'sodium-acetate': 2, 'sodium-acetate-trihydrate': 2, 'sodium-pyruvate': 2,
    'sodium-lactate': 2, 'sodium-formate': 2, 'sodium-propionate': 2,
    'sodium-butyrate': 2, 'sodium-gluconate': 2,
    // Di- and trisodium salts.
    'disodium-succinate-hexahydrate': 3, 'disodium-malate': 3,
    'disodium-fumarate': 3, 'trisodium-citrate-dihydrate': 4,
    'trisodium-citrate': 4, 'edta-disodium-dihydrate': 3,
    // Nitrogen sources.
    urea: 1, 'ammonium-sulfate': 3, 'ammonium-chloride': 2,
    'ammonium-nitrate': 2, 'ammonium-acetate': 2,
    'monosodium-glutamate-monohydrate': 2, 'sodium-nitrate': 2,
    'potassium-nitrate': 2, 'ammonium-phosphate-monobasic': 2,
    'ammonium-phosphate-dibasic': 3,
    // Phosphates and sulfates.
    'potassium-phosphate-monobasic': 2, 'potassium-phosphate-dibasic': 3,
    'sodium-phosphate-dibasic': 3, 'sodium-phosphate-monobasic': 2,
    'sodium-phosphate-dibasic-heptahydrate': 3, 'trisodium-phosphate': 4,
    'potassium-sulfate': 3, 'sodium-sulfate': 3,
    // Chloride, calcium and magnesium. CaCl2 is the one a bug got wrong.
    'sodium-chloride': 2, 'calcium-chloride': 3,
    'calcium-chloride-dihydrate': 3, 'magnesium-chloride': 3,
    'magnesium-chloride-hexahydrate': 3, 'magnesium-sulfate': 2,
    'magnesium-sulfate-heptahydrate': 2, 'calcium-nitrate-tetrahydrate': 3,
    'calcium-carbonate': 2,
    // Trace metals. None of these cations is one particleCount can read
    // from the atoms, so each declares its ions and the declaration is
    // what sets the count. Remove a declaration and the figure silently
    // falls to one.
    'iron-ii-sulfate-heptahydrate': 2, 'iron-iii-chloride-hexahydrate': 4,
    'manganese-ii-sulfate-monohydrate': 2,
    'manganese-ii-chloride-tetrahydrate': 3,
    'zinc-sulfate-heptahydrate': 2, 'copper-ii-sulfate-pentahydrate': 2,
    'cobalt-ii-chloride-hexahydrate': 3, 'nickel-ii-chloride-hexahydrate': 3,
    'sodium-molybdate-dihydrate': 3, 'ammonium-molybdate-tetrahydrate': 7,
    'sodium-selenite': 3,
    // Buffers. Tris hydrochloride is the protonated form and a salt, so
    // two particles; the free base is a neutral molecule, so one.
    tris: 1, 'tris-hydrochloride': 2, hepes: 1, mops: 1, mes: 1,
    'sodium-bicarbonate': 2, 'sodium-carbonate': 3,
    // Amino acids and bases: zwitterions and neutral molecules.
    glycine: 1, 'l-alanine': 1, 'l-valine': 1, 'l-leucine': 1,
    'l-isoleucine': 1, 'l-proline': 1, 'l-phenylalanine': 1,
    'l-tryptophan': 1, 'l-methionine': 1, 'l-serine': 1, 'l-threonine': 1,
    'l-cysteine': 1, 'l-tyrosine': 1, 'l-asparagine': 1, 'l-glutamine': 1,
    'l-aspartic-acid': 1, 'l-glutamic-acid': 1, 'l-lysine': 1,
    'l-arginine': 1, 'l-histidine': 1, uracil: 1, adenine: 1,
    // Antibiotics.
    'ampicillin-sodium': 2, 'carbenicillin-disodium': 3,
    chloramphenicol: 1, kanamycin: 1, tetracycline: 1, 'hygromycin-b': 1,
  };

  test('is the one the chemistry gives, for every compound', () => {
    const library = loadLibrary();
    for (const entry of library.compounds.values()) {
      const expected = EXPECTED[entry.spec.id];
      assert.notEqual(
        expected,
        undefined,
        `"${entry.spec.id}" is in the library and not in this test. Work out ` +
          `what its formula "${entry.spec.formula}" gives on dissolving and ` +
          `add it, because nothing else will catch a wrong one.`,
      );
      assert.equal(
        entry.particles,
        expected,
        `"${entry.spec.id}" (${entry.spec.formula}) dissolves to ` +
          `${entry.particles} particles; the chemistry says ${expected}`,
      );
    }
  });

  test('and the test lists nothing the library does not hold', () => {
    const library = loadLibrary();
    for (const id of Object.keys(EXPECTED)) {
      assert.ok(library.compounds.has(id), `"${id}" is no longer in the library`);
    }
  });

  test('every compound carries a Spanish name', () => {
    // The data layer is bilingual and the audit does not enforce it, which
    // makes nameEs the field most likely to be skipped on a new entry.
    for (const entry of loadLibrary().compounds.values()) {
      const spanish = entry.spec.nameEs;
      assert.ok(
        spanish !== undefined && spanish.trim().length > 0,
        `"${entry.spec.id}" has no nameEs`,
      );
      // A Spanish name identical to the English one is usually a
      // forgotten translation, but sometimes it is simply the word: an
      // acronym, or a name Spanish spells the same way. Those are listed,
      // so that the next one is a decision rather than an omission.
      const SAME_IN_BOTH = new Set([
        'sorbitol',
        'urea',
        'hepes',
        'mops',
        'mes',
      ]);
      if (!SAME_IN_BOTH.has(entry.spec.id)) {
        assert.notEqual(
          spanish,
          entry.spec.name,
          `"${entry.spec.id}" repeats its English name as its Spanish one. ` +
            `If that is right, add it to SAME_IN_BOTH.`,
        );
      }
    }
  });

  test('the hydrate tag and the formula agree, for every compound', () => {
    // The tag is what a picker filters on, so a hydrate without it is
    // invisible to someone looking for one, and nothing about the result
    // of a calculation would ever look wrong. Monosodium glutamate
    // monohydrate carried the water and not the tag until 28 December
    // 2026. `npm run audit-data` now refuses this too; it is here as well
    // because the audit is a separate command and the tests are not.
    for (const entry of loadLibrary().compounds.values()) {
      const tagged = (entry.spec.tags ?? []).includes('hydrate');
      assert.equal(
        tagged,
        entry.formula.hydration > 0,
        `"${entry.spec.id}" (${entry.spec.formula}) carries ` +
          `${entry.formula.hydration} water(s) and is ` +
          `${tagged ? '' : 'not '}tagged a hydrate`,
      );
    }
  });

  test('a declared speciation sets the particle count, and an empty one does not', () => {
    // Urea declares no ions at all, which is how it states that it carries
    // zero ionic strength. It is still one dissolved particle, so an empty
    // declaration must fall through to the formula rather than report zero.
    assert.deepEqual(compound('urea').spec.ions, []);
    assert.equal(compound('urea').particles, 1);
    // Iron(II) sulfate declares two ions and gets two particles. Without
    // the declaration the atoms give one, because iron is in no cation
    // list, which is what this behavior exists to prevent.
    const iron = compound('iron-ii-sulfate-heptahydrate');
    assert.equal(iron.particles, 2);
    assert.equal(particleCount(iron.formula), 1);
  });
});
