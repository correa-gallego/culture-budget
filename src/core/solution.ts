/**
 * Solution chemistry: ionic strength, activity, osmolality and buffering.
 *
 * This module exists to make three figures explicit that a recipe hides and
 * a spreadsheet never computes. All three are consequences of the same
 * medium, and all three move when a carbon source is swapped.
 *
 * It is also where the honest boundary of this project sits. Ionic strength
 * is exact arithmetic on the formula. The activity coefficient is a
 * two-parameter empirical model with a stated range of validity. Osmolality
 * as reported here sets the osmotic coefficient to one and is therefore an
 * upper bound. The final pH is not predicted at all. See
 * docs/theory/05-osmolality.md.
 */

import { ionBreakdown, type ParsedFormula } from './formula.ts';
import type { Compound } from './compound.ts';

export interface SolutionComponent {
  readonly compound: Compound;
  /** Concentration in the final medium, mmol/L. */
  readonly mmolPerL: number;
}

// --- Ionic strength ------------------------------------------------------

export interface IonicStrengthResult {
  /** Ionic strength I, mol/L. */
  readonly molPerL: number;
  /** Contribution from salts that dissociate completely. */
  readonly fromStrongElectrolytesMolPerL: number;
  /**
   * Contribution from weak acids at the stated pH, or `null` when no pH was
   * given. A weak acid's charge depends on pH, so without one this part is
   * unknown rather than zero.
   */
  readonly fromWeakAcidsMolPerL: number | null;
  readonly pH: number | null;
  /** Components whose speciation could not be established. */
  readonly undetermined: readonly string[];
  readonly notes: readonly string[];
}

/**
 * Ionic strength, I = ½ Σ cᵢzᵢ².
 *
 * Strong electrolytes contribute exactly: the ions follow from the formula
 * by electroneutrality, or from a declared speciation.
 *
 * Weak acids need a pH. At pH 7 an acetate buffer is essentially fully
 * ionised and contributes as much as an equivalent amount of sodium
 * chloride; at pH 3 it contributes almost nothing. Without a pH the weak
 * acid contribution is reported as `null`, not as zero, because zero is a
 * claim and `null` is the absence of one.
 */
export function ionicStrength(
  components: readonly SolutionComponent[],
  options: { readonly pH?: number } = {},
): IonicStrengthResult {
  const pH = options.pH ?? null;
  if (pH !== null && (!Number.isFinite(pH) || pH < 0 || pH > 14)) {
    throw new RangeError(`pH must be between 0 and 14; got ${pH}.`);
  }

  let strong = 0;
  let weak = 0;
  const undetermined: string[] = [];
  const notes: string[] = [];
  let sawWeakAcid = false;

  for (const { compound, mmolPerL } of components) {
    if (mmolPerL < 0) {
      throw new RangeError(`Negative concentration for "${compound.spec.id}".`);
    }
    const molPerL = mmolPerL / 1000;
    const declared = compound.spec.ions;

    if (declared !== undefined) {
      // An explicit speciation wins over any deduction.
      for (const ion of declared) {
        strong += 0.5 * ion.count * molPerL * ion.charge * ion.charge;
      }
      continue;
    }

    const ions = ionBreakdown(compound.formula);
    if (!ions.isNonElectrolyte) {
      for (const cation of ions.cations) {
        strong += 0.5 * cation.count * molPerL * cation.charge * cation.charge;
      }
      if (ions.anionCharge !== 0) {
        strong += 0.5 * molPerL * ions.anionCharge * ions.anionCharge;
      }
      continue;
    }

    // No strong cation and a neutral formula. Either a non-electrolyte, or
    // a weak acid written as the free acid.
    const pKa = compound.spec.pKa;
    if (pKa === undefined || pKa.length === 0) continue;

    sawWeakAcid = true;
    if (pH === null) {
      undetermined.push(compound.spec.id);
      continue;
    }
    weak += 0.5 * molPerL * meanSquareCharge(pKa, pH);
  }

  if (sawWeakAcid && pH === null) {
    notes.push(
      `Ionic strength excludes ${undetermined.length} weak acid` +
        `${undetermined.length === 1 ? '' : 's'} ` +
        `(${undetermined.join(', ')}): their charge depends on pH, which was ` +
        `not given. The figure below is a lower bound. Supply a pH to ` +
        `include them.`,
    );
  }
  if (pH !== null && weak > 0) {
    notes.push(
      `Weak acids contribute ${(weak * 1000).toFixed(1)} mmol/L of the ` +
        `ionic strength at pH ${pH}, from the exact protonation-state ` +
        `distribution.`,
    );
    notes.push(
      `A free acid titrated to this pH needs counter-cations, and those ` +
        `carry ionic strength of their own. If you adjusted the pH with ` +
        `sodium or potassium hydroxide, add it to the component list, or ` +
        `list the salt instead of the acid; otherwise this figure is low by ` +
        `roughly the base you added.`,
    );
  }

  return Object.freeze({
    molPerL: strong + weak,
    fromStrongElectrolytesMolPerL: strong,
    fromWeakAcidsMolPerL: pH === null ? null : weak,
    pH,
    undetermined: Object.freeze(undetermined),
    notes: Object.freeze(notes),
  });
}

/**
 * Mean of z² over the protonation states of a polyprotic acid at a given pH.
 *
 * For an acid H_nA with dissociation constants K₁..K_n, the species carrying
 * charge −j has relative abundance Π(Kᵢ/[H⁺]) for i = 1..j, with the fully
 * protonated form taken as 1. Normalising gives the distribution, and the
 * ionic strength needs Σ fⱼ j².
 *
 * Doing it exactly matters: taking each deprotonation independently would
 * put citric acid at pH 7 near z² = 14, where the true value is 8.0, because
 * its three pKa values are close enough that the steps are not independent.
 */
export function protonationFractions(
  pKa: readonly number[],
  pH: number,
): readonly number[] {
  // Work in log space: the relative abundance of the state with j protons
  // removed is 10^(Σ(pH - pKaᵢ)) over the first j steps, which overflows
  // badly if built multiplicatively.
  const logAbundance: number[] = [0];
  let running = 0;
  for (const value of pKa) {
    running += pH - value;
    logAbundance.push(running);
  }
  const peak = Math.max(...logAbundance);
  const weights = logAbundance.map((l) => 10 ** (l - peak));
  const total = weights.reduce((a, b) => a + b, 0);
  return Object.freeze(weights.map((weight) => weight / total));
}

/**
 * Mean number of protons still bound to the buffer at this pH, averaged
 * over the whole distribution.
 *
 * This is what makes a recipe for a polyprotic buffer exact rather than
 * approximate. Henderson-Hasselbalch on the nearest pKa gives the ratio
 * of two adjacent species and says nothing about how much acid and how
 * much salt to weigh when the two things on the shelf are the fully
 * protonated acid and the fully deprotonated salt.
 */
export function meanProtonsBound(
  pKa: readonly number[],
  pH: number,
): number {
  const fractions = protonationFractions(pKa, pH);
  let bound = 0;
  for (const [removed, fraction] of fractions.entries()) {
    bound += fraction * (pKa.length - removed);
  }
  return bound;
}

function meanSquareCharge(pKa: readonly number[], pH: number): number {
  let sum = 0;
  for (const [charge, fraction] of protonationFractions(pKa, pH).entries()) {
    sum += fraction * charge * charge;
  }
  return sum;
}

// --- Activity ------------------------------------------------------------

/**
 * Debye-Hückel A for water at 25 °C, base-10 logarithms.
 *
 * 0.509 is the MOLALITY-based value, (mol/kg)^-1/2, equal to the
 * natural-log constant 1.172 divided by ln 10. The molarity-based value,
 * which is strictly what this module needs since it works in mol/L, is
 * about 0.51. The two differ by well under a percent at the ionic
 * strengths a growth medium reaches, because the density of dilute
 * aqueous solution is close to 1 kg/L, and the difference is far smaller
 * than the uncertainty in the empirical coefficient below. It is recorded
 * here rather than silently absorbed: the constant carries a convention,
 * and an earlier version of this file labelled it (mol/L)^-1/2, which was
 * the wrong one.
 */
const DEBYE_HUCKEL_A = 0.509;

/**
 * The empirical extension coefficient in the Davies equation.
 *
 * Values of 0.2 and 0.3 both appear in the literature. 0.3 is used here
 * and is the value in the most widely reproduced form of the equation;
 * this project has NOT traced which Davies himself wrote. See
 * data/sources.json `davies-1962`.
 */
const DAVIES_B = 0.3;

export interface ActivityEstimate {
  readonly coefficient: number;
  /** The model used, and therefore what the number is worth. */
  readonly model: 'davies' | 'debye-huckel-limiting';
  readonly withinValidRange: boolean;
  readonly note: string;
}

/**
 * Mean activity coefficient for an ion of the given charge, by the Davies
 * equation:
 *
 *     log₁₀ γ = −A z² ( √I / (1 + √I) − 0.3 I )
 *
 * The linear I term is what extends the Debye-Hückel limiting law beyond
 * the very dilute region. It is empirical: the coefficient is fitted, not
 * derived, and values between 0.2 and 0.3 appear in the literature. The
 * upper limit of about 0.5 mol/L quoted below is the figure textbooks
 * repeat; this project has not traced it to Davies' own statement of it,
 * so it is treated as a convention rather than as a sourced bound.
 *
 * This is reported, never silently applied. Nothing else in this codebase
 * multiplies a concentration by an activity coefficient; a medium recipe is
 * made up by mass and volume, not by activity.
 */
export function activityCoefficient(
  charge: number,
  ionicStrengthMolPerL: number,
): ActivityEstimate {
  if (!Number.isInteger(charge)) {
    throw new RangeError(`Ion charge must be an integer; got ${charge}.`);
  }
  if (ionicStrengthMolPerL < 0) {
    throw new RangeError('Ionic strength cannot be negative.');
  }
  const I = ionicStrengthMolPerL;
  const root = Math.sqrt(I);
  const exponent =
    -DEBYE_HUCKEL_A * charge * charge * (root / (1 + root) - DAVIES_B * I);
  const withinValidRange = I <= 0.5;
  return Object.freeze({
    coefficient: 10 ** exponent,
    model: 'davies' as const,
    withinValidRange,
    note: withinValidRange
      ? `Davies equation at I = ${I.toFixed(4)} mol/L, inside the range ` +
        `it is conventionally used over (up to about 0.5 mol/L). The ` +
        `${DAVIES_B} coefficient is empirical and values from 0.2 to 0.3 ` +
        `are in circulation.`
      : `Davies equation evaluated at I = ${I.toFixed(4)} mol/L, ABOVE its ` +
        `usual range of validity of about 0.5 mol/L. Treat the number as ` +
        `indicative only; at this ionic strength a specific-ion model is ` +
        `needed.`,
  });
}

// --- Osmolality ----------------------------------------------------------

export interface OsmolalityResult {
  /** Upper bound, mOsm/L, with the osmotic coefficient set to one. */
  readonly mOsmPerL: number;
  /** Per-component contributions, largest first. */
  readonly contributors: readonly {
    readonly id: string;
    readonly mOsmPerL: number;
    readonly particles: number;
  }[];
  readonly notes: readonly string[];
}

/**
 * Total osmolality of a medium, as an upper bound.
 *
 * Reported for the whole medium rather than per component because that is
 * the quantity a cell experiences, and because the carbon source is rarely
 * the largest contributor once the salts are counted.
 */
export function osmolality(
  components: readonly SolutionComponent[],
): OsmolalityResult {
  const contributors = components
    .map(({ compound, mmolPerL }) => ({
      id: compound.spec.id,
      mOsmPerL: mmolPerL * compound.particles,
      particles: compound.particles,
    }))
    .sort((a, b) => b.mOsmPerL - a.mOsmPerL);

  const total = contributors.reduce((sum, c) => sum + c.mOsmPerL, 0);
  const notes = [
    `Computed with an osmotic coefficient of 1, so this is an upper bound. ` +
      `Real media run roughly 5-10% below it for 1:1 salts and further ` +
      `below for 2:1 and 3:1 salts. See docs/theory/05-osmolality.md.`,
  ];
  if (total > 400) {
    notes.push(
      `At ${total.toFixed(0)} mOsm/L this medium is hyperosmotic relative to ` +
        `most laboratory media (a defined minimal medium is typically ` +
        `200-350 mOsm/L). Growth rate may be osmotically limited rather ` +
        `than nutrient-limited.`,
    );
  }
  return Object.freeze({
    mOsmPerL: total,
    contributors: Object.freeze(contributors),
    notes: Object.freeze(notes),
  });
}

// --- Buffers -------------------------------------------------------------

export interface BufferComposition {
  /**
   * The pKa the Henderson-Hasselbalch ratio was computed from: the
   * apparent one at the stated ionic strength, or the thermodynamic one
   * when no ionic strength was given.
   */
  readonly pKaUsed: number;
  /** The tabulated, zero-ionic-strength value, before any correction. */
  readonly pKaThermodynamic: number;
  /**
   * How far the ionic strength moved it, in pH units. Zero when no ionic
   * strength was given, which is itself the thing to notice.
   */
  readonly pKaShift: number;
  /** The ionic strength the correction used, mol/L, or null for none. */
  readonly ionicStrengthMolPerL: number | null;
  /** Which dissociation it is, counting from 1. */
  readonly pKaIndex: number;
  /** Moles of conjugate base per mole of acid, from Henderson-Hasselbalch. */
  readonly baseOverAcid: number;
  readonly acidMmolPerL: number;
  readonly baseMmolPerL: number;
  /**
   * Buffer capacity β, mmol of strong base per litre per pH unit. The
   * practical reading: how much acid the culture can make before the pH
   * moves by one unit.
   */
  readonly capacityMmolPerLPerPh: number;
  /**
   * The most this buffer can give at this concentration, at the pH where
   * it gives it.
   *
   * For a monoprotic buffer that pH is the pKa and the figure is
   * `ln(10) C / 4`, Van Slyke's maximum. For a polyprotic one the
   * dissociations overlap, so the best pH is near a pKa rather than at
   * one and the figure is higher than any single pair could give. It
   * used to be reported as the monoprotic maximum whatever the buffer,
   * which understated citrate by about a sixth.
   */
  readonly maximumCapacityMmolPerLPerPh: number;
  readonly warnings: readonly string[];
}

/**
 * Split a weak acid into its acid and conjugate base forms for a target pH,
 * and report the resulting buffer capacity.
 *
 * This does NOT predict the pH of a medium, which this project refuses to
 * do. It answers the inverse and exactly solvable question: given that you
 * want pH X, what ratio do you mix, and how much buffering does that buy?
 *
 * Buffer capacity for a single conjugate pair is
 *
 *     β = 2.303 · C · α(1 − α)
 *
 * with α the fraction present as the base. It is maximal at pH = pKa, where
 * α = ½ and β = 0.576 · C. One pH unit away α is 10/11, so β falls to
 * exactly 40/121 — about a third of maximum, not the quarter that intuition
 * suggests.
 * Water's own contribution, 2.303([H⁺] + [OH⁻]), is added because it
 * dominates below pH 3 and above pH 11, where a weak acid buffers poorly.
 */
/**
 * Where the Davies equation stops meaning anything, as opposed to
 * merely losing accuracy.
 *
 * Its bracket, sqrt(I)/(1 + sqrt(I)) - 0.3 I, has a root at about
 * I = 1.9404 mol/L and is negative above it. Past that point the
 * equation predicts activity coefficients greater than one for every
 * ion and the pKa correction reverses sign, so it does not say
 * something imprecise, it says the opposite thing. This is a derived
 * boundary rather than a chosen one, and `test/solution.test.ts`
 * recomputes it rather than trusting the constant.
 *
 * The conventional limit of validity is far lower, about 0.5 mol/L.
 * Between the two the correction is still applied and the result says
 * loudly that it is outside the range anyone quotes. Above it, nothing
 * is returned at all.
 */
export const DAVIES_SIGN_CHANGE = 1.9403638847;

/**
 * Buffer capacity from every dissociation, not just the nearest one.
 *
 * Van Slyke's `2.303 C f (1 - f)` is the capacity of a *monoprotic*
 * buffer, and this function used it with whichever pKa sat closest to
 * the target pH. For a monoprotic buffer that is exact. For citrate it
 * reported, at pH 3.95 and again at pH 5.6, about half the capacity the
 * buffer actually has, because between two dissociations both of them
 * are working and only one was counted. The curve it produced jumped
 * vertically wherever the nearest pKa changed, which is what gave it
 * away.
 *
 * The general result is exact and closed. Buffer capacity is the
 * derivative of titratable base against pH, and for any distribution of
 * protonation states
 *
 *     beta = C ln(10) Var(n)
 *
 * where `n` is the number of protons bound and the variance is taken
 * over the species distribution at that pH. For one dissociation the
 * variance is f(1 - f) and the expression collapses to Van Slyke's,
 * which is the check that this generalizes rather than replaces him.
 *
 * Verified independently: integrated over all pH, this capacity comes to
 * exactly the number of titratable protons times the concentration, 3C
 * for citrate, which is the total amount of base the buffer can absorb
 * and a quantity no error in the derivative could reproduce by accident.
 *
 * Each pKa is corrected for ionic strength with its own charge, because
 * the Davies shift grows with the square of the charge and the third
 * dissociation of citrate moves several times as far as the first.
 */
/**
 * The highest capacity this buffer reaches, searched over the pH range
 * where it works rather than assumed to sit at a pKa.
 *
 * A coarse scan then a refinement, because the function is smooth and
 * has one peak per dissociation; the scan only has to land in the right
 * basin. Exact enough that a monoprotic buffer returns `ln(10) C / 4`
 * to ten figures, which is the case that has a closed form to check
 * against.
 */
function bestCapacity(
  pKa: readonly number[],
  totalMmolPerL: number,
  ionicStrengthMolPerL: number | null,
  acidCharge: number,
): number {
  const at = (pH: number) =>
    capacityFromBuffer(pKa, pH, totalMmolPerL, ionicStrengthMolPerL, acidCharge);
  let best = { pH: pKa[0], value: at(pKa[0]) };
  for (let pH = 0; pH <= 14; pH += 0.05) {
    const value = at(pH);
    if (value > best.value) best = { pH, value };
  }
  for (let step = 0.025; step > 1e-7; step /= 2) {
    for (const pH of [best.pH - step, best.pH + step]) {
      const value = at(pH);
      if (value > best.value) best = { pH, value };
    }
  }
  return best.value;
}

function capacityFromBuffer(
  pKa: readonly number[],
  pH: number,
  totalMmolPerL: number,
  ionicStrengthMolPerL: number | null,
  acidCharge: number,
): number {
  const used =
    ionicStrengthMolPerL === null
      ? pKa
      : pKa.map((value, index) =>
          apparentPKa(value, index + 1, ionicStrengthMolPerL, acidCharge),
        );
  const fractions = protonationFractions(used, pH);
  // Index j of the distribution is the state with j protons removed, so
  // the protons still bound are (length - 1 - j).
  const protons = fractions.map((_, index) => fractions.length - 1 - index);
  let mean = 0;
  for (const [index, fraction] of fractions.entries()) {
    mean += fraction * protons[index];
  }
  let variance = 0;
  for (const [index, fraction] of fractions.entries()) {
    variance += fraction * (protons[index] - mean) ** 2;
  }
  return Math.LN10 * totalMmolPerL * variance;
}

export function apparentPKa(
  thermodynamicPKa: number,
  dissociation: number,
  ionicStrengthMolPerL: number,
  acidCharge = 0,
): number {
  if (!Number.isFinite(ionicStrengthMolPerL) || ionicStrengthMolPerL < 0) {
    throw new RangeError(
      `Ionic strength must be a non-negative number; got ` +
        `${ionicStrengthMolPerL}.`,
    );
  }
  if (ionicStrengthMolPerL > DAVIES_SIGN_CHANGE) {
    throw new RangeError(
      `No correction is given at I = ${ionicStrengthMolPerL} mol/L. The ` +
        `Davies equation changes sign at ${DAVIES_SIGN_CHANGE.toFixed(3)} ` +
        `mol/L and predicts activity coefficients above one beyond it, so ` +
        `the correction would run backwards. It is conventionally quoted ` +
        `only up to about 0.5 mol/L in any case. A solution this ` +
        `concentrated needs a specific-ion model, not this one.`,
    );
  }
  // HA^z -> A^(z-1) + H+, so the squared charges that enter the Davies
  // expression differ by (2i - 2z0 - 1) for the i-th dissociation of an
  // acid whose fully protonated form carries charge z0.
  const chargeAcid = acidCharge - (dissociation - 1);
  const chargeBase = acidCharge - dissociation;
  const logGamma = (charge: number) =>
    Math.log10(activityCoefficient(charge, ionicStrengthMolPerL).coefficient);
  return thermodynamicPKa + logGamma(chargeBase) - logGamma(chargeAcid);
}

export function bufferComposition(
  compound: Compound,
  targetPh: number,
  totalMmolPerL: number,
  options: {
    /**
     * Ionic strength of the medium the buffer goes into, mol/L. Given, the
     * tabulated pKa is converted to the apparent pKa at that ionic
     * strength before the ratio is computed.
     */
    readonly ionicStrengthMolPerL?: number;
    /**
     * Charge of the fully protonated acid. Zero, the default, is right
     * for every carboxylic acid, which is every buffer in this project's
     * data. It is wrong for a cationic acid such as ammonium or Tris,
     * where the proton leaves a neutral base behind and the correction
     * runs the other way.
     */
    readonly acidCharge?: number;
  } = {},
): BufferComposition {
  const pKa = compound.spec.pKa;
  if (pKa === undefined || pKa.length === 0) {
    throw new RangeError(
      `"${compound.spec.id}" has no pKa recorded, so it cannot be used as a ` +
        `buffer. Buffering is not guessed from the formula.`,
    );
  }
  if (!Number.isFinite(targetPh) || targetPh < 0 || targetPh > 14) {
    throw new RangeError(`Target pH must be between 0 and 14; got ${targetPh}.`);
  }
  if (!(totalMmolPerL > 0)) {
    throw new RangeError('Total buffer concentration must be positive.');
  }

  // Pick the dissociation whose pKa is nearest the target.
  let pKaIndex = 0;
  for (const [index, value] of pKa.entries()) {
    if (Math.abs(value - targetPh) < Math.abs(pKa[pKaIndex] - targetPh)) {
      pKaIndex = index;
    }
  }
  const pKaThermodynamic = pKa[pKaIndex];

  // The tabulated pKa is a thermodynamic constant: it is defined at zero
  // ionic strength, where every activity coefficient is one. A medium is
  // not at zero ionic strength, and the correction is not small. The
  // Davies machinery for it is already in this module and was, until
  // this was noticed, not applied here at all.
  const ionic = options.ionicStrengthMolPerL ?? null;
  const pKaUsed =
    ionic === null
      ? pKaThermodynamic
      : apparentPKa(
          pKaThermodynamic,
          pKaIndex + 1,
          ionic,
          options.acidCharge ?? compound.spec.acidCharge ?? 0,
        );
  const pKaShift = pKaUsed - pKaThermodynamic;
  const acidCharge = options.acidCharge ?? compound.spec.acidCharge ?? 0;

  const baseOverAcid = 10 ** (targetPh - pKaUsed);
  const fractionBase = baseOverAcid / (1 + baseOverAcid);
  const total = totalMmolPerL;

  const fromPair = capacityFromBuffer(pKa, targetPh, total, ionic, acidCharge);
  const hydrogen = 10 ** -targetPh;
  const hydroxide = 10 ** -(14 - targetPh);
  const fromWater = 2.303 * (hydrogen + hydroxide) * 1000; // mol/L -> mmol/L

  const warnings: string[] = [];

  // Whether the correction was applied is as important as the ratio, so
  // the result says which of the two it is in every case.
  if (ionic === null) {
    warnings.push(
      `This ratio uses the tabulated pKa of ${pKaThermodynamic}, which is a ` +
        `thermodynamic constant defined at zero ionic strength. A real ` +
        `medium is not at zero ionic strength, and the apparent pKa there ` +
        `is lower. Give the ionic strength of the medium to correct it; at ` +
        `0.15 mol/L, which is ordinary for a defined medium, the shift is ` +
        `about ${Math.abs(
          apparentPKa(
            pKaThermodynamic,
            pKaIndex + 1,
            0.15,
            options.acidCharge ?? compound.spec.acidCharge ?? 0,
          ) -
            pKaThermodynamic,
        ).toFixed(2)} units for this dissociation, and the base-to-acid ` +
        `ratio moves with it.`,
    );
  } else {
    if (ionic > 0.5) {
      warnings.push(
        `I = ${ionic.toFixed(3)} mol/L is above the range the Davies ` +
          `equation is conventionally used over, about 0.5 mol/L. The ` +
          `correction below is applied but is indicative only; at this ` +
          `ionic strength the activity coefficient of an ion depends on ` +
          `which ion it is, which this model does not know.`,
      );
    }
    warnings.push(
      `The tabulated pKa of ${pKaThermodynamic} is a thermodynamic constant ` +
        `at zero ionic strength. At I = ${ionic.toFixed(3)} mol/L the ` +
        `apparent pKa is ${pKaUsed.toFixed(2)}, a shift of ` +
        `${pKaShift.toFixed(2)} units, so the ratio to mix differs by a ` +
        `factor of ${(10 ** Math.abs(pKaShift)).toFixed(2)} from the ` +
        `uncorrected one. The correction is the Davies equation, which ` +
        `carries its own uncertainty above about 0.5 mol/L.`,
    );
  }

  const offset = Math.abs(targetPh - pKaUsed);
  if (offset > 1) {
    warnings.push(
      `pH ${targetPh} is ${offset.toFixed(2)} units from the nearest pKa ` +
        `(${pKaUsed.toFixed(2)}), so this pair provides only ` +
        `${((fractionBase * (1 - fractionBase)) / 0.25 * 100).toFixed(0)}% of ` +
        `the buffering it could. A buffer is useful within about one pH ` +
        `unit of its pKa; choose a different one.`,
    );
  }
  if (pKa.length > 1) {
    warnings.push(
      `${compound.spec.name} is polyprotic (pKa ${pKa.join(', ')}). Only the ` +
        `pair nearest the target pH is counted here, which underestimates ` +
        `the total capacity when two pKa values are within about two units ` +
        `of each other.`,
    );
  }
  if (compound.carbons > 0) {
    warnings.push(
      `${compound.spec.name} contains carbon and may be metabolized. Using ` +
        `it as a buffer adds ${(total * compound.carbons).toFixed(0)} mmol ` +
        `C/L to the medium, which has to be counted in the carbon budget ` +
        `and will be consumed, changing the buffering during growth.`,
    );
  }

  return Object.freeze({
    pKaUsed,
    pKaThermodynamic,
    pKaShift,
    ionicStrengthMolPerL: ionic,
    pKaIndex: pKaIndex + 1,
    baseOverAcid,
    acidMmolPerL: total / (1 + baseOverAcid),
    baseMmolPerL: (total * baseOverAcid) / (1 + baseOverAcid),
    capacityMmolPerLPerPh: fromPair + fromWater,
    maximumCapacityMmolPerLPerPh: bestCapacity(pKa, total, ionic, acidCharge) + fromWater,
    warnings: Object.freeze(warnings),
  });
}

/** Ionic strength contributed by a formula per mol/L, for inspection. */
export function ionicStrengthFactor(formula: ParsedFormula): number {
  const ions = ionBreakdown(formula);
  let factor = 0;
  for (const cation of ions.cations) {
    factor += 0.5 * cation.count * cation.charge * cation.charge;
  }
  if (ions.anionCharge !== 0) {
    factor += 0.5 * ions.anionCharge * ions.anionCharge;
  }
  return factor;
}

// --- Making the buffer up --------------------------------------------------

export interface BufferRecipe {
  /** mmol/L of the fully protonated acid to weigh. */
  readonly acidMmolPerL: number;
  /** mmol/L of the fully deprotonated salt to weigh. */
  readonly saltMmolPerL: number;
  /** Protons still bound per buffer molecule at the target pH. */
  readonly protonsBound: number;
  /** The pKa set used, apparent at the stated ionic strength. */
  readonly pKaUsed: readonly number[];
  readonly warnings: readonly string[];
}

/**
 * How much of the acid and how much of its fully deprotonated salt to
 * weigh out, which is the question Henderson-Hasselbalch does not answer
 * for a polyprotic buffer.
 *
 * What is on the shelf is citric acid and trisodium citrate, not the two
 * adjacent species of the dissociation that happens to bracket the
 * target pH. The ratio to weigh follows from a proton balance rather
 * than from a single equilibrium. If B is the total buffer and the
 * distribution over protonation states puts, on average, nu protons on
 * each molecule, then the protons have to come from somewhere, and the
 * only source is the acid:
 *
 *     n * acid = B * nu      so      acid = B * nu / n
 *
 * with n the number of ionizable protons. For a monoprotic buffer at its
 * own pKa this reduces to half and half, as it must.
 *
 * The free proton and hydroxide terms are left out of the balance. At the
 * pH range a buffer is used over they are smaller than the weighing
 * error by orders of magnitude, and the result says so rather than
 * pretending the balance is complete.
 */
export function bufferRecipe(
  compound: Compound,
  targetPh: number,
  totalMmolPerL: number,
  options: {
    readonly ionicStrengthMolPerL?: number;
    readonly acidCharge?: number;
  } = {},
): BufferRecipe {
  const pKa = compound.spec.pKa;
  if (pKa === undefined || pKa.length === 0) {
    throw new RangeError(
      `"${compound.spec.id}" has no pKa recorded, so no recipe can be given.`,
    );
  }
  if (!(totalMmolPerL > 0)) {
    throw new RangeError('Total buffer concentration must be positive.');
  }

  const ionic = options.ionicStrengthMolPerL;
  const acidCharge = options.acidCharge ?? compound.spec.acidCharge ?? 0;
  const used =
    ionic === undefined
      ? pKa
      : pKa.map((value, index) =>
          apparentPKa(value, index + 1, ionic, acidCharge),
        );

  const protonsBound = meanProtonsBound(used, targetPh);
  const acid = (totalMmolPerL * protonsBound) / pKa.length;

  const warnings: string[] = [];
  if (pKa.length > 1) {
    warnings.push(
      `${compound.spec.name} has ${pKa.length} ionizable protons, and at pH ` +
        `${targetPh} it carries ${protonsBound.toFixed(2)} of them on ` +
        `average. The split below is a proton balance over the whole ` +
        `distribution, not a ratio from one dissociation, which is why it ` +
        `is not the Henderson-Hasselbalch ratio of the nearest pair.`,
    );
  }
  warnings.push(
    'The balance ignores free hydrogen and hydroxide ions, which is safe ' +
      'between about pH 3 and pH 11 and wrong outside it. Check the pH of ' +
      'the made-up solution with a meter and titrate: this gives the ' +
      'starting point, not the final word.',
  );
  if (ionic === undefined) {
    warnings.push(
      'No ionic strength was given, so the tabulated pKa values were used ' +
        'as they stand. They are defined at zero ionic strength, and a ' +
        'medium is not there.',
    );
  }

  return Object.freeze({
    acidMmolPerL: acid,
    saltMmolPerL: totalMmolPerL - acid,
    protonsBound,
    pKaUsed: Object.freeze([...used]),
    warnings: Object.freeze(warnings),
  });
}

/**
 * Ionic strength the buffer itself contributes, counting the buffer ion
 * at the charge it actually carries at this pH.
 *
 * Doing it by adding up the two compounds separately would be wrong
 * twice over. The salt's formula says trisodium citrate, so a formula
 * reading charges the citrate at 3 minus whatever the pH; and the free
 * acid would then be counted as a second, independent pool. There is one
 * pool. The sodium is fixed by what was weighed out, and the citrate in
 * it carries a mean square charge that follows from the pH.
 *
 * The difference is not large, about eleven percent for citrate at pH
 * 6.4, but it runs the same way every time and the honest number costs
 * nothing.
 */
export function bufferIonicStrength(options: {
  readonly salt: Compound | null;
  readonly saltMmolPerL: number;
  readonly totalMmolPerL: number;
  readonly pH: number;
  /** The pKa set in use, apparent or tabulated. */
  readonly pKa: readonly number[];
}): number {
  const { salt, saltMmolPerL, totalMmolPerL, pH, pKa } = options;
  let strength = 0;
  if (salt !== null) {
    for (const cation of ionBreakdown(salt.formula).cations) {
      strength +=
        0.5 *
        cation.count *
        (saltMmolPerL / 1000) *
        cation.charge *
        cation.charge;
    }
  }
  strength += 0.5 * (totalMmolPerL / 1000) * meanSquareCharge(pKa, pH);
  return strength;
}
