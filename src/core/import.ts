/**
 * Importing from open chemical and media databases.
 *
 * Two sources, with very different roles, decided by what each one is
 * actually good for rather than by what it offers.
 *
 * **MediaDive** (DSMZ) holds over 3000 published media under CC BY 4.0.
 * It is an import source: it has the recipes and does not compute carbon
 * totals, C:N or carbon equalisation, which is the layer this project adds.
 * Two hard limits, both detected rather than assumed:
 *   - Only about a fifth of its media are chemically defined. The rest are
 *     peptone and yeast extract, which have no formula and therefore no
 *     stoichiometry. The API flags them and so does this importer.
 *   - Its formula notation is fragment-based: `SO4.7H2O.Mg` for MgSO4·7H2O,
 *     `H3O4P.K` for KH2PO4. The `.` separates fragments, not just hydrates,
 *     and the water can sit in the middle. `normaliseFormula` converts it.
 *
 * **PubChem** is a cross-check, never a source of formulae. It collapses
 * hydration into a condensed formula: sodium acetate trihydrate comes back
 * as `C2H9NaO5`, which gives the right molar mass and the right degree of
 * reduction but reports zero waters of hydration. Importing that would
 * silently destroy the distinction this whole project exists to enforce.
 * So PubChem is used to verify a molar mass that was computed here, and to
 * carry an identifier, and for nothing else.
 */

import { parseFormula, molarMass, type ParsedFormula } from './formula.ts';

// --- Formula normalisation ----------------------------------------------

export class ImportError extends Error {}

/** Metal cations that replace a proton when they form a salt. */
const CATION_CHARGE: Readonly<Record<string, number>> = Object.freeze({
  Na: 1,
  K: 1,
  Li: 1,
  Mg: 2,
  Ca: 2,
});

/**
 * Hill order: with carbon present, C then H then the rest alphabetically;
 * with no carbon, everything alphabetically, hydrogen included.
 */
function hillOrder(symbols: readonly string[]): readonly string[] {
  const alphabetical = (a: string, b: string) => a.localeCompare(b);
  if (!symbols.includes('C')) return [...symbols].sort(alphabetical);
  return [
    'C',
    ...(symbols.includes('H') ? ['H'] : []),
    ...symbols.filter((s) => s !== 'C' && s !== 'H').sort(alphabetical),
  ];
}

export interface NormalisedFormula {
  /** A formula string this project's parser accepts. */
  readonly formula: string;
  /** Waters of hydration found. */
  readonly hydration: number;
  /** The input, for the record. */
  readonly source: string;
  /** What had to be reinterpreted, for review. */
  readonly notes: readonly string[];
  /**
   * A formula with the suspected excess hydrogen removed, when the fragment
   * sum looks like an acid written beside its own cation. NEVER applied
   * automatically: it is offered for a human to choose.
   */
  readonly alternative: string | null;
}

/**
 * Convert a MediaDive fragment formula into one this project can parse.
 *
 * `SO4.7H2O.Mg` becomes `MgO4S*7H2O`. The fragments are summed, the waters
 * are collected wherever they appear, and the result is re-emitted in Hill
 * order so the same compound always produces the same string.
 *
 * Re-emitting as a string rather than returning atom counts is deliberate:
 * the result goes back through the project's own parser, so there is still
 * exactly one piece of code that decides what a formula means.
 */
export function normaliseFormula(input: string): NormalisedFormula {
  const trimmed = input.trim();
  if (trimmed === '') throw new ImportError('Empty formula.');

  const notes: string[] = [];
  // MediaDive writes hydrates as "MgSO4 x 7 H2O" in names and "SO4.7H2O.Mg"
  // in formulae. Accept both separators.
  const segments = trimmed
    .replace(/\s+x\s+/gi, '.')
    .split('.')
    .map((segment) => segment.trim())
    .filter((segment) => segment !== '');

  if (segments.length > 1) {
    notes.push(
      `Rewritten from ${segments.length} fragments ("${trimmed}"), which ` +
        `this project's parser does not accept directly.`,
    );
  }

  const atoms: Record<string, number> = {};
  let hydration = 0;
  /**
   * Charge contributed by fragments that are a bare metal cation and
   * nothing else. Only those indicate the acid-beside-its-cation notation:
   * a fragment like `C6H5Na3O7` already has its sodiums in place.
   */
  let bareCationCharge = 0;

  for (const segment of segments) {
    const water = /^(\d*)\s*H2O$/i.exec(segment);
    if (water !== null) {
      hydration += water[1] === '' ? 1 : Number(water[1]);
      continue;
    }

    // A leading count multiplies the whole fragment: "2KCl".
    const lead = /^(\d+)(?=[A-Z])/.exec(segment);
    const multiplier = lead === null ? 1 : Number(lead[1]);
    const body = lead === null ? segment : segment.slice(lead[0].length);

    let parsed: ParsedFormula;
    try {
      parsed = parseFormula(body);
    } catch (error) {
      throw new ImportError(
        `Cannot read the fragment "${segment}" of "${trimmed}": ` +
          `${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (parsed.charge !== 0) {
      notes.push(
        `Fragment "${segment}" carries a charge, which was dropped: the ` +
          `assembled compound is written as neutral.`,
      );
    }
    const symbols = Object.keys(parsed.atoms);
    if (symbols.length === 1 && CATION_CHARGE[symbols[0]] !== undefined) {
      bareCationCharge +=
        CATION_CHARGE[symbols[0]] * parsed.atoms[symbols[0]] * multiplier;
    }

    for (const [symbol, count] of Object.entries(parsed.atoms)) {
      atoms[symbol] = (atoms[symbol] ?? 0) + count * multiplier;
    }
  }

  if (Object.keys(atoms).length === 0) {
    throw new ImportError(
      `"${trimmed}" is water of hydration and nothing else.`,
    );
  }

  const write = (counts: Record<string, number>): string => {
    const body = hillOrder(Object.keys(counts))
      .filter((symbol) => counts[symbol] > 0)
      .map((symbol) => `${symbol}${counts[symbol] === 1 ? '' : counts[symbol]}`)
      .join('');
    return hydration === 0 ? body : `${body}*${hydration}H2O`;
  };

  // MediaDive writes a salt as the parent acid beside its cation:
  // `H3O4P.K` for KH2PO4, which sums to KH3PO4 -- one hydrogen too many,
  // because the potassium replaced a proton rather than joining it.
  //
  // The excess equals the total cation charge. The corrected formula is
  // computed and offered, never substituted: a formula is the one thing in
  // this project that is never guessed, and a caller who adopts the
  // alternative has made that choice explicitly.
  let alternative: string | null = null;
  if (
    segments.length > 1 &&
    bareCationCharge > 0 &&
    (atoms.H ?? 0) >= bareCationCharge
  ) {
    const cationCharge = bareCationCharge;
    alternative = write({ ...atoms, H: (atoms.H ?? 0) - cationCharge });
    notes.push(
      `The fragments sum to ${(atoms.H ?? 0)} hydrogen, but the compound ` +
        `carries ${cationCharge} unit${cationCharge === 1 ? '' : 's'} of ` +
        `cation charge. MediaDive writes a salt as the parent acid beside ` +
        `its cation, so the sum over-counts hydrogen by the charge: the ` +
        `cation replaced a proton rather than joining it. The corrected ` +
        `formula is almost certainly "${alternative}". It is NOT applied ` +
        `here; check it against the compound's molar mass and choose.`,
    );
  }

  return Object.freeze({
    formula: write(atoms),
    hydration,
    source: trimmed,
    notes: Object.freeze(notes),
    alternative,
  });
}

// --- MediaDive -----------------------------------------------------------

/** The shape of a MediaDive `/rest/medium/{id}` response, as far as used. */
export interface MediaDiveMedium {
  readonly medium?: {
    readonly id?: number;
    readonly name?: string;
    readonly complex_medium?: string | number;
    readonly min_pH?: number | null;
    readonly max_pH?: number | null;
    readonly link?: string;
  };
  readonly solutions?: readonly {
    readonly name?: string;
    readonly volume?: number;
    readonly recipe?: readonly {
      readonly compound?: string;
      readonly compound_id?: number;
      readonly amount?: number;
      readonly unit?: string;
      readonly g_l?: number | null;
      readonly optional?: number;
    }[];
  }[];
}

export interface ImportedIngredient {
  readonly name: string;
  /** MediaDive compound id, for fetching the formula. */
  readonly compoundId: number | null;
  readonly gPerL: number | null;
  readonly optional: boolean;
  /** True when MediaDive itself marks it as a complex (undefined) compound. */
  readonly complex: boolean;
}

export interface ImportedMedium {
  readonly id: number | null;
  readonly name: string;
  /** False when the medium contains peptone, extracts or other undefined material. */
  readonly defined: boolean;
  readonly ingredients: readonly ImportedIngredient[];
  readonly pH: { readonly min: number | null; readonly max: number | null };
  readonly attribution: string;
  readonly warnings: readonly string[];
}

/** Names MediaDive uses for materials with no chemical formula. */
const COMPLEX_MARKERS = [
  'peptone',
  'extract',
  'tryptone',
  'agar',
  'casein',
  'digest',
  'broth',
  'serum',
  'blood',
  'hydrolysate',
  'water',
  'rumen',
  'milk',
  'infusion',
];

function looksComplex(name: string): boolean {
  const lower = name.toLowerCase();
  return COMPLEX_MARKERS.some((marker) => lower.includes(marker));
}

/**
 * Read a MediaDive medium record into a form this project can work with.
 *
 * Refuses nothing outright: a complex medium is imported with `defined`
 * false and every undefined ingredient flagged, because knowing *which*
 * part of a medium cannot be analysed is more useful than a refusal.
 */
export function importMediaDiveMedium(
  payload: MediaDiveMedium | { readonly data?: MediaDiveMedium },
): ImportedMedium {
  const data =
    'data' in payload && payload.data !== undefined
      ? payload.data
      : (payload as MediaDiveMedium);

  const medium = data.medium;
  if (medium === undefined) {
    throw new ImportError(
      'No `medium` object in the payload. Paste the JSON from ' +
        'https://mediadive.dsmz.de/rest/medium/{id}, including the ' +
        '`data` wrapper if it is there.',
    );
  }

  const warnings: string[] = [];
  const ingredients: ImportedIngredient[] = [];

  for (const solution of data.solutions ?? []) {
    for (const row of solution.recipe ?? []) {
      const name = row.compound ?? 'unnamed';
      const complex = looksComplex(name);
      ingredients.push(
        Object.freeze({
          name,
          compoundId: row.compound_id ?? null,
          gPerL: row.g_l ?? null,
          optional: row.optional === 1,
          complex,
        }),
      );
    }
  }

  if (ingredients.length === 0) {
    throw new ImportError(
      'The payload contains no recipe rows. Check that it is a ' +
        '/rest/medium/{id} response rather than a list of media.',
    );
  }

  // MediaDive's own flag, and our own reading of the ingredient names. They
  // usually agree; when they do not, say so rather than pick one.
  const flaggedComplex =
    medium.complex_medium === 'yes' || medium.complex_medium === 1;
  const undefinedNames = ingredients.filter((i) => i.complex);

  if (flaggedComplex) {
    warnings.push(
      `MediaDive marks this medium as complex. Carbon totals, C:N and ` +
        `osmolality cannot be computed for it: ingredients such as ` +
        `${undefinedNames
          .slice(0, 3)
          .map((i) => i.name)
          .join(', ')} have no chemical formula, so the elemental budget is ` +
        `unknowable rather than merely unknown.`,
    );
  } else if (undefinedNames.length > 0) {
    warnings.push(
      `MediaDive does not mark this medium as complex, but ` +
        `${undefinedNames.length} ingredient` +
        `${undefinedNames.length === 1 ? '' : 's'} ` +
        `(${undefinedNames.map((i) => i.name).join(', ')}) ` +
        `look${undefinedNames.length === 1 ? 's' : ''} undefined. ` +
        `Analyze the rest and treat any total as a lower bound.`,
    );
  }

  const missingMass = ingredients.filter(
    (i) => !i.complex && (i.gPerL === null || i.gPerL === 0),
  );
  if (missingMass.length > 0) {
    warnings.push(
      `${missingMass.length} ingredient` +
        `${missingMass.length === 1 ? ' has' : 's have'} no g/L figure ` +
        `(${missingMass.map((i) => i.name).join(', ')}) and cannot be ` +
        `included in any total.`,
    );
  }

  const optional = ingredients.filter((i) => i.optional);
  if (optional.length > 0) {
    warnings.push(
      `${optional.length} ingredient` +
        `${optional.length === 1 ? ' is' : 's are'} marked optional ` +
        `(${optional.map((i) => i.name).join(', ')}). Decide whether each is ` +
        `in your version of the medium before computing anything from it.`,
    );
  }

  return Object.freeze({
    id: medium.id ?? null,
    name: medium.name ?? 'unnamed medium',
    defined: !flaggedComplex && undefinedNames.length === 0,
    ingredients: Object.freeze(ingredients),
    pH: { min: medium.min_pH ?? null, max: medium.max_pH ?? null },
    attribution:
      `Medium ${medium.id ?? '?'} "${medium.name ?? 'unnamed'}" from ` +
      `MediaDive (DSMZ), licensed CC BY 4.0. ` +
      `${medium.link ?? 'https://mediadive.dsmz.de/'}`,
    warnings: Object.freeze(warnings),
  });
}

// --- Cross-checking a molar mass ----------------------------------------

export interface MassCheck {
  readonly agrees: boolean;
  readonly computed: number;
  readonly reported: number;
  /** Relative difference, as a fraction. */
  readonly relativeDifference: number;
  readonly verdict: string;
}

/**
 * Compare a molar mass computed here against one reported elsewhere.
 *
 * Used both for MediaDive's `mass` field and for PubChem's
 * `MolecularWeight`. A disagreement is informative in both directions: a
 * large one means the formula was read differently, and a small one usually
 * means the other source uses an older atomic weight table, which is worth
 * knowing but is not an error.
 *
 * The 0.1% threshold is chosen so that atomic-weight revisions pass and a
 * missing water of hydration (5% for a monohydrate of a small salt, 66% for
 * sodium acetate trihydrate) does not.
 */
export function checkMolarMass(
  formula: string,
  reported: number,
  tolerance = 0.001,
): MassCheck {
  const computed = molarMass(parseFormula(formula));
  const difference = Math.abs(computed - reported) / reported;
  const agrees = difference <= tolerance;

  let verdict: string;
  if (agrees && difference < 1e-5) {
    verdict = `Exact agreement: ${computed.toFixed(4)} g/mol.`;
  } else if (agrees) {
    verdict =
      `Agrees to ${(difference * 100).toFixed(3)}%: ${computed.toFixed(4)} ` +
      `computed against ${reported} reported. A difference this small is ` +
      `an atomic-weight table revision, not a disagreement about the ` +
      `compound.`;
  } else {
    const ratio = reported / computed;
    verdict =
      `DISAGREES by ${(difference * 100).toFixed(2)}%: ${computed.toFixed(4)} ` +
      `computed against ${reported} reported (ratio ${ratio.toFixed(4)}). ` +
      `Check the hydration state first: that is what a difference of this ` +
      `size usually is.`;
  }

  return Object.freeze({
    agrees,
    computed,
    reported,
    relativeDifference: difference,
    verdict,
  });
}

// --- PubChem -------------------------------------------------------------

export interface PubChemProperties {
  readonly CID?: number;
  readonly MolecularFormula?: string;
  readonly MolecularWeight?: string | number;
  readonly Title?: string;
}

export interface PubChemCheck {
  readonly cid: number | null;
  readonly mass: MassCheck | null;
  /** True when PubChem's formula has lost the hydration this project records. */
  readonly hydrationCollapsed: boolean;
  readonly warnings: readonly string[];
  /** Safe to adopt as an identifier. Never the formula. */
  readonly identifier: string | null;
}

/**
 * Check a local compound against a PubChem property record.
 *
 * Returns what may be adopted — the CID, as an identifier — and what may
 * not. Nothing here returns a formula: `hydrationCollapsed` exists to make
 * the reason explicit rather than to let a caller decide it does not matter.
 */
export function checkAgainstPubChem(
  localFormula: string,
  properties: PubChemProperties,
): PubChemCheck {
  const warnings: string[] = [];
  const local = parseFormula(localFormula);

  const reportedMass =
    properties.MolecularWeight === undefined
      ? null
      : Number(properties.MolecularWeight);
  const mass =
    reportedMass === null || !Number.isFinite(reportedMass)
      ? null
      : checkMolarMass(localFormula, reportedMass);

  let hydrationCollapsed = false;
  if (properties.MolecularFormula !== undefined && local.hydration > 0) {
    // PubChem writes hydrates condensed: C2H3NaO2*3H2O becomes C2H9NaO5.
    // Its mass is right and its hydration count is gone.
    hydrationCollapsed = !/[*.\u00b7]/.test(properties.MolecularFormula);
    if (hydrationCollapsed) {
      warnings.push(
        `PubChem reports "${properties.MolecularFormula}" where this ` +
          `project records "${localFormula}". The molar masses agree, ` +
          `because condensing the water changes nothing about the mass, but ` +
          `PubChem's string carries no hydration state. Adopting it would ` +
          `silence the hydrate warning and make the anhydrous molar mass ` +
          `wrong. Use PubChem for the identifier and the mass check only.`,
      );
    }
  }

  if (mass !== null && !mass.agrees) {
    warnings.push(`Molar mass: ${mass.verdict}`);
  }

  return Object.freeze({
    cid: properties.CID ?? null,
    mass,
    hydrationCollapsed,
    warnings: Object.freeze(warnings),
    identifier:
      properties.CID === undefined ? null : `PubChem CID ${properties.CID}`,
  });
}
