/**
 * One document builder per calculator.
 *
 * Collected here rather than scattered through the calculation modules,
 * which stay free of any notion of being exported, and collected at all
 * rather than written per page, which is how the project ended up with a
 * printable card on one calculator out of six.
 *
 * Each builder is a pure function from a result to a `ResultDocument`.
 * Everything a reader can carry away -- CSV, the JSON record, the LaTeX
 * card -- then follows from that one value without any further work per
 * calculator.
 */

import type { Recipe, Portion } from './carbon.ts';
import type { Compound } from './compound.ts';
import type { BufferComposition, BufferRecipe } from './solution.ts';
import type { BatchPlan, StockPreparation } from './stock.ts';
import type {
  BiomassComposition,
  LimitingAnalysis,
  LimitingSensitivity,
} from './limiting.ts';
import { criticalRatio } from './limiting.ts';
import type {
  Calibration,
  CalibrationPoint,
  MostProbableNumber,
  MpnLevel,
  PlateCount,
} from './counting.ts';
import { applyCalibration } from './counting.ts';
import type {
  EffectiveSizeEstimate,
  DesignVerdict,
  TransferSummary,
} from './transfer.ts';
import type { MonodParameters, SteadyState } from './chemostat.ts';
import { steadyState } from './chemostat.ts';
import type {
  DilutionStep,
  PlateLayout,
  ReplicatePlan,
  SeriesSpec,
} from './design.ts';
import { seriesFoldStep } from './design.ts';
import { reportingSection, type ReportedFactor } from './reporting.ts';
import {
  chem,
  empty,
  formatNumber,
  quantity,
  text,
  type Cell,
  type Column,
  type DocumentContext,
  type Note,
  type ResultDocument,
  type Section,
} from './document.ts';

const ELEMENT_NAME: Readonly<Record<string, string>> = {
  C: 'Carbon',
  N: 'Nitrogen',
  P: 'Phosphorus',
  S: 'Sulfur',
  K: 'Potassium',
  Mg: 'Magnesium',
};

/** A plain string list of warnings as document notes. */
function plainNotes(
  items: readonly string[],
  severity: Note['severity'] = 'caution',
): readonly Note[] {
  return items.map((item) => ({ severity, text: item }));
}

/**
 * Print the checklist, and keep the factors.
 *
 * A document has to do both. The table is for whoever reads this one
 * result; the list is what the cumulative record harvests when several
 * results are gathered into one experiment, which is the only way the
 * nine categories ever get filled.
 */
function addReporting(
  sections: Section[],
  reported: readonly ReportedFactor[],
): readonly ReportedFactor[] {
  sections.push(reportingSection(reported));
  return reported;
}

function stamp(context: DocumentContext): string {
  return `Engine v${context.engineVersion}, data ${context.dataHash}.`;
}

// --- Equal-carbon media --------------------------------------------------

/**
 * What goes on the balance is per liter, or for the batch when a volume is
 * given, and the unit has to say which: 20 g for 2 L printed as 20 g/L is
 * twice the medium. The concentrations are per liter either way.
 */
const recipeUnits = (litres: number) =>
  litres === 1 ? { mass: 'g/L', volume: 'mL/L' } : { mass: 'g', volume: 'mL' };

const recipeColumns = (litres: number): readonly Column[] => [
  { label: 'Compound', align: 'left', wrap: true },
  { label: 'Formula', align: 'left' },
  { label: 'Weigh', unit: recipeUnits(litres).mass },
  { label: 'Or measure', unit: recipeUnits(litres).volume },
  { label: 'Amount', unit: 'mmol/L' },
  { label: 'Carbon', unit: 'mmol/L', key: 'carbon_mmol_per_L' },
  { label: 'Electrons', unit: 'mmol/L', key: 'electrons_mmol_per_L' },
  { label: 'Gamma', key: 'gamma' },
  { label: 'Osmolality', unit: 'mOsm/L' },
  { label: 'Alkali', unit: 'mmol/L', key: 'alkali_mmol_per_L' },
];

function recipeRow(portion: Portion, litres: number): readonly Cell[] {
  const units = recipeUnits(litres);
  return [
    text(portion.compound.spec.name),
    chem(portion.compound.spec.formula),
    quantity(portion.gPerL * litres, units.mass),
    portion.mlPerL === null ? empty() : quantity(portion.mlPerL * litres, units.volume),
    quantity(portion.mmolPerL, 'mmol/L'),
    quantity(portion.mmolCarbonPerL, 'mmol/L'),
    quantity(portion.mmolElectronsPerL, 'mmol/L'),
    quantity(portion.compound.gamma, undefined, 3),
    quantity(portion.mOsmPerL, 'mOsm/L', 3),
    quantity(portion.alkaliMmolPerL, 'mmol/L', 3),
  ];
}

export interface CarbonDocumentOptions {
  readonly litres?: number;
  readonly methods?: string;
}

export function carbonDocument(
  recipe: Recipe,
  context: DocumentContext,
  options: CarbonDocumentOptions = {},
): ResultDocument {
  const litres = options.litres ?? 1;
  const portions = [recipe.reference, ...recipe.portions];
  const osmolalities = portions.map((p) => p.mOsmPerL);
  const spread = Math.max(...osmolalities) / Math.min(...osmolalities);

  const notes: Note[] = [
    ...recipe.warnings,
    ...portions.flatMap((p) => p.warnings),
  ].map((warning) => ({
    severity:
      warning.severity === 'error'
        ? ('error' as const)
        : warning.severity === 'warn'
          ? ('caution' as const)
          : ('note' as const),
    text: warning.message,
  }));

  const sections: Section[] = [
    {
      kind: 'table',
      heading:
        litres === 1
          ? 'Recipe, per liter'
          : `Recipe, for ${litres} L of each treatment`,
      columns: recipeColumns(litres),
      rows: portions.map((portion) => recipeRow(portion, litres)),
      note:
        'Masses are for the compound as weighed, water of hydration ' +
        'included. A dash in the volume column means the reagent is a ' +
        'solid and is weighed.',
    },
    {
      kind: 'figures',
      heading: 'What the treatments share, and what they do not',
      entries: [
        ['Basis held constant', recipe.basis],
        [
          recipe.basis === 'carbon'
            ? 'Carbon in every treatment'
            : 'Carbon in the reference',
          `${recipe.reference.mmolCarbonPerL.toFixed(1)} mmol/L`,
        ],
        [
          'Osmolality across treatments',
          `${Math.min(...osmolalities).toFixed(0)} to ` +
            `${Math.max(...osmolalities).toFixed(0)} mOsm/L ` +
            `(${spread.toFixed(1)}-fold)`,
        ],
        ['Data', context.dataHash],
      ],
    },
    { kind: 'notes', heading: 'Before you weigh', items: notes },
  ];

  if (options.methods !== undefined) {
    sections.push({ kind: 'prose', heading: 'Methods', text: options.methods });
  }

  // The recipe is the media-components entry of the reporting standard,
  // and the osmolality it computes is one of the three media properties
  // the standard asks for and nothing else calculates.
  const reported = addReporting(
    sections, [
      ...[recipe.reference, ...recipe.portions].map((portion) => ({
        category: 'media-components' as const,
        satisfies: 'every component with its concentration',
        factor: portion.compound.spec.name,
        level: `${formatNumber(portion.gPerL * litres, 4)} ${
          litres === 1 ? 'g/L' : 'g'
        }`,
      })),
      {
        category: 'media-properties' as const,
        satisfies: 'osmolality',
        factor: 'Osmolality of the carbon sources',
        level: `${formatNumber(
          [recipe.reference, ...recipe.portions].reduce(
            (sum, portion) => sum + portion.mOsmPerL,
            0,
          ),
          3,
        )} mOsm/L`,
      },
    ],
  );

  return {
    kind: 'equal-carbon-media',
    title: 'Equal-carbon media',
    subtitle:
      `Carbon sources matched on ${recipe.basis}, at ` +
      `${recipe.reference.mmolCarbonPerL.toFixed(1)} mmol/L of carbon, ` +
      `referenced to ${recipe.reference.compound.spec.name} at ` +
      `${recipe.reference.gPerL.toFixed(3)} g/L. ${stamp(context)}`,
    sections,
    sources: [
      ...new Set(portions.flatMap((p) => p.compound.spec.sources ?? [])),
    ].sort(),
    reported,
    context,
  };
}

// --- Stocks and batches --------------------------------------------------

export function batchDocument(
  plan: BatchPlan,
  context: DocumentContext,
  stocks: readonly StockPreparation[] = [],
): ResultDocument {
  const sections: Section[] = [];

  if (stocks.length > 0) {
    sections.push({
      kind: 'table',
      heading: 'Stocks to make',
      columns: [
        { label: 'Compound', align: 'left' },
        { label: 'Formula', align: 'left' },
        { label: 'Weigh', unit: 'g' },
        { label: 'Or measure', unit: 'mL' },
        { label: 'Into', unit: 'mL' },
        { label: 'Strength', unit: 'mmol/L' },
        { label: 'Dissolves', align: 'left' },
      ],
      rows: stocks.map((stock) => [
        text(stock.compound.spec.name),
        chem(stock.compound.spec.formula),
        quantity(stock.grams, 'g'),
        stock.millilitres === null ? empty() : quantity(stock.millilitres, 'mL'),
        quantity(stock.volumeMl, 'mL'),
        quantity(stock.mmolPerL, 'mmol/L'),
        text(stock.dissolves),
      ]),
    });
  }

  const order: ('autoclave' | 'filter')[] = ['autoclave', 'filter'];
  for (const which of order) {
    const aliquots = plan[which];
    if (aliquots.length === 0) continue;
    sections.push({
      kind: 'table',
      heading:
        which === 'autoclave'
          ? 'Combine and autoclave'
          : 'Add by filtration, after cooling below 50 C',
      columns: [
        { label: 'Compound', align: 'left' },
        { label: 'Take', unit: 'mL' },
        { label: 'From a stock at', unit: 'mmol/L' },
        { label: 'For a final', unit: 'mmol/L' },
        { label: 'Dilution', key: 'fold' },
      ],
      rows: aliquots.map((aliquot) => [
        text(aliquot.compound.spec.name),
        quantity(aliquot.volumeMl, 'mL'),
        quantity(aliquot.stockMmolPerL, 'mmol/L'),
        quantity(aliquot.finalMmolPerL, 'mmol/L'),
        text(`1:${formatNumber(aliquot.fold, 3)}`),
      ]),
    });
  }

  const intermediates = plan.aliquots.filter((a) => a.intermediate !== null);
  if (intermediates.length > 0) {
    sections.push({
      kind: 'table',
      heading: 'Intermediate dilutions these aliquots need',
      columns: [
        { label: 'Compound', align: 'left' },
        { label: 'Dilute stock', key: 'fold' },
        { label: 'Stock', unit: 'mL' },
        { label: 'Water', unit: 'mL' },
        { label: 'Makes', unit: 'mL' },
        { label: 'Then take', unit: 'mL' },
      ],
      rows: intermediates.map((aliquot) => {
        const step = aliquot.intermediate!;
        return [
          text(aliquot.compound.spec.name),
          text(`1:${step.fold}`),
          quantity(step.fromStockMl, 'mL'),
          quantity(step.diluentMl, 'mL'),
          quantity(step.makeVolumeMl, 'mL'),
          quantity(step.aliquotMl, 'mL'),
        ];
      }),
      note:
        'Each aliquot above fell below the volume a pipette delivers ' +
        'accurately. These intermediates lift it clear.',
    });
  }

  sections.push({
    kind: 'figures',
    heading: 'The batch',
    entries: [
      ['Final volume', `${formatNumber(plan.volumeMl, 4)} mL`],
      ['Water or base medium', `${formatNumber(plan.diluentMl, 4)} mL`],
      ['Components autoclaved', String(plan.autoclave.length)],
      ['Components filtered', String(plan.filter.length)],
      ['Data', context.dataHash],
    ],
  });

  sections.push({
    kind: 'notes',
    heading: 'Before you start',
    items: [
      ...plainNotes([...plan.warnings]),
      ...plan.aliquots.flatMap((a) =>
        plainNotes([...a.warnings], a.belowPipetteFloor ? 'error' : 'caution'),
      ),
      ...stocks.flatMap((s) => plainNotes([...s.warnings], 'note')),
    ],
  });

  const reported = addReporting(
    sections,
      plan.aliquots.map((aliquot) => ({
        category: 'media-components' as const,
        satisfies: 'every component with its concentration',
        factor: aliquot.compound.spec.name,
        level: `${formatNumber(aliquot.finalMmolPerL, 4)} mmol/L`,
      })),
  );

  return {
    kind: 'stocks-and-dilutions',
    title: 'Stocks and dilutions',
    subtitle:
      `A batch of ${formatNumber(plan.volumeMl, 4)} mL from ` +
      `${plan.aliquots.length} stock${plan.aliquots.length === 1 ? '' : 's'}. ` +
      stamp(context),
    sections,
    sources: [
      'pipetting-floor-convention',
      ...new Set(
        [...plan.aliquots.map((a) => a.compound), ...stocks.map((s) => s.compound)]
          .flatMap((c) => c.spec.sources ?? []),
      ),
    ].sort(),
    reported,
    context,
  };
}

// --- Limiting nutrient ---------------------------------------------------

export function limitingDocument(
  analysis: LimitingAnalysis,
  sensitivity: readonly LimitingSensitivity[],
  composition: BiomassComposition,
  carbonYield: number,
  context: DocumentContext,
): ResultDocument {
  const flips = sensitivity.filter((s) => s.changesCall);

  const sections: Section[] = [
    {
      kind: 'figures',
      heading: 'Verdict',
      entries: [
        [
          'Runs out first',
          analysis.limiting === null
            ? 'not determined'
            : (ELEMENT_NAME[analysis.limiting] ?? analysis.limiting),
        ],
        [
          'Biomass ceiling',
          analysis.maxBiomassCmmolPerL === null
            ? '--'
            : `${formatNumber(analysis.maxBiomassCmmolPerL, 4)} C-mmol/L`,
        ],
        [
          'As dry weight',
          analysis.maxBiomassGPerL === null
            ? '--'
            : `${formatNumber(analysis.maxBiomassGPerL, 3)} g/L`,
        ],
        ['Biomass composition', composition.name],
        ['Carbon yield assumed', formatNumber(carbonYield, 3)],
        [
          'Robust to the published spread',
          sensitivity.length === 0
            ? 'not tested: no ranges for this composition'
            : flips.length === 0
              ? 'yes'
              : 'NO -- see below',
        ],
        ['Data', context.dataHash],
      ],
    },
    {
      kind: 'table',
      heading: 'Elemental budget',
      columns: [
        { label: 'Element', align: 'left' },
        { label: 'Supplied', unit: 'mmol/L' },
        { label: 'Demand', unit: 'per C-mol', key: 'demand_per_cmol' },
        { label: 'Supports', unit: 'C-mmol/L' },
        { label: 'From', align: 'left', wrap: true },
      ],
      rows: analysis.budgets.map((budget) => [
        text(ELEMENT_NAME[budget.element] ?? budget.element),
        quantity(budget.suppliedMmolPerL, 'mmol/L'),
        budget.demandPerCmol === null
          ? text('not characterized')
          : quantity(budget.demandPerCmol, undefined, 4),
        budget.ceilingCmmolPerL === null
          ? empty()
          : quantity(budget.ceilingCmmolPerL, 'C-mmol/L'),
        text(
          budget.contributors
            .slice(0, 3)
            .map((c) => c.id)
            .join(', '),
        ),
      ]),
      note:
        "The Sprengel-Liebig law of the minimum on an elemental budget: " +
        "the smallest quotient of " +
        'supply over demand is the ceiling.',
    },
    {
      kind: 'table',
      heading: 'Critical ratios',
      columns: [
        { label: 'Ratio', align: 'left' },
        { label: 'Switches at', key: 'switches_at_mol_per_mol' },
      ],
      rows: (['N', 'P', 'S'] as const)
        .map((element) => {
          const ratio = criticalRatio(element, composition, carbonYield);
          return [
            text(`C:${element}`),
            ratio === null
              ? text('not characterized')
              : quantity(ratio, undefined, 4),
          ] as readonly Cell[];
        }),
      note:
        'The supplied molar C:X ratio at which the limitation switches ' +
        'from carbon to element X. Above it, X limits.',
    },
  ];

  if (flips.length > 0) {
    sections.push({
      kind: 'notes',
      heading: 'This verdict is not robust',
      items: flips.map((entry) => ({
        severity: 'error' as const,
        text:
          `Varying ${ELEMENT_NAME[entry.element] ?? entry.element} across ` +
          `its published range (${entry.range.low} to ${entry.range.high} ` +
          `per C-mol) changes the answer: ` +
          `${ELEMENT_NAME[entry.limitingAtLow ?? ''] ?? entry.limitingAtLow} ` +
          `limits at the low end, ` +
          `${ELEMENT_NAME[entry.limitingAtHigh ?? ''] ?? entry.limitingAtHigh} ` +
          `at the high end.`,
      })),
    });
  }

  sections.push({
    kind: 'notes',
    heading: 'Notes',
    items: plainNotes([...analysis.notes], 'note'),
  });

  const reported = addReporting(
    sections,
      analysis.budgets.flatMap((budget) =>
        budget.contributors.map((contributor) => ({
          category: 'media-components' as const,
          satisfies: 'every component with its concentration',
          factor: contributor.id,
          level:
            `${formatNumber(contributor.mmolPerL, 4)} mmol/L, supplying ` +
            `${ELEMENT_NAME[budget.element] ?? budget.element}`,
        })),
      ),
  );

  return {
    kind: 'limiting-nutrient',
    title: 'Limiting nutrient',
    subtitle:
      `Elemental budget for ${composition.name} at a carbon yield of ` +
      `${formatNumber(carbonYield, 3)}. ${stamp(context)}`,
    sections,
    sources: [
      'liebig-law-of-the-minimum',
      ...(composition.sources ?? []),
    ].sort(),
    reported,
    context,
  };
}

// --- Counting ------------------------------------------------------------

export function countingDocument(
  parts: {
    readonly plate?: PlateCount;
    readonly mpn?: MostProbableNumber;
    /** The series the MPN was read from, so the input travels with it. */
    readonly mpnLevels?: readonly MpnLevel[];
    readonly calibration?: Calibration;
    /** The points the calibration was fitted to. */
    readonly calibrationPoints?: readonly CalibrationPoint[];
  },
  context: DocumentContext,
): ResultDocument {
  const sections: Section[] = [];
  const sources: string[] = [];

  if (parts.plate !== undefined) {
    const plate = parts.plate;
    sources.push('garwood-1936-poisson', 'plate-count-range-convention');
    sections.push({
      kind: 'figures',
      heading: 'Plate count',
      entries: [
        ['Colonies counted', String(plate.colonies)],
        ['Volume plated', `${formatNumber(plate.volumeMl, 4)} mL`],
        ['Dilution', `1:${formatNumber(plate.dilutionFactor, 4)}`],
        ['Estimate', `${formatNumber(plate.cfuPerMl, 3)} CFU/mL`],
        [
          '95% interval',
          `${formatNumber(plate.interval.low, 3)} to ` +
            `${formatNumber(plate.interval.high, 3)} CFU/mL`,
        ],
        [
          'Relative precision',
          Number.isFinite(plate.relativePrecision)
            ? `${(plate.relativePrecision * 100).toFixed(0)}%`
            : 'unbounded',
        ],
      ],
    });
    sections.push({
      kind: 'notes',
      heading: 'On the plate count',
      items: plainNotes([...plate.warnings]),
    });
  }

  if (parts.mpn !== undefined) {
    const mpn = parts.mpn;
    sources.push('mpn-likelihood', 'wichura-1988-normal-quantile');
    sections.push({
      kind: 'figures',
      heading: 'Most probable number',
      entries: [
        [
          'Estimate',
          mpn.perMl === null ? 'no finite estimate' : `${formatNumber(mpn.perMl, 3)} per mL`,
        ],
        [
          '95% interval',
          mpn.interval === null
            ? '--'
            : `${formatNumber(mpn.interval.low, 3)} to ` +
              `${
                Number.isFinite(mpn.interval.high)
                  ? formatNumber(mpn.interval.high, 3)
                  : 'infinity'
              } per mL`,
        ],
        [
          'Probability of this pattern',
          mpn.patternProbability === null
            ? '--'
            : mpn.patternProbability.toExponential(2),
        ],
      ],
    });
    if (parts.mpnLevels !== undefined && parts.mpnLevels.length > 0) {
      sections.push({
        kind: 'table',
        heading: 'The dilution series it was read from',
        columns: [
          { label: 'Volume per tube', unit: 'mL' },
          { label: 'Tubes' },
          { label: 'Positive' },
        ],
        rows: parts.mpnLevels.map((level) => [
          quantity(level.volumeMl, 'mL'),
          quantity(level.tubes, undefined, 3),
          quantity(level.positive, undefined, 3),
        ]),
      });
    }
    sections.push({
      kind: 'notes',
      heading: 'On the most probable number',
      items: plainNotes([...mpn.warnings]),
    });
  }

  if (parts.calibration !== undefined) {
    const calibration = parts.calibration;
    sections.push({
      kind: 'figures',
      heading: 'Optical density calibration',
      entries: [
        ['Model', calibration.model],
        ['Points', String(calibration.pointCount)],
        [
          'Calibrated range',
          `OD ${formatNumber(calibration.odRange[0], 3)} to ` +
            `${formatNumber(calibration.odRange[1], 3)}`,
        ],
        ['R squared', calibration.rSquared.toFixed(5)],
        ...calibration.coefficients.map(
          (coefficient, power) =>
            [
              power === 0 ? 'Intercept' : power === 1 ? 'Linear term' : 'Quadratic term',
              formatNumber(coefficient, 4),
            ] as const,
        ),
      ],
    });
    if (
      parts.calibrationPoints !== undefined &&
      parts.calibrationPoints.length > 0
    ) {
      sections.push({
        kind: 'table',
        heading: 'Calibration points, with the residual of the fit',
        columns: [
          { label: 'Optical density', key: 'optical_density' },
          { label: 'Measured' },
          { label: 'Fitted' },
          { label: 'Residual', unit: '%' },
        ],
        rows: parts.calibrationPoints.map((point) => {
          const fitted = applyCalibration(
            calibration,
            point.opticalDensity,
          ).value;
          const residual =
            point.value === 0 ? null : (100 * (fitted - point.value)) / point.value;
          return [
            quantity(point.opticalDensity, undefined, 4),
            quantity(point.value, undefined, 4),
            quantity(fitted, undefined, 4),
            quantity(residual, '%', 3),
          ];
        }),
        note:
          'A residual column says more than an R-squared: it shows where ' +
          'the fit misses, which is usually at one end of the range.',
      });
    }
    sections.push({
      kind: 'notes',
      heading: 'On the calibration',
      items: plainNotes([...calibration.warnings]),
    });
  }

  if (sections.length === 0) {
    sections.push({
      kind: 'prose',
      heading: 'Nothing to report',
      text: 'No count, most probable number or calibration was supplied.',
    });
  }

  // A count is the inoculum concentration only if that is what was
  // counted, so it is offered rather than asserted.
  const reported = addReporting(
    sections,
      parts.plate === undefined
        ? []
        : [
            {
              category: 'inoculum' as const,
              satisfies: 'concentration at inoculation',
              factor: 'Concentration, if this count was of the inoculum',
              level: `${formatNumber(parts.plate.cfuPerMl, 3)} CFU/mL`,
            },
          ],
  );

  return {
    kind: 'counting',
    title: 'Counting and calibration',
    subtitle: `Counts with their intervals. ${stamp(context)}`,
    sections,
    sources: [...new Set(sources)].sort(),
    reported,
    context,
  };
}

// --- Serial transfer -----------------------------------------------------

export function transferDocument(
  summary: TransferSummary,
  estimates: readonly EffectiveSizeEstimate[],
  verdicts: readonly DesignVerdict[],
  context: DocumentContext,
): ResultDocument {
  const reported: readonly ReportedFactor[] = [

      ...(summary.impliedDoublingHours === null ||
      summary.totalGenerations === null
        ? []
        : [
            {
              category: 'time' as const,
              factor: 'Mean doubling time implied by the cycle',
              level: `${formatNumber(summary.impliedDoublingHours, 4)} h`,
            },
          ]),
      {
        category: 'inoculum' as const,
        factor: 'Dilution at transfer',
        level: `1 in ${formatNumber(summary.dilutionFactor, 4)} of the previous cycle`,
      },
      ...(summary.bottleneckCells === null
        ? []
        : [
            {
              category: 'inoculum' as const,
              factor: 'Cells carried over',
              level: `${formatNumber(summary.bottleneckCells, 3)}`,
            },
          ]),
  ];

  const sections: Section[] = [
    {
      kind: 'figures',
      heading: 'The protocol',
      entries: [
        ['Transfer', `1:${formatNumber(summary.dilutionFactor, 4)}`],
        ['Generations per cycle', formatNumber(summary.generationsPerCycle, 4)],
        ['Per-cell survival', summary.survival.toExponential(3)],
        [
          'Cells at the bottleneck',
          summary.bottleneckCells === null
            ? '--'
            : formatNumber(summary.bottleneckCells, 3),
        ],
        [
          'Mean doubling time implied',
          summary.impliedDoublingHours === null
            ? '--'
            : `${formatNumber(summary.impliedDoublingHours, 3)} h`,
        ],
        [
          'Generations over the experiment',
          summary.totalGenerations === null
            ? '--'
            : formatNumber(summary.totalGenerations, 4),
        ],
        [
          'Days at the bench',
          summary.totalDays === null ? '--' : formatNumber(summary.totalDays, 3),
        ],
        ['Data', context.dataHash],
      ],
    },
    {
      kind: 'table',
      heading: 'Effective population size, by three estimators',
      columns: [
        { label: 'Estimator', align: 'left' },
        { label: 'Value', unit: 'cells' },
        { label: 'Assumes', align: 'left', wrap: true },
      ],
      rows: estimates.map((estimate) => [
        text(estimate.label),
        quantity(estimate.value, undefined, 3),
        text(estimate.assumption),
      ]),
      note:
        'There is no single effective population size. These three are ' +
        'all published, all correct, and answer different questions; ' +
        'quoting one without saying which is the error.',
    },
    {
      kind: 'notes',
      heading: 'Review',
      items: [
        ...verdicts.map((verdict) => ({
          severity:
            verdict.severity === 'warn' ? ('caution' as const) : ('note' as const),
          text: verdict.message,
        })),
        ...estimates
          .filter((estimate) => estimate.caveat !== undefined)
          .map((estimate) => ({
            severity: 'caution' as const,
            text: `${estimate.label}: ${estimate.caveat}`,
          })),
      ],
    },
    reportingSection(reported),
  ];

  return {
    kind: 'serial-transfer',
    title: 'Serial transfer',
    subtitle:
      `A 1:${formatNumber(summary.dilutionFactor, 4)} transfer, ` +
      `${formatNumber(summary.generationsPerCycle, 3)} generations a cycle. ` +
      stamp(context),
    sections,
    sources: [
      'wahl-2002-bottlenecks',
      'delaney-2023-infinitesimal',
      'delaney-2023-factor-two',
    ],
    reported,
    context,
  };
}

// --- Chemostat -----------------------------------------------------------

export function chemostatDocument(
  state: SteadyState,
  optimum: { dilutionRatePerHour: number; productivity: number },
  feed: number,
  context: DocumentContext,
  /** Passed so the sweep behind the figure can travel as data too. */
  parameters?: MonodParameters,
): ResultDocument {
  const sections: Section[] = [
    {
      kind: 'figures',
      heading: 'Steady state',
      entries: [
        ['Dilution rate set', `${formatNumber(state.dilutionRatePerHour, 4)} /h`],
        [
          'Specific growth rate',
          `${formatNumber(state.growthRatePerHour, 4)} /h`,
        ],
        ['Mean residence time', `${formatNumber(state.residenceHours, 4)} h`],
        ['Generations per day', formatNumber(state.generationsPerDay, 4)],
        ['Feed substrate', `${formatNumber(feed, 4)} mg/L`],
        [
          'Residual substrate',
          state.residualSubstrate === null
            ? '--'
            : `${formatNumber(state.residualSubstrate, 4)} mg/L`,
        ],
        [
          'Biomass',
          state.biomass === null ? '--' : `${formatNumber(state.biomass, 4)} mg/L`,
        ],
        [
          'Of the feed, unused',
          state.substrateUnused === null
            ? '--'
            : `${(state.substrateUnused * 100).toFixed(2)}%`,
        ],
        [
          'Critical dilution rate',
          `${formatNumber(state.criticalDilutionRatePerHour, 4)} /h`,
        ],
        ['Washing out', state.washout ? 'YES' : 'no'],
        [
          'Medium per day',
          state.mediumPerDayMl === null
            ? '--'
            : `${formatNumber(state.mediumPerDayMl, 4)} mL`,
        ],
        ['Data', context.dataHash],
      ],
    },
    {
      kind: 'figures',
      heading: 'Peak output sits elsewhere',
      entries: [
        [
          'Dilution rate for maximum output',
          `${formatNumber(optimum.dilutionRatePerHour, 4)} /h`,
        ],
        [
          'As a fraction of critical',
          `${(
            (optimum.dilutionRatePerHour / state.criticalDilutionRatePerHour) *
            100
          ).toFixed(0)}%`,
        ],
        ['That output', `${formatNumber(optimum.productivity, 4)} mg/L/h`],
      ],
    },
  ];

  if (parameters !== undefined) {
    const critical = state.criticalDilutionRatePerHour;
    const points = Array.from({ length: 13 }, (_, index) => {
      const rate = (critical * (index + 1)) / 14;
      const at = steadyState(parameters, {
        dilutionRatePerHour: rate,
        feed,
      });
      return [
        quantity(rate, '1/h', 3),
        quantity(at.biomass, 'mg/L', 3),
        quantity(at.residualSubstrate, 'mg/L', 3),
        quantity(at.biomass === null ? null : rate * at.biomass, 'mg/L/h', 3),
      ] as readonly Cell[];
    });
    sections.push({
      kind: 'table',
      heading: 'Steady state across the dilution rate',
      columns: [
        { label: 'Dilution rate', unit: '1/h' },
        { label: 'Biomass', unit: 'mg/L' },
        { label: 'Residual', unit: 'mg/L' },
        { label: 'Output', unit: 'mg/L/h' },
      ],
      rows: points,
      note:
        'The data behind the figure on the page. Residual substrate is ' +
        'set by the dilution rate alone; the feed moves the biomass ' +
        'column and leaves the residual column where it is.',
    });
  }

  sections.push({
    kind: 'notes',
    heading: 'Notes',
    items: plainNotes([...state.notes], state.washout ? 'error' : 'note'),
  });

  const reported = addReporting(
    sections, [
      {
        category: 'time',
        satisfies: 'growth time',
        factor: 'Mean residence time',
        level: `${formatNumber(1 / state.dilutionRatePerHour, 4)} h`,
      },
      {
        category: 'media-components',
        satisfies: 'every component with its concentration',
        factor: 'Growth-limiting substrate in the feed',
        level: `${formatNumber(feed, 4)} mg/L`,
      },
    ],
  );

  return {
    kind: 'chemostat',
    title: 'Chemostat steady state',
    subtitle:
      `At D = ${formatNumber(state.dilutionRatePerHour, 4)} /h on a feed of ` +
      `${formatNumber(feed, 4)} mg/L. ${stamp(context)}`,
    sections,
    sources: ['monod-1949', 'chemostat-productivity-optimum'],
    reported,
    context,
  };
}

// --- Experimental design -------------------------------------------------

/**
 * The design document is the one that other software reads.
 *
 * Its first table is the well map in the long shape that analysis
 * packages expect: one row per well, a column per design variable. That
 * is the format `gcplyr` merges against a plate reader's output, and it
 * is the only point in this project where the output is shaped for
 * another tool rather than for a person. The rest of the document -- the
 * series, the pipetting plan, the replicate arithmetic -- is for the
 * person.
 */
export function designDocument(
  parts: {
    readonly spec?: SeriesSpec;
    readonly concentrations?: readonly number[];
    readonly unit?: string;
    readonly steps?: readonly DilutionStep[];
    readonly volumeUnit?: string;
    readonly layout?: PlateLayout;
    /**
     * Every plate the design needs. A design that fits on one plate has
     * one; one that does not is several, each carrying every treatment
     * so that plate is a block and not a confounder.
     */
    readonly plates?: readonly PlateLayout[];
    readonly plateRows?: number;
    readonly plateColumns?: number;
    readonly plan?: ReplicatePlan;
    readonly planInputs?: {
      readonly effect: number;
      readonly coefficientOfVariation: number;
      readonly power: number;
      readonly comparisons: number;
    };
    readonly detectable?: number;
    readonly detectableAt?: number;
  },
  context: DocumentContext,
): ResultDocument {
  const sections: Section[] = [];
  const sources: string[] = [];
  const unit = parts.unit ?? '';
  const volumeUnit = parts.volumeUnit ?? 'mL';

  if (parts.layout !== undefined) {
    sources.push('fisher-randomisation', 'lundholt-2003-edge-effect');
    const layout = parts.layout;
    const plates = parts.plates ?? [layout];
    sections.push({
      kind: 'table',
      heading: 'Well map',
      note:
        'One row per well, which is the shape a growth-curve package ' +
        'merges against a plate reader file. Empty wells are listed too, ' +
        'so the map accounts for every position on the plate.',
      columns: [
        // Plate first, because a design on two plates is two plates and a
        // well map without it cannot be followed at the bench.
        { label: 'Plate', align: 'right' },
        { label: 'Well', align: 'left' },
        { label: 'Row', align: 'left' },
        { label: 'Column', align: 'right' },
        { label: 'Treatment', align: 'left', wrap: true },
        { label: 'Edge', align: 'left' },
      ],
      groupBy: 2,
      rows: plates.flatMap((plate, index) =>
        plate.wells.map((well) => [
          text(String(index + 1)),
          text(well.label),
          text(well.label.slice(0, 1)),
          // A column is an index, not a measurement: "1", never "1.0".
          text(String(well.column + 1)),
          text(well.treatment ?? 'empty'),
          text(well.isEdge ? 'yes' : 'no'),
        ]),
      ),
    });
    sections.push({
      kind: 'figures',
      heading: 'Layout',
      entries: [
        ['Plates', String(plates.length)],
        [
          plates.length === 1 ? 'Seed' : 'Seeds',
          plates.map((plate) => plate.seed).join(', '),
        ],
        ['Wells on a plate', String(layout.wells.length)],
        ['Wells available per plate', String(layout.usableWells)],
        [
          'Wells assigned',
          plates.length === 1
            ? String(layout.requiredWells)
            : `${plates.reduce((sum, plate) => sum + plate.requiredWells, 0)} ` +
              `across ${plates.length} plates`,
        ],
      ],
    });
    sections.push({
      kind: 'notes',
      heading: 'On the layout',
      items: plainNotes([
        plates.length === 1
          ? `The layout is reproducible from its seed: ${layout.seed} with ` +
            `the same plate, treatments and replicate count regenerates ` +
            `exactly this map. Record the seed in the notebook and the ` +
            `randomization becomes auditable rather than merely random.`
          : `The design runs on ${plates.length} plates, each carrying ` +
            `every treatment, so plate is a block and not a confounder. ` +
            `Each plate has its own seed (${plates
              .map((plate) => plate.seed)
              .join(', ')}) and regenerates on its own. Include plate as a ` +
            `factor in the analysis, or the variance it contributes stays ` +
            `in the residual and the test loses power it did not have to.`,
        ...layout.notes,
      ]),
    });
  }

  if (parts.concentrations !== undefined && parts.concentrations.length > 0) {
    const spec = parts.spec;
    sections.push({
      kind: 'figures',
      heading: 'Concentration series',
      entries: [
        ['Points', String(parts.concentrations.length)],
        [
          'Range',
          `${formatNumber(Math.max(...parts.concentrations), 4)} down to ` +
            `${formatNumber(
              Math.min(...parts.concentrations.filter((c) => c > 0)),
              4,
            )} ${unit}`.trim(),
        ],
        ...(spec === undefined || spec.mode !== 'log'
          ? []
          : ([
              [
                'Step between points',
                `${formatNumber(seriesFoldStep(spec), 3)}-fold`,
              ],
            ] as (readonly [string, string])[])),
        ...(spec === undefined
          ? []
          : ([['Spacing', spec.mode === 'log' ? 'logarithmic' : 'linear']] as (readonly [
              string,
              string,
            ])[])),
      ],
    });
  }

  if (parts.steps !== undefined && parts.steps.length > 0) {
    sources.push('pipetting-floor-convention');
    sections.push({
      kind: 'table',
      heading: 'Pipetting plan',
      note:
        'Each row is one tube or well to prepare. "From" says what is ' +
        'diluted: the stock, or the point above it in the table.',
      columns: [
        { label: 'Target', unit },
        { label: 'Transfer', unit: volumeUnit },
        { label: 'Diluent', unit: volumeUnit },
        { label: 'From', align: 'left' },
      ],
      rows: parts.steps.map((step) => [
        quantity(step.targetConcentration, unit, 4),
        quantity(step.transferVolume, volumeUnit, 3),
        quantity(step.diluentVolume, volumeUnit, 3),
        text(step.from),
      ]),
    });
    const flagged = parts.steps.flatMap((step) => step.warnings);
    if (flagged.length > 0) {
      sections.push({
        kind: 'notes',
        heading: 'On the pipetting plan',
        items: plainNotes(flagged),
      });
    }
  }

  if (parts.plan !== undefined && parts.planInputs !== undefined) {
    sources.push('lenth-1989-noncentral-t', 'lehr-1992-sample-size');
    const { plan, planInputs } = parts;
    sections.push({
      kind: 'figures',
      heading: 'Replicates',
      entries: [
        [
          'Difference to detect',
          `${(planInputs.effect * 100).toFixed(1)}% of the control`,
        ],
        [
          'Spread between replicates',
          `${(planInputs.coefficientOfVariation * 100).toFixed(1)}% (CV)`,
        ],
        ['Standardized effect', formatNumber(plan.standardisedEffect, 3)],
        ['Target power', `${(planInputs.power * 100).toFixed(0)}%`],
        [
          'Significance level',
          planInputs.comparisons > 1
            ? `${formatNumber(plan.alphaPerComparison, 3)} per comparison ` +
              `(${planInputs.comparisons} comparisons)`
            : formatNumber(plan.alphaPerComparison, 3),
        ],
        [
          'Replicates per group',
          plan.replicates === null ? 'more than the limit searched' : String(plan.replicates),
        ],
        [
          'Power reached',
          plan.replicates === null ? '--' : `${(plan.achievedPower * 100).toFixed(1)}%`,
        ],
        [
          'One replicate fewer',
          plan.replicates === null ? '--' : `${(plan.powerBelow * 100).toFixed(1)}%`,
        ],
        [
          "Lehr's rule of thumb",
          `${formatNumber(plan.lehrApproximation, 3)} per group`,
        ],
        ...(parts.detectable === undefined || parts.detectableAt === undefined
          ? []
          : ([
              [
                `Detectable with ${parts.detectableAt} replicates`,
                Number.isFinite(parts.detectable)
                  ? `${(parts.detectable * 100).toFixed(1)}% difference`
                  : 'nothing at this spread',
              ],
            ] as (readonly [string, string])[])),
      ],
    });
    sections.push({
      kind: 'notes',
      heading: 'On the replicate count',
      items: plainNotes([...plan.warnings]),
    });
  }

  const reported = addReporting(
    sections, [
      ...(parts.layout === undefined ||
      parts.plateRows === undefined ||
      parts.plateColumns === undefined
        ? []
        : [
            {
              category: 'container-geometry' as const,
              satisfies: 'vessel type',
              factor: 'Plate',
              level:
                `${parts.plateRows * parts.plateColumns}-well, ` +
                `${parts.plateRows} by ${parts.plateColumns}`,
            },
            {
              category: 'container-geometry' as const,
              factor: 'Wells carrying sample',
              level: `${parts.layout.requiredWells} of ${parts.layout.wells.length}`,
            },
          ]),
      ...(parts.steps === undefined || parts.steps.length === 0
        ? []
        : [
            {
              category: 'container-geometry' as const,
              satisfies: 'fill volume',
              factor: 'Fill volume per point',
              level: `${formatNumber(
                parts.steps[0].transferVolume + parts.steps[0].diluentVolume,
                4,
              )} ${volumeUnit}`,
            },
          ]),
      ...(parts.concentrations === undefined || parts.concentrations.length === 0
        ? []
        : [
            {
              category: 'media-components' as const,
              factor: 'Treatment series',
              level:
                `${parts.concentrations.length} concentrations, ` +
                `${formatNumber(Math.max(...parts.concentrations), 4)} down to ` +
                `${formatNumber(
                  Math.min(...parts.concentrations.filter((c) => c > 0)),
                  4,
                )} ${unit}`.trim(),
            },
          ]),
    ],
  );

  return Object.freeze({
    kind: 'experimental-design',
    title: 'Experimental design',
    subtitle:
      'Concentration series, plate layout and replicate count. ' +
      `${stamp(context)}`,
    sections: Object.freeze(sections),
    sources: Object.freeze([...new Set(sources)]),
    reported,
    context,
  });
}

// --- Buffers ---------------------------------------------------------------

/**
 * The buffer card.
 *
 * It fills the two entries of the reporting standard's media-properties
 * category that nothing else here supplies, pH and buffer capacity, and
 * it is the only document that prints two pKa values for the same
 * dissociation: the tabulated one and the apparent one at the ionic
 * strength of the medium it is going into.
 */
export function bufferDocument(
  parts: {
    readonly acid: Compound;
    readonly salt: Compound | null;
    readonly targetPh: number;
    readonly totalMmolPerL: number;
    readonly ionicStrengthMolPerL: number | null;
    readonly composition: BufferComposition;
    readonly recipe: BufferRecipe;
    /** Ionic strength and osmolality the buffer itself contributes. */
    readonly addedIonicStrengthMolPerL: number;
    readonly addedMOsmPerL: number;
  },
  context: DocumentContext,
): ResultDocument {
  const {
    acid,
    salt,
    targetPh,
    totalMmolPerL,
    composition,
    recipe,
  } = parts;

  const sections: Section[] = [
    {
      kind: 'figures',
      heading: 'The buffer',
      entries: [
        ['Buffer', acid.spec.name],
        ['Target pH', formatNumber(targetPh, 3)],
        ['Total concentration', `${formatNumber(totalMmolPerL, 4)} mmol/L`],
        [
          'pKa used',
          `${formatNumber(composition.pKaUsed, 3)} (dissociation ${composition.pKaIndex})`,
        ],
        ['pKa tabulated', formatNumber(composition.pKaThermodynamic, 3)],
        [
          'Ionic strength assumed',
          composition.ionicStrengthMolPerL === null
            ? 'none given, so no correction'
            : `${formatNumber(composition.ionicStrengthMolPerL, 4)} mol/L`,
        ],
        [
          'Shift from the correction',
          composition.pKaShift === 0
            ? 'none'
            : `${formatNumber(composition.pKaShift, 3)} pH units, a factor of ` +
              `${formatNumber(10 ** Math.abs(composition.pKaShift), 3)} in the ratio`,
        ],
        [
          'Buffer capacity',
          `${formatNumber(composition.capacityMmolPerLPerPh, 4)} mmol/L per pH unit`,
        ],
        [
          'Capacity at its own pKa',
          `${formatNumber(composition.maximumCapacityMmolPerLPerPh, 4)} mmol/L per pH unit`,
        ],
        [
          'Ionic strength this buffer adds',
          `${formatNumber(parts.addedIonicStrengthMolPerL, 3)} mol/L`,
        ],
        ['Osmolality it adds', `${formatNumber(parts.addedMOsmPerL, 3)} mOsm/L`],
        [
          'Carbon it adds',
          `${formatNumber(totalMmolPerL * acid.carbons, 4)} mmol C/L`,
        ],
      ],
    },
  ];

  if (salt !== null) {
    sections.push({
      kind: 'table',
      heading: 'What to weigh, per liter',
      note:
        'The split is a proton balance over the whole protonation ' +
        'distribution, so it holds for a polyprotic buffer as well as a ' +
        'monoprotic one. Check the pH of the made-up solution and titrate.',
      columns: [
        { label: 'Form', align: 'left', wrap: true },
        { label: 'Formula', align: 'left' },
        { label: 'Amount', unit: 'mmol/L' },
        { label: 'Weigh', unit: 'g/L' },
      ],
      rows: [
        [
          text(acid.spec.name),
          chem(acid.spec.formula),
          quantity(recipe.acidMmolPerL, 'mmol/L', 4),
          quantity((recipe.acidMmolPerL * acid.molarMass) / 1000, 'g/L', 4),
        ],
        [
          text(salt.spec.name),
          chem(salt.spec.formula),
          quantity(recipe.saltMmolPerL, 'mmol/L', 4),
          quantity((recipe.saltMmolPerL * salt.molarMass) / 1000, 'g/L', 4),
        ],
      ],
    });
  }

  sections.push({
    kind: 'notes',
    heading: 'On this buffer',
    items: plainNotes([...composition.warnings, ...recipe.warnings]),
  });

  const reported = addReporting(
    sections, [
      {
        category: 'media-properties',
        satisfies: 'pH',
        factor: 'Target pH',
        level: formatNumber(targetPh, 3),
      },
      {
        category: 'media-properties',
        satisfies: 'buffer capacity',
        factor: 'Buffer capacity',
        level: `${formatNumber(composition.capacityMmolPerLPerPh, 4)} mmol/L per pH unit`,
      },
      {
        category: 'media-components',
        satisfies: 'every component with its concentration',
        factor: acid.spec.name,
        level: `${formatNumber(totalMmolPerL, 4)} mmol/L in total`,
      },
    ],
  );

  return Object.freeze({
    kind: 'buffer',
    title: 'Buffer',
    subtitle:
      `${acid.spec.name} at pH ${formatNumber(targetPh, 3)}. ` +
      `${stamp(context)}`,
    sections: Object.freeze(sections),
    sources: Object.freeze([
      'van-slyke-1922',
      'pka-aggregated',
      'davies-1962',
      'debye-huckel-constant',
    ]),
    reported,
    context,
  });
}
