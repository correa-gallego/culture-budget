/**
 * Which resource runs out first.
 *
 * This is the question behind most chemostat and resource-competition work,
 * and it is the one a g/L recipe hides. A medium is not "glucose-limited"
 * because glucose is the carbon source; it is glucose-limited only if
 * glucose runs out before nitrogen, phosphorus or sulfur does. Equalising
 * carbon across treatments changes the supply ratio of every other element,
 * so a design that is carbon-limited on glucose can become nitrogen-limited
 * on ethanol without anyone intending it.
 *
 * The calculation is the Sprengel-Liebig law of the minimum applied to an elemental
 * budget: convert the medium to mol of each element per litre, divide by the
 * demand per unit biomass, and the smallest quotient is the ceiling.
 */

import type { Compound } from './compound.ts';
import { ELEMENTS, MACRONUTRIENTS, type Macronutrient } from './elements.ts';

/**
 * Elemental composition of dry biomass, normalised to one carbon.
 *
 * `undefined` for an element means "not characterised": that element is
 * reported as un-analysed rather than silently assumed to be non-limiting.
 */
/**
 * A published spread for an element whose content is not a constant.
 *
 * Phosphorus is the reason this exists. Phosphorus is mostly in ribosomes,
 * ribosome content scales with growth rate, and growth rate is the variable
 * a chemostat sets. A single figure for P per C would therefore be
 * confidently wrong in exactly the regime the tool is used in. Sulfur
 * spreads for a different reason: it is simply measured less often.
 */
export interface ElementRange {
  readonly low: number;
  readonly high: number;
  /** Keys into data/sources.json, one per end of the range where possible. */
  readonly sources?: readonly string[];
  readonly note?: string;
}

/** Elements that may carry a published range alongside a point estimate. */
export const RANGED_ELEMENTS = ['N', 'P', 'S', 'K', 'Mg'] as const;
export type RangedElement = (typeof RANGED_ELEMENTS)[number];

export interface BiomassComposition {
  readonly id: string;
  readonly name: string;
  /** Display name, Spanish. */
  readonly nameEs?: string;
  /** H per C. */
  readonly H: number;
  /** O per C. */
  readonly O: number;
  /** N per C. */
  readonly N: number;
  /** P per C. */
  readonly P?: number;
  /** S per C. */
  readonly S?: number;
  readonly K?: number;
  readonly Mg?: number;
  /** Keys into data/sources.json. */
  readonly sources?: readonly string[];
  /** Caveats shown with any analysis using this composition. */
  readonly notes?: string;
  /**
   * Published spread for elements whose content varies. The point estimates
   * above drive the headline result; these drive `limitingSensitivity`,
   * which says whether that result survives the spread.
   */
  readonly ranges?: {
    readonly [K in RangedElement]?: ElementRange;
  };
}

export interface MediumComponent {
  readonly compound: Compound;
  /** Concentration in the final medium, mmol/L. */
  readonly mmolPerL: number;
}

export interface ElementBudget {
  readonly element: string;
  /** Supplied in the medium, mmol/L. */
  readonly suppliedMmolPerL: number;
  /** Demand per C-mol of biomass, mol/C-mol. */
  readonly demandPerCmol: number | null;
  /** Biomass this element alone would support, C-mmol/L. */
  readonly ceilingCmmolPerL: number | null;
  /** Which compounds contributed, for tracing a surprising result. */
  readonly contributors: readonly { id: string; mmolPerL: number }[];
}

export interface LimitingAnalysis {
  readonly budgets: readonly ElementBudget[];
  /** The element with the lowest ceiling, or `null` if none was analysable. */
  readonly limiting: string | null;
  /** Predicted maximum biomass, C-mmol/L and g dry weight/L. */
  readonly maxBiomassCmmolPerL: number | null;
  readonly maxBiomassGPerL: number | null;
  /** Elements present in the medium but not characterised in the biomass. */
  readonly unanalysed: readonly string[];
  readonly notes: readonly string[];
}

/** Molar mass of one C-mol of biomass, g/C-mol, ash-free. */
export function biomassMolarMass(composition: BiomassComposition): number {
  let mass = ELEMENTS.C.mass;
  for (const element of ['H', 'O', 'N', 'P', 'S', 'K', 'Mg'] as const) {
    const stoich = composition[element];
    if (stoich !== undefined) mass += ELEMENTS[element].mass * stoich;
  }
  return mass;
}

/**
 * @param components  the complete medium, as compounds and concentrations
 * @param composition biomass elemental composition
 * @param carbonYield C-mol biomass per C-mol substrate consumed. The only
 *   element with a yield below ~1: the rest is assimilated, while much of
 *   the carbon leaves as CO2. Typical aerobic values are 0.4-0.6.
 */
export function analyseLimiting(
  components: readonly MediumComponent[],
  composition: BiomassComposition,
  carbonYield: number,
): LimitingAnalysis {
  if (!(carbonYield > 0 && carbonYield <= 1)) {
    throw new RangeError(
      `carbonYield must be in (0, 1]; got ${carbonYield}. It is C-mol ` +
        `biomass per C-mol substrate, not a percentage.`,
    );
  }

  const supplied = new Map<string, { total: number; by: Map<string, number> }>();
  for (const { compound, mmolPerL } of components) {
    if (mmolPerL < 0) {
      throw new RangeError(
        `Negative concentration for "${compound.spec.id}".`,
      );
    }
    for (const [symbol, count] of Object.entries(compound.formula.atoms)) {
      const entry = supplied.get(symbol) ?? { total: 0, by: new Map() };
      const amount = mmolPerL * count;
      entry.total += amount;
      entry.by.set(compound.spec.id, (entry.by.get(compound.spec.id) ?? 0) + amount);
      supplied.set(symbol, entry);
    }
  }

  const notes: string[] = [];
  const budgets: ElementBudget[] = [];

  for (const element of MACRONUTRIENTS) {
    const entry = supplied.get(element);
    if (entry === undefined) continue;
    const demand = demandFor(element, composition, carbonYield);
    budgets.push(
      Object.freeze({
        element,
        suppliedMmolPerL: entry.total,
        demandPerCmol: demand,
        ceilingCmmolPerL: demand === null ? null : entry.total / demand,
        contributors: [...entry.by.entries()]
          .map(([id, mmolPerL]) => ({ id, mmolPerL }))
          .sort((a, b) => b.mmolPerL - a.mmolPerL),
      }),
    );
  }

  // Hydrogen and oxygen are supplied by water in vast excess; never limiting.
  const unanalysed = budgets
    .filter((b) => b.demandPerCmol === null)
    .map((b) => b.element);
  if (unanalysed.length > 0) {
    notes.push(
      `Not analyzed for ${unanalysed.join(', ')}: the biomass composition ` +
        `"${composition.id}" does not characterize ${
          unanalysed.length === 1 ? 'this element' : 'these elements'
        }. They could still be limiting.`,
    );
  }

  const analysable = budgets.filter(
    (b): b is ElementBudget & { ceilingCmmolPerL: number } =>
      b.ceilingCmmolPerL !== null,
  );
  if (analysable.length === 0) {
    return Object.freeze({
      budgets,
      limiting: null,
      maxBiomassCmmolPerL: null,
      maxBiomassGPerL: null,
      unanalysed,
      notes,
    });
  }

  const winner = analysable.reduce((a, b) =>
    b.ceilingCmmolPerL < a.ceilingCmmolPerL ? b : a,
  );

  // Flag a near-tie: within 15% the ranking is inside the error of the
  // yield estimate, so calling one of them "the" limiting nutrient oversells.
  const runnerUp = analysable
    .filter((b) => b.element !== winner.element)
    .reduce<(ElementBudget & { ceilingCmmolPerL: number }) | null>(
      (a, b) => (a === null || b.ceilingCmmolPerL < a.ceilingCmmolPerL ? b : a),
      null,
    );
  if (
    runnerUp !== null &&
    runnerUp.ceilingCmmolPerL < winner.ceilingCmmolPerL * 1.15
  ) {
    notes.push(
      `${winner.element} and ${runnerUp.element} are within 15% of each ` +
        `other (${winner.ceilingCmmolPerL.toFixed(1)} vs ` +
        `${runnerUp.ceilingCmmolPerL.toFixed(1)} C-mmol/L). That gap is ` +
        `smaller than the uncertainty in the yield, so treat the medium as ` +
        `co-limited rather than limited by one of them.`,
    );
  }

  // Does the call survive the published spread in the composition? This is
  // a different question from the near-tie above: that one is about two
  // elements being close, this one is about not knowing the demand.
  for (const sensitivity of limitingSensitivity(
    components,
    composition,
    carbonYield,
  )) {
    if (!sensitivity.changesCall) continue;
    notes.push(
      `The limiting nutrient is not robust to the published spread in ` +
        `${sensitivity.element} per C-mol (${sensitivity.range.low} to ` +
        `${sensitivity.range.high}): the call is ` +
        `${sensitivity.limitingAtLow ?? 'none'} at the low end and ` +
        `${sensitivity.limitingAtHigh ?? 'none'} at the high end. The ` +
        `medium's composition does not settle which element limits; only a ` +
        `measurement does.`,
    );
  }

  return Object.freeze({
    budgets,
    limiting: winner.element,
    maxBiomassCmmolPerL: winner.ceilingCmmolPerL,
    maxBiomassGPerL:
      (winner.ceilingCmmolPerL * biomassMolarMass(composition)) / 1000,
    unanalysed,
    notes,
  });
}

/**
 * A composition with one element pinned to a value and every range removed.
 *
 * Stripping `ranges` is what stops `analyseLimiting` from recursing: the
 * variant it returns asks no sensitivity question of its own.
 */
function withElement(
  composition: BiomassComposition,
  element: RangedElement,
  value: number,
): BiomassComposition {
  const { ranges: _ranges, ...rest } = composition;
  return { ...rest, [element]: value };
}

export interface LimitingSensitivity {
  readonly element: RangedElement;
  readonly range: ElementRange;
  /** Which element limits when this one sits at the low end of its range. */
  readonly limitingAtLow: string | null;
  readonly limitingAtHigh: string | null;
  /** Biomass ceiling at each end of the range, C-mmol/L. */
  readonly ceilingAtLowCmmolPerL: number | null;
  readonly ceilingAtHighCmmolPerL: number | null;
  /**
   * True when the spread changes which element runs out first. A `false`
   * here is the useful result: it means the conclusion is safe despite the
   * uncertainty, which is a stronger statement than the conclusion alone.
   */
  readonly changesCall: boolean;
}

/**
 * Re-runs the analysis at each end of every published range, and reports
 * whether the limiting-nutrient call survives.
 *
 * A higher demand for an element lowers the biomass that element supports,
 * so the high end of a range is the one that can newly make it limiting.
 */
export function limitingSensitivity(
  components: readonly MediumComponent[],
  composition: BiomassComposition,
  carbonYield: number,
): readonly LimitingSensitivity[] {
  const ranges = composition.ranges;
  if (ranges === undefined) return Object.freeze([]);

  const out: LimitingSensitivity[] = [];
  for (const element of RANGED_ELEMENTS) {
    const range = ranges[element];
    if (range === undefined) continue;

    const low = analyseLimiting(
      components,
      withElement(composition, element, range.low),
      carbonYield,
    );
    const high = analyseLimiting(
      components,
      withElement(composition, element, range.high),
      carbonYield,
    );

    out.push(
      Object.freeze({
        element,
        range,
        limitingAtLow: low.limiting,
        limitingAtHigh: high.limiting,
        ceilingAtLowCmmolPerL: low.maxBiomassCmmolPerL,
        ceilingAtHighCmmolPerL: high.maxBiomassCmmolPerL,
        changesCall: low.limiting !== high.limiting,
      }),
    );
  }
  return Object.freeze(out);
}

function demandFor(
  element: Macronutrient,
  composition: BiomassComposition,
  carbonYield: number,
): number | null {
  if (element === 'C') return 1 / carbonYield;
  const stoich = composition[element as keyof BiomassComposition];
  if (typeof stoich !== 'number') return null;
  return stoich;
}

/**
 * The supplied molar C:X ratio at which the limitation switches from carbon
 * to element X. Above it, X limits; below it, carbon limits.
 *
 * For a generic bacterium (N per C of 0.2) at a yield of 0.5, the critical
 * molar C:N is 10. Most defined media are supplied well above that, which
 * is why "glucose-limited" is so often wrong.
 */
export function criticalRatio(
  element: Exclude<Macronutrient, 'C'>,
  composition: BiomassComposition,
  carbonYield: number,
): number | null {
  const stoich = composition[element as keyof BiomassComposition];
  if (typeof stoich !== 'number' || stoich === 0) return null;
  return 1 / carbonYield / stoich;
}
