/**
 * A compound as it exists on the shelf: a formula, plus the practical
 * attributes that make a bench recipe differ from a textbook calculation.
 *
 * The distinction this module exists to enforce: a *formula* is chemistry,
 * a *compound* is a jar. Sodium acetate trihydrate and anhydrous sodium
 * acetate are the same chemistry and different jars, and weighing one as if
 * it were the other is a 1.66-fold error in carbon delivered.
 */

import {
  carbonCount,
  carbonMassFraction,
  degreeOfReduction,
  molarMass,
  parseFormula,
  particleCount,
  type ParsedFormula,
} from './formula.ts';

export interface CompoundSpec {
  /** Stable key, e.g. `sodium-acetate-trihydrate`. */
  readonly id: string;
  /** Display name, English. */
  readonly name: string;
  /** Display name, Spanish. */
  readonly nameEs?: string;
  /** Formula as weighed, hydration included: `C2H3NaO2*3H2O`. */
  readonly formula: string;
  /** CAS registry number, when known. */
  readonly cas?: string;
  /**
   * Mass fraction of the stated compound in the material, 0 to 1.
   * Defaults to 1. A 95% pure substrate delivers 95% of the carbon.
   */
  readonly purity?: number;
  /** Solubility in water, g/L, with the temperature it was measured at. */
  readonly solubility?: { readonly gPerL: number; readonly celsius: number };
  /**
   * Density of the NEAT LIQUID reagent, g/mL, with its temperature.
   *
   * Present only for compounds dispensed by volume. Deliberately not the
   * crystal density of a solid: nobody measures out a solid by volume, and
   * storing one would invite exactly that error. Its presence is what makes
   * a recipe report millilitres as well as grams.
   */
  readonly liquidDensity?: { readonly gPerMl: number; readonly celsius: number };
  /** Acid dissociation constants, for the pH warning. */
  readonly pKa?: readonly number[];
  /**
   * Charge of the fully protonated acid, when it is not zero.
   *
   * It decides which way the ionic-strength correction to the pKa runs,
   * and nothing else. Zero is right for every carboxylic acid, where the
   * proton leaves an anion behind, and wrong for a cationic acid such as
   * ammonium or Tris, where it leaves a neutral base. Getting it wrong
   * reverses the sign of the correction rather than merely scaling it,
   * so the audit insists on it wherever a stored pKa is high enough that
   * the acid might be cationic.
   */
  readonly acidCharge?: number;
  /**
   * For a fully deprotonated salt, the id of the acid it pairs with.
   *
   * A buffer is made from what is on the shelf, which is the acid and
   * its salt, and the two are different entries here. This is the only
   * link between them, and the audit checks that the pair shares a pKa
   * list and that the salt carries one cation per ionizable proton, so
   * the proton balance in `bufferRecipe` is sound.
   */
  readonly conjugateAcid?: string;
  /**
   * Ions released on dissolution, for compounds whose speciation cannot be
   * deduced from the formula.
   *
   * `(NH4)2SO4` parses to N2H8SO4. Nothing in those atom counts says the
   * nitrogen is ammonium rather than an amine, and the project does not
   * guess, so an ammonium salt declares its ions here. Salts of Na, K, Li,
   * Mg and Ca need no declaration: `ionBreakdown` deduces them from
   * electroneutrality. Validated against the formula's charge at load time.
   */
  readonly ions?: readonly {
    /** Display formula of the ion, e.g. `NH4+`. */
    readonly name: string;
    readonly charge: number;
    /** Ions of this kind per formula unit. */
    readonly count: number;
  }[];
  /**
   * Free-form classification: `sugar`, `hydrate`, `osmotic-balancer`.
   * Used for filtering a picker, never by the calculations themselves.
   */
  readonly tags?: readonly string[];
  /** Keys into data/sources.json backing the non-derived fields. */
  readonly sources?: readonly string[];
  /** Free-text caveats shown with any recipe using this compound. */
  readonly notes?: string;
}

/** A compound with everything derivable from its formula precomputed. */
export interface Compound {
  readonly spec: CompoundSpec;
  readonly formula: ParsedFormula;
  /** g/mol, as weighed (hydration included). */
  readonly molarMass: number;
  /** Carbon atoms per formula unit. */
  readonly carbons: number;
  /** g C per g weighed, purity included. */
  readonly carbonMassFraction: number;
  /** Electron equivalents per carbon; `null` if ambiguous. */
  readonly gamma: number | null;
  /**
   * Dissolved particles per formula unit: the declared speciation's ion
   * count where one is declared, and otherwise what the atoms imply.
   */
  readonly particles: number;
  /** Purity as a fraction, 1 when unstated. */
  readonly purity: number;
  /** True when the reagent is measured by volume rather than weighed. */
  readonly isLiquid: boolean;
}

export function buildCompound(spec: CompoundSpec): Compound {
  const purity = spec.purity ?? 1;
  if (purity <= 0 || purity > 1) {
    throw new RangeError(
      `Purity for "${spec.id}" must be in (0, 1]; got ${purity}.`,
    );
  }
  const formula = parseFormula(spec.formula);

  // A declared speciation that does not balance is a data entry error, and
  // it would silently corrupt every ionic strength computed from it.
  if (spec.ions !== undefined) {
    const net = spec.ions.reduce((sum, ion) => sum + ion.charge * ion.count, 0);
    if (net !== formula.charge) {
      throw new RangeError(
        `Declared ions for "${spec.id}" carry a net charge of ${net}, but ` +
          `the formula "${spec.formula}" carries ${formula.charge}. One of ` +
          `the two is wrong.`,
      );
    }
    if (spec.ions.some((ion) => ion.count <= 0 || !Number.isInteger(ion.count))) {
      throw new RangeError(
        `Ion counts for "${spec.id}" must be positive integers.`,
      );
    }
  }

  // A declared speciation is authoritative for the dissolved-particle
  // count as well as for the ionic strength. Without this, a compound
  // could declare its ions, have them validated against the formula's
  // charge, contribute the right ionic strength, and still report an
  // osmolality computed from the atom counts that the declaration exists
  // precisely because nothing can read.
  //
  // That is the case for every transition-metal salt in the library.
  // `particleCount` counts Na, K, Li, Mg, Ca and ammonium; iron,
  // manganese, zinc, copper, cobalt and nickel are in none of those, so
  // FeSO4*7H2O came back as one particle rather than two and nothing
  // anywhere said so. The same class of error had already been found
  // twice, in calcium chloride and in ammonium sulfate.
  //
  // An EMPTY declaration is not the same as none: it says the compound
  // releases no ions at all, which is how urea states that it carries no
  // ionic strength. Urea is still one dissolved particle, so an empty
  // list falls through to the formula rather than reporting zero.
  const declaredParticles =
    spec.ions !== undefined && spec.ions.length > 0
      ? spec.ions.reduce((sum, ion) => sum + ion.count, 0)
      : null;

  return Object.freeze({
    spec,
    formula,
    molarMass: molarMass(formula),
    carbons: carbonCount(formula),
    carbonMassFraction: carbonMassFraction(formula) * purity,
    gamma: degreeOfReduction(formula),
    particles: declaredParticles ?? particleCount(formula),
    purity,
    isLiquid: spec.liquidDensity !== undefined,
  });
}

/** True when the compound can serve as a carbon source. */
export function isCarbonSource(compound: Compound): boolean {
  return compound.carbons > 0;
}

/**
 * Grams of material as supplied, per litre, for a target concentration.
 *
 * One function because the conversion appeared twice: in `stock.ts`,
 * dividing by purity, and inline on the buffers page, not dividing by
 * it. Every compound in the library is currently pure, so `purity`
 * defaults to 1 and the two agreed. They would have stopped agreeing the
 * day anyone recorded a purity, and the two pages would then have told
 * you to weigh different amounts of the same salt for the same
 * concentration, with nothing to show which was right.
 */
export function gramsPerLitre(compound: Compound, mmolPerL: number): number {
  return (mmolPerL * compound.molarMass) / 1000 / compound.purity;
}

/**
 * Millilitres of the neat reagent delivering a given mass, or `null` when
 * the compound is a solid and is therefore weighed.
 *
 * Purity is deliberately NOT applied here: the mass passed in is already
 * the mass of material to measure out, impurity included, so dividing by
 * density gives the volume of that material as supplied.
 */
export function millilitresForMass(
  compound: Compound,
  grams: number,
): number | null {
  const density = compound.spec.liquidDensity;
  if (density === undefined) return null;
  return grams / density.gPerMl;
}

/**
 * Molar mass of the anhydrous form, for reporting the hydrate penalty.
 * Returns the same value when the compound is not a hydrate.
 */
export function anhydrousMolarMass(compound: Compound): number {
  const { hydration } = compound.formula;
  if (hydration === 0) return compound.molarMass;
  const water = 2 * 1.008 + 15.999;
  return compound.molarMass - hydration * water;
}
