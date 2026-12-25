/**
 * What the Python drawings are drawn from.
 *
 * The logo, the glyphs and the README figure are made by the scripts in
 * figures/. None of them computes chemistry or kinetics: every value they
 * plot is written here, by the same engine the pages run on, so a drawing
 * cannot disagree with the calculator it stands for.
 *
 * Run: npm run figures  (or node scripts/figure-data.ts for the data alone)
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  analyseLimiting,
  biomass,
  compound,
  equalise,
  maximumProductivity,
  bufferComposition,
  optimalDilutionFixedCycle,
  plateLayout,
  steadyState,
  type Basis,
} from '../src/index.ts';

const span = (from: number, to: number, steps: number) =>
  Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);

// --- Ten grams per liter, five ways --------------------------------------

const COMPARED = [
  'glycerol',
  'ethanol',
  'acetic-acid',
  'sodium-acetate',
  'sodium-acetate-trihydrate',
];

const recipe = (basis: Basis) => {
  const result = equalise(
    compound('glucose'),
    { gPerL: 10 },
    COMPARED.map((id) => compound(id)),
    basis,
  );
  return [result.reference, ...result.portions].map((portion) => ({
    id: portion.compound.spec.id,
    name: portion.compound.spec.name,
    gPerL: portion.gPerL,
    carbonRelative: portion.carbonRelative,
    electronsRelative: portion.electronsRelative,
  }));
};

// --- One curve per calculator --------------------------------------------

const composition = biomass('generic-bacterium');
const limiting = span(0, 30, 60).map((ammonium) => {
  if (ammonium === 0) return [0, 0];
  const run = analyseLimiting(
    [
      { compound: compound('glucose'), mmolPerL: 25 },
      { compound: compound('ammonium-chloride'), mmolPerL: ammonium },
    ],
    composition,
    0.5,
  );
  const ceilings = run.budgets.flatMap((b) =>
    (b.element === 'C' || b.element === 'N') && b.ceilingCmmolPerL != null
      ? [b.ceilingCmmolPerL]
      : [],
  );
  return [ammonium, Math.min(...ceilings)];
});

const monod = { muMaxPerHour: 0.5, halfSaturation: 5, yield: 0.45 };
const feed = 100;
const critical = steadyState(monod, { dilutionRatePerHour: 0.1, feed })
  .criticalDilutionRatePerHour;
const chemostat = [
  ...Array.from({ length: 90 }, (_, i) => critical * (1 - 0.95 ** (i + 0.3))),
  critical,
].map((rate) => {
  const state = steadyState(monod, { dilutionRatePerHour: rate, feed });
  return [rate, state.biomass ?? 0, state.residualSubstrate ?? feed];
});

// --- A randomised layout, for the design glyph ---------------------------

/**
 * A 48-well plate with the outer ring left empty, which leaves exactly
 * twenty-four inner wells for four treatments in six replicates. The glyph
 * draws these positions, so the drawing is the engine's own shuffle rather
 * than a scatter chosen to look random.
 */
const layout = plateLayout({
  rows: 6,
  columns: 8,
  treatments: ['a', 'b', 'c', 'd'],
  replicates: 6,
  edgePolicy: 'leave-empty',
  seed: 7,
});

// --- The buffer curve, for the buffers glyph -----------------------------

/**
 * Capacity against pH for acetate at 100 mmol/L, uncorrected and at the
 * ionic strength of an ordinary medium. The glyph is the pair of peaks
 * and the gap between them, which is what the page is about.
 */
const bufferCurve = Array.from({ length: 81 }, (_, index) => {
  const pH = 2 + index * 0.1;
  return [
    pH,
    bufferComposition(compound('acetic-acid'), pH, 100).capacityMmolPerLPerPh,
    bufferComposition(compound('acetic-acid'), pH, 100, {
      ionicStrengthMolPerL: 0.15,
    }).capacityMmolPerLPerPh,
  ];
});

const data = {
  carbons: Object.fromEntries(
    ['glucose', 'glycerol', 'ethanol'].map((id) => [id, compound(id).carbons]),
  ),
  sameMass: recipe('mass'),
  sameCarbon: recipe('carbon'),
  limiting,
  transfer: { fold: optimalDilutionFixedCycle() },
  design: {
    rows: 6,
    columns: 8,
    wells: layout.wells.map((well) => [well.row, well.column, well.treatment]),
  },
  buffers: {
    curve: bufferCurve,
    pKa: 4.76,
  },
  chemostat: {
    curve: chemostat,
    critical,
    best: maximumProductivity(monod, feed).dilutionRatePerHour,
    feed,
  },
};

const target = fileURLToPath(new URL('../figures/engine.json', import.meta.url));
writeFileSync(target, `${JSON.stringify(data, null, 1)}\n`, 'utf8');
console.log('  figures/engine.json written from the engine');
