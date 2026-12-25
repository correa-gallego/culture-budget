/**
 * One of every document the suite can produce, built once and shared.
 *
 * Two suites need the same fixtures and for different reasons:
 * documents.test.ts checks the structure of each document, and
 * latex.test.ts runs a real TeX engine over every one of them. Keeping
 * the fixtures here means a new calculator is added in one place and is
 * then covered by both, which is what stopped the LaTeX compile test from
 * quietly covering only the first calculator.
 */

import {
  batchDocument,
  bufferDocument,
  carbonDocument,
  chemostatDocument,
  countingDocument,
  designDocument,
  limitingDocument,
  transferDocument,
} from '../src/core/documents.ts';
import {
  type DocumentContext,
  type ResultDocument,
} from '../src/core/document.ts';
import { equalise } from '../src/core/carbon.ts';
import { biomass, compound, loadLibrary } from '../src/core/library.ts';
import { planBatch, prepareStock } from '../src/core/stock.ts';
import { analyseLimiting, limitingSensitivity } from '../src/core/limiting.ts';
import {
  calibrateOpticalDensity,
  mostProbableNumber,
  plateCount,
} from '../src/core/counting.ts';
import {
  effectiveSizes,
  reviewProtocol,
  summarise,
} from '../src/core/transfer.ts';
import { maximumProductivity, steadyState } from '../src/core/chemostat.ts';
import {
  bufferComposition,
  bufferRecipe,
  ionicStrengthFactor,
  osmolality,
} from '../src/core/solution.ts';
import {
  blockAcrossPlates,
  crossFactors,
  detectableEffect,
  dilutionPlan,
  replicatesNeeded,
  series,
} from '../src/core/design.ts';

export function context(): DocumentContext {
  const library = loadLibrary();
  return {
    dataHash: library.dataHash,
    engineVersion: '0.1.0',
    generatedAt: '2026-12-24T00:00:00.000Z',
    sources: [...library.sources.values()],
  };
}

/** One of every document the suite can produce. */
export function everyDocument(): readonly ResultDocument[] {
  const ctx = context();

  const recipe = equalise(
    compound('glucose'),
    { gPerL: 10 },
    [compound('glycerol'), compound('sodium-acetate-trihydrate')],
    'carbon',
  );

  const plan = planBatch({
    volumeMl: 10,
    components: [
      { compound: compound('glucose'), stockMmolPerL: 2000, finalMmolPerL: 111 },
      {
        compound: compound('magnesium-sulfate-heptahydrate'),
        stockMmolPerL: 1000,
        finalMmolPerL: 0.01,
      },
    ],
  });
  const stock = prepareStock({
    compound: compound('sodium-acetate-trihydrate'),
    mmolPerL: 1000,
    volumeMl: 100,
  });

  const medium = [
    { compound: compound('glucose'), mmolPerL: 111 },
    { compound: compound('ammonium-chloride'), mmolPerL: 18.7 },
    { compound: compound('potassium-phosphate-monobasic'), mmolPerL: 22 },
    { compound: compound('magnesium-sulfate-heptahydrate'), mmolPerL: 2 },
  ];
  const composition = biomass('generic-bacterium');

  const levels = [10, 1, 0.1].map((volumeMl, index) => ({
    volumeMl,
    tubes: 3,
    positive: [3, 2, 1][index],
  }));
  const points = [0.05, 0.1, 0.2, 0.4, 0.8].map((opticalDensity) => ({
    opticalDensity,
    value: 8e8 * opticalDensity * (1 - 0.25 * opticalDensity),
  }));

  const protocol = {
    dilutionFactor: 100,
    bottleneckDensityPerMl: 1e7,
    volumeMl: 10,
    cycleHours: 24,
    transfers: 100,
    growthRatePerHour: 1,
  };

  const spec = {
    top: 100,
    bottom: 0.1,
    steps: 6,
    mode: 'log' as const,
    includeZero: true,
  };
  const concentrations = series(spec);
  // A design that outgrows one plate, so the fixtures exercise the
  // blocked, multi-plate path rather than only the easy one.
  const blocked = blockAcrossPlates({
    rows: 8,
    columns: 12,
    treatments: crossFactors([
      { name: 'Carbon', levels: ['Glucose', 'Glycerol', 'Acetate', 'Citrate', 'Succinate'] },
      { name: 'Temperature', levels: ['25 C', '30 C', '37 C'] },
    ]).map((treatment) => treatment.label),
    replicates: 6,
    edgePolicy: 'fill-with-water',
    seed: 3,
  });
  const layout = blocked.plates[0];
  const replicatePlan = replicatesNeeded({ effect: 0.2, coefficientOfVariation: 0.1 });

  const bufferAcid = compound('citric-acid');
  const bufferSalt = compound('trisodium-citrate-dihydrate');
  const bufferPh = 6.4;
  const bufferTotal = 50;
  const bufferIonic = 0.15;
  const bufferSplit = bufferRecipe(bufferAcid, bufferPh, bufferTotal, {
    ionicStrengthMolPerL: bufferIonic,
  });

  const monod = { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 };
  const state = steadyState(monod, {
    dilutionRatePerHour: 0.2,
    feed: 2000,
    volumeMl: 500,
  });

  return [
    carbonDocument(recipe, ctx, { litres: 2 }),
    batchDocument(plan, ctx, [stock]),
    limitingDocument(
      analyseLimiting(medium, composition, 0.5),
      limitingSensitivity(medium, composition, 0.5),
      composition,
      0.5,
      ctx,
    ),
    countingDocument(
      {
        plate: plateCount({ colonies: 50, volumeMl: 0.1, dilutionFactor: 1e4 }),
        mpn: mostProbableNumber(levels),
        mpnLevels: levels,
        calibration: calibrateOpticalDensity(points, 'quadratic'),
        calibrationPoints: points,
      },
      ctx,
    ),
    transferDocument(
      summarise(protocol),
      effectiveSizes(protocol),
      reviewProtocol(protocol),
      ctx,
    ),
    chemostatDocument(state, maximumProductivity(monod, 2000), 2000, ctx, monod),
    bufferDocument(
      {
        acid: bufferAcid,
        salt: bufferSalt,
        targetPh: bufferPh,
        totalMmolPerL: bufferTotal,
        ionicStrengthMolPerL: bufferIonic,
        composition: bufferComposition(bufferAcid, bufferPh, bufferTotal, {
          ionicStrengthMolPerL: bufferIonic,
        }),
        recipe: bufferSplit,
        addedIonicStrengthMolPerL:
          (bufferSplit.saltMmolPerL / 1000) *
          ionicStrengthFactor(bufferSalt.formula),
        addedMOsmPerL: osmolality([
          { compound: bufferSalt, mmolPerL: bufferSplit.saltMmolPerL },
          { compound: bufferAcid, mmolPerL: bufferSplit.acidMmolPerL },
        ]).mOsmPerL,
      },
      ctx,
    ),
    designDocument(
      {
        spec,
        concentrations,
        unit: 'mg/L',
        steps: dilutionPlan({
          stockConcentration: 1000,
          targets: concentrations,
          finalVolume: 5,
          minimumPipetteVolume: 0.002,
          strategy: 'direct',
        }),
        volumeUnit: 'mL',
        layout,
        plates: blocked.plates,
        plateRows: 8,
        plateColumns: 12,
        plan: replicatePlan,
        planInputs: {
          effect: 0.2,
          coefficientOfVariation: 0.1,
          power: 0.8,
          comparisons: 1,
        },
        detectable: detectableEffect({
          replicates: 3,
          coefficientOfVariation: 0.1,
        }),
        detectableAt: 3,
      },
      ctx,
    ),
  ];
}
