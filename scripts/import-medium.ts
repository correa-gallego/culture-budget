/**
 * Read a medium from MediaDive, from the command line.
 *
 *     node scripts/import-medium.ts 1
 *     node scripts/import-medium.ts 514 --json
 *
 * This exists because MediaDive cannot be reached from the browser and
 * that is not a defect in this project. Its REST API answers 200 with
 * JSON to anyone who asks, but it sends no `access-control-allow-origin`
 * header, so a browser refuses to hand the response to the page that
 * asked for it. Measured rather than assumed, in a real browser, in
 * December 2026: the fetch fails with `TypeError: Failed to fetch`
 * while the same request from `curl` returns the medium. Nothing a
 * static page can do changes that; the decision is the server's.
 *
 * Node applies no such rule, so the door MediaDive does leave open is
 * this one. The Lookup page keeps a paste box for the same reason, and
 * says so.
 *
 * MediaDive is published by the DSMZ under CC BY 4.0, and the
 * attribution travels with every medium read here.
 */

import {
  importMediaDiveMedium,
  normaliseFormula,
  type ImportedMedium,
} from '../src/core/import.ts';
import { buildCompound, type Compound } from '../src/core/compound.ts';
import { biomass, loadLibrary } from '../src/core/library.ts';
import { analyseLimiting } from '../src/core/limiting.ts';
import type { MediumComponent } from '../src/core/limiting.ts';

const BASE = 'https://mediadive.dsmz.de/rest';

const [, , id, ...flags] = process.argv;
const wantsJson = flags.includes('--json');

if (id === undefined || !/^\d+$/.test(id)) {
  process.stderr.write(
    'Give a MediaDive medium id, as in: node scripts/import-medium.ts 1\n' +
      'Add --json to print the imported record instead of the summary.\n',
  );
  process.exit(2);
}

async function read(mediumId: string): Promise<ImportedMedium> {
  const response = await fetch(`${BASE}/medium/${mediumId}`, {
    headers: {
      // Say who is asking. Nothing about the user is sent.
      'user-agent': 'culture-budget (open-source teaching tool)',
      accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? `MediaDive has no medium ${mediumId}.`
        : `MediaDive answered ${response.status}.`,
    );
  }
  return importMediaDiveMedium(await response.json());
}

/**
 * Turn an imported ingredient into something the engine can weigh.
 *
 * Two routes, in order, and the order matters.
 *
 * First, an exact match on a compound in this library, by name or id.
 * That is the better outcome because a library compound carries sourced
 * properties the formula cannot give: a pKa, a solubility, a density.
 * The match is deliberately strict. A fuzzy one that quietly picked the
 * anhydrous salt for a hydrate would put an error of between 5% and 105%
 * into a recipe, depending on the hydrate, and look like a success. The
 * range is the hydrate table in docs/theory/01-carbon-equivalence.md: the
 * mildest case is maltose monohydrate and the worst is magnesium sulfate
 * heptahydrate.
 *
 * Second, and this is what makes the import useful at all, the
 * ingredient's own name read as a formula. MediaDive names most of its
 * ingredients by formula, not in words: `MgSO4`, `Na2HPO4`,
 * `MgSO4 x 7 H2O`. None of those matches a library name, so a
 * name-only import recognized almost nothing. Read as formulae they are
 * exactly what the elemental budget needs, and everything that follows
 * from a formula follows from them, hydration included and distinct.
 *
 * What is NOT done is guessing. A name that is not a formula and not in
 * the library stays unmatched and is reported.
 */
function resolve(
  name: string,
): { readonly compound: Compound; readonly from: 'library' | 'formula' } | null {
  const wanted = name.trim().toLowerCase();
  for (const candidate of loadLibrary().compounds.values()) {
    if (
      candidate.spec.name.toLowerCase() === wanted ||
      candidate.spec.id === wanted.replace(/\s+/g, '-')
    ) {
      return { compound: candidate, from: 'library' };
    }
  }
  try {
    const normalised = normaliseFormula(name);
    const built = buildCompound({
      id: `imported-${name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}`,
      name,
      formula: normalised.formula,
    });
    // A formula with no recognizable element is a name, not a formula.
    if (built.molarMass <= 0 || !Number.isFinite(built.molarMass)) return null;
    return { compound: built, from: 'formula' };
  } catch {
    return null;
  }
}

const medium = await read(id);

if (wantsJson) {
  process.stdout.write(`${JSON.stringify(medium, null, 2)}\n`);
} else {
  const matched: MediumComponent[] = [];
  const unmatched: string[] = [];

  process.stdout.write(`\n  ${medium.name}\n`);
  process.stdout.write(
    `  ${medium.ingredients.length} ingredients, ` +
      `${medium.defined ? 'all defined' : 'some undefined'}\n\n`,
  );

  for (const ingredient of medium.ingredients) {
    const found = ingredient.complex ? null : resolve(ingredient.name);
    const mark = ingredient.complex
      ? 'complex'
      : found === null
        ? 'unknown'
        : found.from === 'library'
          ? 'library'
          : 'formula';
    process.stdout.write(
      `  ${mark.padEnd(8)} ${ingredient.name.slice(0, 40).padEnd(42)}` +
        `${(ingredient.gPerL === null ? '' : `${ingredient.gPerL} g/L`).padEnd(14)}` +
        `${found === null ? '' : `${found.compound.molarMass.toFixed(2)} g/mol`}\n`,
    );
    if (found === null) {
      if (!ingredient.complex) unmatched.push(ingredient.name);
      continue;
    }
    if (ingredient.gPerL !== null) {
      matched.push({
        compound: found.compound,
        mmolPerL: (ingredient.gPerL * 1000) / found.compound.molarMass,
      });
    }
  }

  process.stdout.write('\n');
  if (!medium.defined) {
    process.stdout.write(
      '  This medium contains undefined material, so no elemental budget\n' +
        '  can be built from it. Which part is undefined is above.\n\n',
    );
  } else if (unmatched.length > 0) {
    process.stdout.write(
      `  ${unmatched.length} ingredient${unmatched.length === 1 ? '' : 's'} ` +
        `not in this library, so the budget below is incomplete:\n` +
        `  ${unmatched.join(', ')}\n\n`,
    );
  }

  if (matched.length > 0) {
    const analysis = analyseLimiting(matched, biomass('generic-bacterium'), 0.5);
    process.stdout.write(
      `  Of what is recognized: ${analysis.limiting ?? 'nothing'} runs out ` +
        `first, at ${
          analysis.maxBiomassGPerL === null
            ? '--'
            : `${analysis.maxBiomassGPerL.toFixed(3)} g dry weight per liter`
        }.\n`,
    );
    process.stdout.write(
      '  Treat that as a lower bound: anything unmatched above is missing\n' +
        '  from the budget and could be the real limit.\n',
    );
  }

  for (const warning of medium.warnings) {
    process.stdout.write(`\n  ${warning}\n`);
  }
  process.stdout.write(`\n  ${medium.attribution}\n\n`);
}
