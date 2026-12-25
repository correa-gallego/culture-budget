/**
 * Stock solutions, aliquots and batch scaling.
 *
 * The gap this fills: `design.ts` plans a concentration series once you have
 * a stock, and `carbon.ts` says what concentration the medium should be.
 * Neither says how to get from a jar on a shelf to a labelled bottle, which
 * is where the arithmetic is done on the back of an envelope at 7 p.m. and
 * where hydration state, purity, pipette precision and what survives an
 * autoclave all collide.
 *
 * Two operations, deliberately separate:
 *
 *   prepareStock  a jar -> a bottle of concentrate. Answers "what do I
 *                 weigh, into what volume, and will it dissolve?"
 *   planBatch     bottles of concentrate -> a batch of medium. Answers
 *                 "what do I pipette, in what order, and what has to be
 *                 filtered rather than autoclaved?"
 *
 * The pipette-precision check is the part that earns its keep. A plan that
 * calls for 1.8 µL of a 1000× stock is arithmetically correct and
 * practically worthless; this module detects that and computes the
 * intermediate dilution that fixes it, rather than only warning about it.
 */

import {
  anhydrousMolarMass,
  gramsPerLitre,
  millilitresForMass,
  type Compound,
} from './compound.ts';

/**
 * Smallest volume taken as accurately deliverable, mL. A default, and a
 * choice: see `data/sources.json`, entry `pipetting-floor-convention`.
 *
 * The limit on a small transfer is not really a volume, it is a
 * pipette. The error of an air-displacement pipette scales with its
 * nominal volume rather than with what you ask of it, so a P2 delivers
 * 1 µL to a few percent while a P1000 asked for the same volume is
 * meaningless. The bench rule is not to go below about a tenth of a
 * pipette's nominal volume, which makes the real floor a property of
 * the rack in front of you and not of this module.
 *
 * 2 µL stands in for that. It is the smallest volume most laboratories
 * have a correctly sized pipette for, and below it the liquid left in
 * the tip and wetting its walls stop being a correction and start being
 * the measurement.
 *
 * No standard is cited for it and none is pending. The better design is
 * to carry maximum permissible errors per instrument class and ask how
 * accurate a given transfer is on the pipette you own, which is a
 * feature this project has not built. Until then the figure is a
 * default, it is overridable on every call, and both pages that use it
 * put it in a field, because the right value is your smallest
 * pipette's.
 */
export const DEFAULT_MINIMUM_PIPETTE_ML = 0.002;

export type Sterilisation = 'autoclave' | 'filter';

// --- Preparing a stock ---------------------------------------------------

export interface PrepareStockOptions {
  readonly compound: Compound;
  /** Target concentration of the stock itself, mmol/L. */
  readonly mmolPerL: number;
  /** Volume of stock to make, mL. */
  readonly volumeMl: number;
  /**
   * What the stock is a concentrate of, for labelling: the final medium
   * concentration it will be diluted to. Optional; only used to report the
   * fold-concentration.
   */
  readonly finalMmolPerL?: number;
}

export interface StockPreparation {
  readonly compound: Compound;
  readonly mmolPerL: number;
  readonly volumeMl: number;
  /** Mass of material to weigh, g, hydration and purity included. */
  readonly grams: number;
  /** Volume of neat reagent to measure, mL; `null` for a solid. */
  readonly millilitres: number | null;
  /** How many times concentrated, when a final concentration was given. */
  readonly foldConcentration: number | null;
  /** g/L of the stock, for comparison against solubility. */
  readonly gPerLitre: number;
  readonly dissolves: 'yes' | 'no' | 'unknown';
  readonly sterilisation: Sterilisation;
  readonly warnings: readonly string[];
}

/**
 * Heat-labile by class. Sugars caramelise and react with amines under
 * autoclaving; the rest of this library's components are mineral salts and
 * small acids that autoclave without trouble.
 *
 * This is a conservative default, not a measurement: it is derived from the
 * compound's tags, and it can be overridden per stock. Filtering something
 * that would have survived costs a filter; autoclaving something that would
 * not costs the experiment.
 */
export function defaultSterilisation(compound: Compound): Sterilisation {
  const tags = compound.spec.tags ?? [];
  const heatLabile = ['sugar', 'polyol', 'amino-acid', 'vitamin'];
  if (tags.some((tag) => heatLabile.includes(tag))) return 'filter';
  if (compound.spec.liquidDensity !== undefined) return 'filter';
  return 'autoclave';
}

/** What to weigh, into what volume, and whether it will dissolve. */
export function prepareStock(
  options: PrepareStockOptions,
): StockPreparation {
  const { compound, mmolPerL, volumeMl, finalMmolPerL } = options;
  if (!(mmolPerL > 0)) {
    throw new RangeError(`Stock concentration must be positive; got ${mmolPerL}.`);
  }
  if (!(volumeMl > 0)) {
    throw new RangeError(`Stock volume must be positive; got ${volumeMl}.`);
  }
  if (finalMmolPerL !== undefined && !(finalMmolPerL > 0)) {
    throw new RangeError('Final concentration must be positive when given.');
  }
  if (finalMmolPerL !== undefined && finalMmolPerL > mmolPerL) {
    throw new RangeError(
      `A stock at ${mmolPerL} mmol/L cannot serve a final concentration of ` +
        `${finalMmolPerL} mmol/L. The stock has to be the more concentrated ` +
        `of the two.`,
    );
  }

  // mmol/L x L x g/mol / purity  ->  g of material as supplied.
  const litres = volumeMl / 1000;
  const grams = gramsPerLitre(compound, mmolPerL) * litres;
  const gPerLitre = grams / litres;

  const warnings: string[] = [];
  const solubility = compound.spec.solubility;
  let dissolves: 'yes' | 'no' | 'unknown' = 'unknown';
  if (solubility !== undefined) {
    dissolves = gPerLitre <= solubility.gPerL ? 'yes' : 'no';
    if (dissolves === 'no') {
      warnings.push(
        `${compound.spec.name} at ${gPerLitre.toFixed(0)} g/L exceeds its ` +
          `solubility of ${solubility.gPerL} g/L at ${solubility.celsius} ` +
          `\u00b0C. This stock will not dissolve. Make it more dilute and ` +
          `use a larger aliquot, or warm it and accept that it may ` +
          `crystallize on storage.`,
      );
    } else if (gPerLitre > 0.8 * solubility.gPerL) {
      warnings.push(
        `${compound.spec.name} at ${gPerLitre.toFixed(0)} g/L is within 20% ` +
          `of its solubility (${solubility.gPerL} g/L at ` +
          `${solubility.celsius} \u00b0C). It will dissolve on the bench and ` +
          `may crystallize in the cold room. Store it warm or make it more ` +
          `dilute.`,
      );
    }
  } else {
    warnings.push(
      `No solubility is recorded for ${compound.spec.name}, so whether ` +
        `${gPerLitre.toFixed(0)} g/L dissolves is not checked. Confirm it ` +
        `before scaling the batch.`,
    );
  }

  if (compound.formula.hydration > 0) {
    warnings.push(
      `${compound.spec.name} is a hydrate: the ${grams.toFixed(3)} g above ` +
        `assumes ${compound.formula.hydration} H2O per formula unit. Check ` +
        `the jar. The anhydrous salt would need ` +
        `${(
          (grams * anhydrousMolarMass(compound)) / compound.molarMass
        ).toFixed(3)} g for the same amount of substance, ` +
        `${(
          100 *
          (1 - anhydrousMolarMass(compound) / compound.molarMass)
        ).toFixed(0)}% less.`,
    );
  }

  const sterilisation = defaultSterilisation(compound);
  if (sterilisation === 'filter') {
    warnings.push(
      `${compound.spec.name} is set to be filter-sterilized rather than ` +
        `autoclaved. Autoclaving sugars caramelizes them and, with an ` +
        `ammonium or amino nitrogen source present, drives the Maillard ` +
        `reaction, which consumes some of the carbon you just measured out.`,
    );
  }

  return Object.freeze({
    compound,
    mmolPerL,
    volumeMl,
    grams,
    millilitres: millilitresForMass(compound, grams),
    foldConcentration:
      finalMmolPerL === undefined ? null : mmolPerL / finalMmolPerL,
    gPerLitre,
    dissolves,
    sterilisation,
    warnings: Object.freeze(warnings),
  });
}

// --- Planning a batch ----------------------------------------------------

export interface BatchComponent {
  readonly compound: Compound;
  /** Concentration of the stock on hand, mmol/L. */
  readonly stockMmolPerL: number;
  /** Concentration wanted in the finished medium, mmol/L. */
  readonly finalMmolPerL: number;
  /** Overrides the class default from `defaultSterilisation`. */
  readonly sterilisation?: Sterilisation;
}

export interface IntermediateDilution {
  /** Dilute the stock by this factor to make the intermediate. */
  readonly fold: number;
  /** Concentration of the intermediate, mmol/L. */
  readonly mmolPerL: number;
  /** A convenient volume of intermediate to make, mL. */
  readonly makeVolumeMl: number;
  /** Stock and diluent to make that volume, mL. */
  readonly fromStockMl: number;
  readonly diluentMl: number;
  /** Aliquot of the intermediate the batch then needs, mL. */
  readonly aliquotMl: number;
  /**
   * False when the dilution is steep enough (above 100-fold) that doing it
   * in one step is itself inaccurate, and it should be split into two.
   */
  readonly singleStep: boolean;
}

export interface BatchAliquot {
  readonly compound: Compound;
  readonly sterilisation: Sterilisation;
  readonly stockMmolPerL: number;
  readonly finalMmolPerL: number;
  /** Fold dilution from stock to final. */
  readonly fold: number;
  /** Volume of stock to add to the batch, mL. */
  readonly volumeMl: number;
  /** Below the pipetting floor, so the plan as written is not executable. */
  readonly belowPipetteFloor: boolean;
  /**
   * How to fix it: an intermediate dilution bringing the aliquot above the
   * floor. `null` when the aliquot is already fine, or when no round
   * intermediate solves it.
   */
  readonly intermediate: IntermediateDilution | null;
  readonly warnings: readonly string[];
}

export interface BatchPlan {
  readonly volumeMl: number;
  readonly aliquots: readonly BatchAliquot[];
  /** Water or base medium to make up the balance, mL. */
  readonly diluentMl: number;
  /** Aliquots grouped by how they are sterilised, in the order to combine. */
  readonly autoclave: readonly BatchAliquot[];
  readonly filter: readonly BatchAliquot[];
  readonly warnings: readonly string[];
}

/** Round intermediate dilutions, in the order they would be chosen. */
const ROUND_FOLDS = [2, 5, 10, 20, 50, 100, 200, 500, 1000] as const;

/** A tidy volume to make an intermediate in, mL. */
function convenientVolume(minimumMl: number): number {
  for (const candidate of [1, 2, 5, 10, 20, 50, 100]) {
    if (candidate >= minimumMl) return candidate;
  }
  return Math.ceil(minimumMl);
}

/**
 * How far above the pipetting floor an intermediate should land.
 *
 * Choosing the smallest dilution that merely clears the floor puts the
 * aliquot exactly at the least accurate volume the pipette delivers, which
 * defeats the purpose. Ten times the floor is a comfortable volume on the
 * same pipette.
 */
const COMFORT_FACTOR = 10;

function planIntermediate(
  stockMmolPerL: number,
  finalMmolPerL: number,
  batchVolumeMl: number,
  minimumMl: number,
): IntermediateDilution | null {
  // The aliquot of an intermediate at concentration C is
  //   V = batchVolume * final / C
  // so C must be at most final * batchVolume / target for V to reach the
  // target volume. The intermediate's fold is stock / C.
  const foldFor = (targetMl: number): number | undefined => {
    const required = stockMmolPerL / ((finalMmolPerL * batchVolumeMl) / targetMl);
    return ROUND_FOLDS.find((candidate) => candidate >= required);
  };

  // Aim for a comfortable aliquot; settle for one that merely clears the
  // floor if no round dilution gets there.
  const fold =
    foldFor(minimumMl * COMFORT_FACTOR) ?? foldFor(minimumMl);
  if (fold === undefined) return null;

  const mmolPerL = stockMmolPerL / fold;
  const aliquotMl = (batchVolumeMl * finalMmolPerL) / mmolPerL;
  // The intermediate must be big enough to draw the aliquot from, and big
  // enough that making it does not itself need a sub-floor transfer.
  const makeVolumeMl = convenientVolume(
    Math.max(aliquotMl * 2, minimumMl * fold * 2),
  );
  return Object.freeze({
    fold,
    mmolPerL,
    makeVolumeMl,
    fromStockMl: makeVolumeMl / fold,
    diluentMl: makeVolumeMl - makeVolumeMl / fold,
    aliquotMl,
    singleStep: fold <= 100,
  });
}

/**
 * Turn a set of stocks and final concentrations into a batch protocol.
 *
 * Volumes are additive here: the aliquots plus the diluent equal the batch
 * volume. That is the approximation every recipe makes, and it is good to
 * well under a percent for the dilute stocks media are made from. It is not
 * good for concentrated glycerol or ethanol, where the volume of mixing is
 * genuinely non-additive, and the plan says so when such a stock is a large
 * fraction of the batch.
 */
export function planBatch(options: {
  readonly volumeMl: number;
  readonly components: readonly BatchComponent[];
  readonly minimumPipetteMl?: number;
}): BatchPlan {
  const { volumeMl, components } = options;
  const minimumMl = options.minimumPipetteMl ?? DEFAULT_MINIMUM_PIPETTE_ML;

  if (!(volumeMl > 0)) {
    throw new RangeError(`Batch volume must be positive; got ${volumeMl}.`);
  }
  if (!(minimumMl > 0)) {
    throw new RangeError('Minimum pipette volume must be positive.');
  }

  const aliquots: BatchAliquot[] = [];
  for (const component of components) {
    const { compound, stockMmolPerL, finalMmolPerL } = component;
    if (!(stockMmolPerL > 0) || !(finalMmolPerL > 0)) {
      throw new RangeError(
        `Concentrations for "${compound.spec.id}" must be positive.`,
      );
    }
    if (finalMmolPerL > stockMmolPerL) {
      throw new RangeError(
        `"${compound.spec.id}": the final concentration ` +
          `(${finalMmolPerL} mmol/L) exceeds the stock ` +
          `(${stockMmolPerL} mmol/L). Make a more concentrated stock.`,
      );
    }

    const aliquotMl = (volumeMl * finalMmolPerL) / stockMmolPerL;
    const belowPipetteFloor = aliquotMl < minimumMl;
    const warnings: string[] = [];

    const intermediate = belowPipetteFloor
      ? planIntermediate(stockMmolPerL, finalMmolPerL, volumeMl, minimumMl)
      : null;

    if (belowPipetteFloor) {
      warnings.push(
        `${compound.spec.name} needs ${(aliquotMl * 1000).toFixed(2)} \u00b5L, ` +
          `below the ${(minimumMl * 1000).toFixed(1)} \u00b5L floor set ` +
          `above. As written this step is not executable. That floor is a ` +
          `default rather than a standard: the volume you can deliver ` +
          `accurately is a property of your smallest pipette, so set it to ` +
          `a tenth of that pipette's nominal volume.`,
      );
      if (intermediate !== null && !intermediate.singleStep) {
        warnings.push(
          `The intermediate is a ${intermediate.fold}-fold dilution. ` +
            `Doing that in one step is itself inaccurate; split it into two ` +
            `steps, or make a less concentrated stock in the first place.`,
        );
      }
      if (intermediate === null) {
        warnings.push(
          `No round intermediate dilution brings this aliquot above the ` +
            `floor. Either make the batch larger, or make a stock that is ` +
            `less concentrated to begin with.`,
        );
      }
    }
    if (aliquotMl > 0.1 * volumeMl && compound.spec.liquidDensity !== undefined) {
      warnings.push(
        `${compound.spec.name} makes up ` +
          `${((100 * aliquotMl) / volumeMl).toFixed(0)}% of the batch and is ` +
          `a neat-liquid-derived stock. Volumes of mixing are not additive ` +
          `at that fraction: make the batch up to its final volume rather ` +
          `than adding the diluent figure.`,
      );
    }

    aliquots.push(
      Object.freeze({
        compound,
        sterilisation: component.sterilisation ?? defaultSterilisation(compound),
        stockMmolPerL,
        finalMmolPerL,
        fold: stockMmolPerL / finalMmolPerL,
        volumeMl: aliquotMl,
        belowPipetteFloor,
        intermediate,
        warnings: Object.freeze(warnings),
      }),
    );
  }

  const added = aliquots.reduce((sum, a) => sum + a.volumeMl, 0);
  const warnings: string[] = [];
  if (added > volumeMl) {
    warnings.push(
      `The aliquots total ${added.toFixed(1)} mL, more than the ` +
        `${volumeMl} mL batch. The stocks are too dilute for these final ` +
        `concentrations.`,
    );
  } else if (added > 0.5 * volumeMl) {
    warnings.push(
      `The aliquots make up ${((100 * added) / volumeMl).toFixed(0)}% of the ` +
        `batch, which leaves little room for pH adjustment and means the ` +
        `stocks are barely concentrates. Consider more concentrated stocks.`,
    );
  }

  const unexecutable = aliquots.filter((a) => a.belowPipetteFloor);
  if (unexecutable.length > 0) {
    const fixable = unexecutable.filter((a) => a.intermediate !== null);
    warnings.push(
      `${unexecutable.length} of ${aliquots.length} aliquots fall below the ` +
        `pipetting floor. ${fixable.length} can be fixed with an ` +
        `intermediate dilution, given per component; ` +
        `${unexecutable.length - fixable.length} cannot be fixed by any ` +
        `round dilution and need a larger batch or a weaker stock.`,
    );
  }

  const filter = aliquots.filter((a) => a.sterilisation === 'filter');
  if (filter.length > 0) {
    warnings.push(
      `${filter.length} component${filter.length === 1 ? '' : 's'} ` +
        `(${filter.map((a) => a.compound.spec.name).join(', ')}) must be ` +
        `added by filtration after the autoclaved base has cooled below ` +
        `about 50 \u00b0C. Adding them before autoclaving changes the ` +
        `medium you measured out.`,
    );
  }

  return Object.freeze({
    volumeMl,
    aliquots: Object.freeze(aliquots),
    diluentMl: volumeMl - added,
    autoclave: Object.freeze(
      aliquots.filter((a) => a.sterilisation === 'autoclave'),
    ),
    filter: Object.freeze(filter),
    warnings: Object.freeze(warnings),
  });
}

/**
 * Rescale a plan to a different batch volume.
 *
 * Every aliquot scales linearly, but the pipetting floor does not move, so
 * scaling down can make a plan unexecutable that was fine at the larger
 * volume. Rebuilding the plan rather than multiplying the volumes is what
 * makes that surface.
 */
export function rescaleBatch(plan: BatchPlan, volumeMl: number): BatchPlan {
  return planBatch({
    volumeMl,
    components: plan.aliquots.map((a) => ({
      compound: a.compound,
      stockMmolPerL: a.stockMmolPerL,
      finalMmolPerL: a.finalMmolPerL,
      sterilisation: a.sterilisation,
    })),
  });
}
