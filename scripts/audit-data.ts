/**
 * Data provenance audit.
 *
 * Every number in this repository is either derived from a chemical formula
 * (and therefore checkable by inspection) or taken from a source. This
 * script reports which is which, and fails when a source is claimed as
 * verified without a citation to verify it against.
 *
 * Run: npm run audit-data
 */

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLibrary } from '../src/core/library.ts';
import { anhydrousMolarMass } from '../src/core/compound.ts';
import { ionBreakdown } from '../src/core/formula.ts';
import { renderDataModule } from './build-data.ts';

const library = loadLibrary();
const problems: string[] = [];

// --- The generated bundle ------------------------------------------------
// The JSON is the source of truth and src/generated/data.ts is compiled
// from it. If they drift, the engine silently uses stale numbers while the
// reviewed, citable file says something else.

const generatedPath = fileURLToPath(
  new URL('../src/generated/data.ts', import.meta.url),
);
let onDisk: string | null = null;
try {
  onDisk = readFileSync(generatedPath, 'utf8');
} catch {
  problems.push(
    'src/generated/data.ts is missing. Run `npm run build-data`.',
  );
}
if (onDisk !== null && onDisk !== renderDataModule().source) {
  problems.push(
    'src/generated/data.ts is out of date with data/*.json. ' +
      'Run `npm run build-data`.',
  );
}

// --- Environment neutrality ----------------------------------------------
// The engine has to run in a browser. A `node:` import anywhere under src/
// breaks that, and the failure would surface as a blank page rather than as
// a test failure, so it is checked here instead.

function tsFilesUnder(dir: URL): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(fileURLToPath(dir), { withFileTypes: true })) {
    const child = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) out.push(...tsFilesUnder(child));
    else if (entry.name.endsWith('.ts')) out.push(fileURLToPath(child));
  }
  return out;
}

for (const file of tsFilesUnder(new URL('../src/', import.meta.url))) {
  const text = readFileSync(file, 'utf8');
  const match = /from\s+['"]node:([a-z/]+)['"]/.exec(text);
  if (match !== null) {
    const relative = file.slice(file.indexOf('/src/') + 1);
    problems.push(
      `${relative} imports "node:${match[1]}". Everything under src/ must ` +
        `run in a browser; move the Node-only part into scripts/.`,
    );
  }
}

// --- Sources -------------------------------------------------------------

const byStatus = new Map<string, number>();
for (const source of library.sources.values()) {
  byStatus.set(source.status, (byStatus.get(source.status) ?? 0) + 1);

  if (source.status === 'verified') {
    // Three routes to verified, and only one of them has anything to link
    // to. Demanding a URL for a result rederived in a test would push the
    // strongest verification the project has back to `needs-verification`.
    const route = source.verifiedBy;
    if (route === undefined) {
      problems.push(
        `Source "${source.id}" is marked verified but does not say how: ` +
          `set verifiedBy to "source", "derivation" or "example".`,
      );
    } else if (
      route === 'source' &&
      source.doi === undefined &&
      source.url === undefined &&
      source.isbn === undefined
    ) {
      problems.push(
        `Source "${source.id}" was verified by reading the source, but ` +
          `gives no DOI, URL or ISBN to read.`,
      );
    } else if (source.note === undefined) {
      problems.push(
        `Source "${source.id}" is verified but does not say what was ` +
          `checked. The note is the record.`,
      );
    }
  }
  if (source.status === 'needs-verification' && source.issue === undefined) {
    problems.push(
      `Source "${source.id}" needs verification but does not say what is unresolved.`,
    );
  }
  if (source.status === 'open-question' && source.issue === undefined) {
    problems.push(`Source "${source.id}" is an open question with no issue stated.`);
  }
  // A convention is a choice, so it owes a reason and an exit. The note
  // says why this figure and not another; the issue says what would
  // displace it. Without both it is not a convention, it is a number
  // somebody typed.
  if (source.status === 'convention') {
    if (source.note === undefined) {
      problems.push(
        `Source "${source.id}" is a convention but does not say why this ` +
          `figure was chosen. A choice without a reason is not a convention.`,
      );
    }
    if (source.issue === undefined) {
      problems.push(
        `Source "${source.id}" is a convention but does not say what would ` +
          `displace it. A choice nothing could overturn is a guess.`,
      );
    }
    if (source.verifiedBy !== undefined) {
      problems.push(
        `Source "${source.id}" is a convention and cannot have been ` +
          `verified: there is nothing to verify it against.`,
      );
    }
  }
}

// --- Compounds -----------------------------------------------------------

let hydrates = 0;
let withGamma = 0;
let unsourcedClaims = 0;

for (const compound of library.compounds.values()) {
  const spec = compound.spec;

  if (compound.molarMass <= 0 || !Number.isFinite(compound.molarMass)) {
    problems.push(`"${spec.id}" has an implausible molar mass.`);
  }
  if (compound.formula.hydration > 0) hydrates += 1;
  if (compound.gamma !== null) withGamma += 1;

  // Fields that cannot be derived from the formula need provenance.
  const claims = ['purity', 'solubility', 'pKa', 'cas', 'liquidDensity'] as const;
  const made = claims.filter((c) => spec[c] !== undefined);
  if (made.length > 0 && (spec.sources === undefined || spec.sources.length === 0)) {
    unsourcedClaims += 1;
  }
  for (const id of spec.sources ?? []) {
    if (!library.sources.has(id)) {
      problems.push(`"${spec.id}" cites unknown source "${id}".`);
    }
  }

  // --- Unit and basis checks ---------------------------------------------
  //
  // These exist because a unit audit found two real faults that nothing
  // was looking for: a phosphorus content read off a paper that reports
  // by weight and stored as if it were molar, and a set of pKa values
  // that are thermodynamic constants being used as if they were apparent
  // ones. Neither was inconsistent, only wrong, which is why a type
  // checker and a test suite both let them through. These are the cheap
  // checks that would have caught a cruder version of the same thing.

  // A polyprotic acid loses its protons in order, so its pKa values rise.
  // A list out of order is the signature of two sources mixed together.
  const pKa = spec.pKa;
  if (pKa !== undefined) {
    for (let i = 1; i < pKa.length; i += 1) {
      if (!(pKa[i] > pKa[i - 1])) {
        problems.push(
          `"${spec.id}" has pKa values out of order: ${pKa.join(', ')}. ` +
            `Successive dissociations of one acid must rise.`,
        );
        break;
      }
    }
    for (const value of pKa) {
      if (!(value > -2 && value < 16)) {
        problems.push(`"${spec.id}" has an implausible pKa of ${value}.`);
      }
    }
    // The sign of the ionic-strength correction depends on the charge of
    // the protonated acid, and the default of zero is right only for a
    // carboxylic acid. Cationic acids sit high, so a high pKa without a
    // declared charge is the case to stop on.
    if (pKa.some((value) => value >= 7) && spec.acidCharge === undefined) {
      problems.push(
        `"${spec.id}" has a pKa of ${Math.max(...pKa)} and does not declare ` +
          `acidCharge. Above 7 an acid is often cationic, and the default ` +
          `of zero would reverse the sign of the ionic-strength correction.`,
      );
    }
  }

  // A band, and only a band. It catches a figure that is absurd on its
  // face, such as one entered in mg/L or in percent. It does NOT catch a
  // tenfold slip from g/100 mL for a moderately soluble compound, because
  // the result of that slip is still a perfectly ordinary solubility.
  // Nothing mechanical can catch that one; it is why the source record
  // for each solubility states the basis the figure was read on.
  const solubility = spec.solubility;
  if (solubility !== undefined) {
    if (!(solubility.gPerL > 0.01 && solubility.gPerL < 3000)) {
      problems.push(
        `"${spec.id}" has a solubility of ${solubility.gPerL} g/L, outside ` +
          `the range anything dissolved in water occupies.`,
      );
    }
    if (!(solubility.celsius >= 0 && solubility.celsius <= 100)) {
      problems.push(
        `"${spec.id}" records a solubility at ${solubility.celsius} C, ` +
          `which is not a temperature water is liquid at.`,
      );
    }
  }

  // A salt that names its acid has to be a usable partner for it: the
  // same dissociation constants, and one cation per ionizable proton, or
  // the proton balance in bufferRecipe is weighing the wrong thing.
  if (spec.conjugateAcid !== undefined) {
    const acid = library.compounds.get(spec.conjugateAcid);
    if (acid === undefined) {
      problems.push(
        `"${spec.id}" names "${spec.conjugateAcid}" as its acid, which is ` +
          `not in the library.`,
      );
    } else if (
      acid.spec.pKa === undefined ||
      spec.pKa === undefined ||
      acid.spec.pKa.length !== spec.pKa.length ||
      acid.spec.pKa.some((value, index) => value !== spec.pKa?.[index])
    ) {
      problems.push(
        `"${spec.id}" and its acid "${spec.conjugateAcid}" do not carry the ` +
          `same pKa list, so they are not two forms of one buffer.`,
      );
    } else {
      const cations = ionBreakdown(compound.formula).cations.reduce(
        (sum, cation) => sum + cation.count,
        0,
      );
      if (cations !== spec.pKa.length) {
        problems.push(
          `"${spec.id}" carries ${cations} cations but ${spec.pKa.length} ` +
            `ionizable protons. A buffer recipe weighing it as the fully ` +
            `deprotonated form would be out by the difference.`,
        );
      }
    }
  }

  // The hydrate tag is what a picker filters on, so a hydrate without it
  // is invisible to anyone looking for one. It is derivable from the
  // formula, which makes a disagreement between the two a plain error
  // rather than a judgement. Monosodium glutamate monohydrate carried the
  // hydration and not the tag until 28 December 2026.
  const tagged = (spec.tags ?? []).includes('hydrate');
  if (tagged !== compound.formula.hydration > 0) {
    problems.push(
      tagged
        ? `"${spec.id}" is tagged a hydrate but its formula ` +
            `"${spec.formula}" carries no water.`
        : `"${spec.id}" has ${compound.formula.hydration} water(s) of ` +
            `hydration and is not tagged "hydrate", so a picker filtering ` +
            `for hydrates will not show it.`,
    );
  }

  const density = spec.liquidDensity;
  if (density !== undefined) {
    if (!(density.gPerMl > 0.4 && density.gPerMl < 3)) {
      problems.push(
        `"${spec.id}" has a density of ${density.gPerMl} g/mL. A value in ` +
          `kg/m3 is a thousand times this.`,
      );
    }
    if (!(density.celsius >= 0 && density.celsius <= 100)) {
      problems.push(
        `"${spec.id}" records a density at ${density.celsius} C.`,
      );
    }
  }
}

for (const composition of library.biomass.values()) {
  for (const id of composition.sources ?? []) {
    if (!library.sources.has(id)) {
      problems.push(
        `Biomass "${composition.id}" cites unknown source "${id}".`,
      );
    }
  }
  if ((composition.sources ?? []).length === 0) {
    problems.push(`Biomass "${composition.id}" has no source.`);
  }

  // A published range has to bracket the point estimate it belongs to.
  //
  // This guard exists because of a real error. The high end of the
  // phosphorus range had been read off a paper that reports P:C by
  // WEIGHT and entered as if it were molar, which inflated it 2.6-fold.
  // Nothing caught it, because the number was merely wrong and not
  // inconsistent. It became inconsistent the moment it was corrected:
  // the corrected high end sits near the point estimate rather than far
  // above it, and an inversion in either direction is now a failure.
  for (const [element, range] of Object.entries(composition.ranges ?? {})) {
    if (range === undefined) continue;
    const point = (composition as unknown as Record<string, number>)[element];
    if (!(range.low <= range.high)) {
      problems.push(
        `Biomass "${composition.id}" range for ${element} is inverted: ` +
          `low ${range.low} is above high ${range.high}.`,
      );
    }
    if (typeof point === 'number' && (point < range.low || point > range.high)) {
      problems.push(
        `Biomass "${composition.id}" has ${element} = ${point}, outside its ` +
          `own published range ${range.low} to ${range.high}. Either the ` +
          `point estimate or the range is on the wrong basis.`,
      );
    }
    for (const id of range.sources ?? []) {
      if (!library.sources.has(id)) {
        problems.push(
          `Biomass "${composition.id}" range for ${element} cites unknown ` +
            `source "${id}".`,
        );
      }
    }
  }
}

// --- Theory provenance ----------------------------------------------------
// The compound checks above ask whether every stored PROPERTY has a source.
// Nothing used to ask whether every EQUATION did, and the answer was that
// ten named results across six modules had none: the Davies equation, Monod
// kinetics, the Garwood interval, Van Slyke's buffer value and the rest were
// added with their reasoning in code comments and no citable record. This
// closes that, by making every module under src/core/ declare in
// data/theory.json whether it rests on published work or only on arithmetic.

interface ModuleBasis {
  readonly basis: 'derived' | 'sourced';
  readonly sources?: readonly string[];
  readonly why?: string;
}

const theoryPath = fileURLToPath(new URL('../data/theory.json', import.meta.url));
let theory: { modules: Record<string, ModuleBasis> } | null = null;
try {
  theory = JSON.parse(readFileSync(theoryPath, 'utf8'));
} catch (error) {
  problems.push(
    `data/theory.json could not be read: ` +
      `${error instanceof Error ? error.message : String(error)}`,
  );
}

let derivedModules = 0;
let sourcedModules = 0;

if (theory !== null) {
  const declared = new Set(Object.keys(theory.modules));
  const actual = tsFilesUnder(new URL('../src/core/', import.meta.url))
    .map((file) => file.slice(file.indexOf('/src/') + 1))
    .sort();

  for (const file of actual) {
    const entry = theory.modules[file];
    if (entry === undefined) {
      problems.push(
        `${file} is not declared in data/theory.json. Every calculation ` +
          `module must say whether it rests on published work ("sourced", ` +
          `with the source ids) or only on arithmetic ("derived", with why).`,
      );
      continue;
    }
    declared.delete(file);

    if (entry.basis === 'sourced') {
      sourcedModules += 1;
      if ((entry.sources ?? []).length === 0) {
        problems.push(`${file} is declared sourced but cites no source.`);
      }
      for (const id of entry.sources ?? []) {
        if (!library.sources.has(id)) {
          problems.push(
            `${file} cites source "${id}", which is not in sources.json.`,
          );
        }
      }
    } else if (entry.basis === 'derived') {
      derivedModules += 1;
      if ((entry.why ?? '').trim().length < 40) {
        problems.push(
          `${file} is declared derived but does not say why in any detail. ` +
            `State what it computes and why that needs no citation.`,
        );
      }
    } else {
      problems.push(
        `${file} has basis "${String(entry.basis)}"; expected "derived" or ` +
          `"sourced".`,
      );
    }
  }

  for (const stale of declared) {
    problems.push(
      `data/theory.json declares "${stale}", which no longer exists under ` +
        `src/core/. Remove it.`,
    );
  }
}

// --- Unit suffix spelling -------------------------------------------------
// Units live in field names rather than in a dimension-carrying type; see
// docs/decisions/0004-units-in-names.md. The exposure that convention has is
// not adding grams to litres -- the names make that visibly absurd -- but
// spelling the same unit two ways in two modules. This catches that.

// Longest first: suffixes nest, so `CmmolPerL` has to be tried before
// `MmolPerL`, which has to be tried before `MolPerL`. Only the longest match
// is judged, and the rest are skipped.
const CANONICAL_SUFFIXES = [
  'MmolElectronsPerL',
  'MmolCarbonPerL',
  'MmolPerLPerPh',
  'CmmolPerL',
  'GPerLitre',
  'MmolPerL',
  'MOsmPerL',
  'PerCmol',
  'PerHour',
  'MolPerL',
  'Celsius',
  'GPerMl',
  'Hours',
  'Cells',
  'Wells',
  'GPerL',
  'PerMl',
  'Cmol',
  'Days',
  'Ml',
].sort((a, b) => b.length - a.length);

const seenSuffixes = new Map<string, Set<string>>();
for (const file of tsFilesUnder(new URL('../src/core/', import.meta.url))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(
    /readonly ([a-zA-Z]+)\??: (?:number|number \| null)/g,
  )) {
    const field = match[1];
    for (const suffix of CANONICAL_SUFFIXES) {
      if (field.length < suffix.length) continue;
      if (field.slice(-suffix.length).toLowerCase() !== suffix.toLowerCase()) {
        continue;
      }
      // First (longest) match wins; judge it and stop.

      // Two shapes, with different correct spellings.
      //
      //   volumeMl   the unit is a suffix after a prefix: capitalised.
      //   gPerL      the unit IS the whole name: camelCase lowercases the
      //              first letter and nothing else.
      const expected =
        field.length === suffix.length
          ? suffix[0].toLowerCase() + suffix.slice(1)
          : suffix;
      const tail = field.slice(-suffix.length);
      const correct =
        field.length === suffix.length ? field === expected : tail === expected;
      if (!correct) {
        const where = seenSuffixes.get(expected) ?? new Set();
        where.add(`${file.slice(file.indexOf('/src/') + 1)}: ${field}`);
        seenSuffixes.set(expected, where);
      }
      break;
    }
  }
}
for (const [suffix, fields] of seenSuffixes) {
  for (const field of fields) {
    problems.push(
      `${field} spells a unit suffix differently from the rest of the ` +
        `codebase; the canonical spelling is "${suffix}". See ` +
        `docs/decisions/0004-units-in-names.md.`,
    );
  }
}

// --- Report --------------------------------------------------------------

const line = (label: string, value: string | number) =>
  console.log(`  ${label.padEnd(42)} ${value}`);

console.log('\nCompound library');
line('data hash', library.dataHash);
line('compounds', library.compounds.size);
line('of which hydrates', hydrates);
line('with an unambiguous degree of reduction', withGamma);
line('carbon sources', [...library.compounds.values()].filter((c) => c.carbons > 0).length);

console.log('\nLiquid reagents (measured by volume, not weighed)');
for (const compound of library.compounds.values()) {
  const density = compound.spec.liquidDensity;
  if (density === undefined) continue;
  line(
    compound.spec.id,
    `${density.gPerMl} g/mL at ${density.celsius} \u00b0C`,
  );
}

console.log('\nHydrate penalty (mass for the same carbon)');
for (const compound of library.compounds.values()) {
  if (compound.formula.hydration === 0) continue;
  const factor = compound.molarMass / anhydrousMolarMass(compound);
  line(compound.spec.id, `${factor.toFixed(3)}x anhydrous`);
}

console.log('\nTheory');
line('modules resting on published work', sourcedModules);
line('modules that are arithmetic only', derivedModules);

console.log('\nProvenance');
for (const [status, count] of [...byStatus.entries()].sort()) {
  line(status, count);
}
line('compounds with unsourced non-derived claims', unsourcedClaims);

const verified = byStatus.get('verified') ?? 0;
const conventions = byStatus.get('convention') ?? 0;
const total = library.sources.size;
// A convention is not a debt and must not be counted as one. The
// denominator for the verification figure is therefore the claims that
// could be verified, and the conventions are reported beside it so that
// nothing is hidden by being excluded.
const checkable = total - conventions;
console.log(
  `\n  ${verified} of ${checkable} checkable sources verified ` +
    `(${((100 * verified) / checkable).toFixed(0)}%).`,
);
if (conventions > 0) {
  console.log(
    `  ${conventions} further ${conventions === 1 ? 'entry is' : 'entries are'} ` +
      `this project's own convention, which no reading would settle.`,
  );
}

if (unsourcedClaims > 0) {
  console.log(
    `\n  NOTE: ${unsourcedClaims} compounds carry a pKa, purity, solubility\n` +
      `  or CAS value with no source attached. These are the entries a\n` +
      `  verification pass should take first.`,
  );
}

if (problems.length > 0) {
  console.error(`\nProblems (${problems.length}):`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exitCode = 1;
} else {
  console.log('\nNo structural problems found.\n');
}
