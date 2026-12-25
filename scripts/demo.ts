/**
 * End-to-end demonstration: a four-carbon-source yeast experiment, designed
 * from the recipe through to the plate layout.
 *
 * Run: node scripts/demo.ts
 */

import { equalise } from '../src/core/carbon.ts';
import { analyseLimiting, criticalRatio, type MediumComponent } from '../src/core/limiting.ts';
import { biomass, compound } from '../src/core/library.ts';
import {
  effectiveSizes,
  reviewProtocol,
  summarise,
} from '../src/core/transfer.ts';
import { steadyState, equivalentDilutionRate } from '../src/core/chemostat.ts';
import { plateLayout } from '../src/core/design.ts';

const rule = (title: string) =>
  console.log(`\n${'='.repeat(72)}\n${title}\n${'='.repeat(72)}`);

// --- 1. The media ---------------------------------------------------------

rule('1. Four carbon sources, matched on carbon to 10 g/L glucose');

const recipe = equalise(
  compound('glucose'),
  { gPerL: 10 },
  [
    compound('glycerol'),
    compound('ethanol'),
    compound('sodium-acetate-trihydrate'),
  ],
  'carbon',
);

console.log(
  '\n  compound                       g/L     mmol/L   mmol C/L   gamma   ' +
    'e- rel  mOsm/L',
);
for (const portion of [recipe.reference, ...recipe.portions]) {
  console.log(
    '  ' +
      portion.compound.spec.name.padEnd(30) +
      portion.gPerL.toFixed(2).padStart(6) +
      portion.mmolPerL.toFixed(1).padStart(10) +
      portion.mmolCarbonPerL.toFixed(0).padStart(11) +
      (portion.compound.gamma?.toFixed(2) ?? '--').padStart(8) +
      (portion.electronsRelative?.toFixed(2) ?? '--').padStart(8) +
      portion.mOsmPerL.toFixed(0).padStart(8),
  );
}

console.log('\n  What matching carbon does not match:');
for (const warning of recipe.warnings) {
  console.log(`   [${warning.severity}] ${warning.message}`);
}
for (const portion of recipe.portions) {
  for (const warning of portion.warnings) {
    if (warning.severity === 'info') continue;
    console.log(`   [${warning.severity}] ${warning.message}`);
  }
}

// --- 2. What would happen with the naive recipe ---------------------------

rule('2. The same experiment designed as "10 g/L of each"');

const naive = equalise(
  compound('glucose'),
  { gPerL: 10 },
  [
    compound('glycerol'),
    compound('ethanol'),
    compound('sodium-acetate-trihydrate'),
  ],
  'mass',
);
console.log('\n  compound                       g/L   carbon delivered');
for (const portion of [naive.reference, ...naive.portions]) {
  console.log(
    '  ' +
      portion.compound.spec.name.padEnd(30) +
      portion.gPerL.toFixed(2).padStart(6) +
      `${(portion.carbonRelative * 100).toFixed(0)}%`.padStart(18),
  );
}

// --- 3. Which resource runs out -------------------------------------------

rule('3. Limiting nutrient, yeast minimal medium with 10 g/L glucose');

const medium: MediumComponent[] = [
  { compound: compound('glucose'), mmolPerL: recipe.reference.mmolPerL },
  { compound: compound('ammonium-sulfate'), mmolPerL: 37.8 },
  { compound: compound('potassium-phosphate-monobasic'), mmolPerL: 7.3 },
  { compound: compound('magnesium-sulfate-heptahydrate'), mmolPerL: 2.0 },
];

const yeast = biomass('s-cerevisiae');
const analysis = analyseLimiting(medium, yeast, 0.5);

console.log('\n  element   supplied mmol/L   ceiling C-mmol/L');
for (const budget of analysis.budgets) {
  console.log(
    '  ' +
      budget.element.padEnd(10) +
      budget.suppliedMmolPerL.toFixed(1).padStart(14) +
      (budget.ceilingCmmolPerL?.toFixed(0) ?? 'not analysed').padStart(19),
  );
}
console.log(
  `\n  Limiting: ${analysis.limiting}. ` +
    `Maximum biomass ${analysis.maxBiomassGPerL?.toFixed(2)} g/L dry weight.`,
);
const supplied =
  analysis.budgets.find((b) => b.element === 'C')!.suppliedMmolPerL /
  analysis.budgets.find((b) => b.element === 'N')!.suppliedMmolPerL;
console.log(
  `  Supplied C:N ${supplied.toFixed(1)} against a critical ratio of ` +
    `${criticalRatio('N', yeast, 0.5)!.toFixed(1)} for this organism.`,
);
for (const note of analysis.notes) console.log(`   - ${note}`);

// --- 4. The transfer regime -----------------------------------------------

rule('4. Serial transfer: 1:100 daily, 10 mL, 5e6 cells/mL at the bottleneck');

const protocol = {
  dilutionFactor: 100,
  bottleneckDensityPerMl: 5e6,
  volumeMl: 10,
  cycleHours: 24,
  transfers: 200,
  growthRatePerHour: 0.45,
};
const summary = summarise(protocol);
console.log(
  `\n  ${summary.generationsPerCycle.toFixed(2)} generations per cycle, ` +
    `${summary.totalGenerations?.toFixed(0)} over ${summary.totalDays} days.`,
);
console.log(
  `  Implied mean doubling time ${summary.impliedDoublingHours?.toFixed(2)} h.`,
);

console.log('\n  Effective population size, by estimator:');
for (const estimate of effectiveSizes(protocol)) {
  console.log(
    `   ${estimate.label.padEnd(34)} ${estimate.value?.toExponential(2) ?? '--'}`,
  );
}

console.log('\n  Review:');
for (const verdict of reviewProtocol(protocol)) {
  console.log(`   [${verdict.severity}] ${verdict.message}`);
}

// --- 5. The continuous equivalent ----------------------------------------

rule('5. The chemostat matched to that regime');

const rate = equivalentDilutionRate(summary.generationsPerCycle, 24);
const state = steadyState(
  { muMaxPerHour: 0.45, halfSaturation: 5, yield: 0.5 / 1000 },
  { dilutionRatePerHour: rate, feed: 10000, volumeMl: 100 },
);
console.log(
  `\n  D = ${rate.toFixed(3)} /h gives the same ` +
    `${state.generationsPerDay.toFixed(2)} generations per day.`,
);
console.log(
  `  Residual glucose ${state.residualSubstrate?.toFixed(1)} mg/L, ` +
    `biomass ${state.biomass?.toFixed(2)} g/L, ` +
    `washout above ${state.criticalDilutionRatePerHour.toFixed(3)} /h.`,
);
console.log(`  Medium needed: ${state.mediumPerDayMl?.toFixed(0)} mL/day.`);
for (const note of state.notes) console.log(`   - ${note}`);

// --- 6. The plate ---------------------------------------------------------

rule('6. Randomised plate, edges left empty, seed recorded');

const layout = plateLayout({
  rows: 8,
  columns: 12,
  treatments: ['glucose', 'glycerol', 'ethanol', 'acetate'],
  replicates: 12,
  edgePolicy: 'leave-empty',
  seed: 20261223,
});
console.log();
for (let row = 0; row < 8; row += 1) {
  const cells = layout.wells
    .filter((w) => w.row === row)
    .map((w) => (w.treatment ?? '.').slice(0, 4).padEnd(4));
  console.log(`  ${String.fromCharCode(65 + row)}  ${cells.join(' ')}`);
}
console.log(
  `\n  ${layout.requiredWells} of ${layout.usableWells} usable wells, ` +
    `seed ${layout.seed}.`,
);
for (const note of layout.notes) console.log(`   - ${note}`);
console.log();
