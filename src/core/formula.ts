/**
 * Chemical formula parsing, molar mass and degree of reduction.
 *
 * Supports:
 *   C6H12O6              simple formulae
 *   (NH4)2SO4            nested groups
 *   C2H3NaO2*3H2O        hydrates, with `*`, `.` or the middle dot
 *   C2H3O2-              a trailing charge: `-`, `+`, `2-`, `3+`
 *
 * Everything downstream (molar mass, carbon content, gamma, osmolality) is
 * derived from this parse. Nothing is hand-entered, so a typo in a formula
 * surfaces as an implausible molar mass rather than as a silent error.
 */

import { ELEMENTS } from './elements.ts';

export interface ParsedFormula {
  /** Atom counts per formula unit, hydration water included. */
  readonly atoms: Readonly<Record<string, number>>;
  /** Net charge of the species; 0 for a neutral salt or molecule. */
  readonly charge: number;
  /** Molecules of water of hydration per formula unit. */
  readonly hydration: number;
  /** The formula as given. */
  readonly input: string;
}

export class FormulaError extends Error {}

const HYDRATE_SEPARATORS = /[*.\u00b7\u2022]/;

/** Parse a formula string into atom counts, charge and hydration. */
export function parseFormula(input: string): ParsedFormula {
  const trimmed = input.trim();
  if (trimmed === '') throw new FormulaError('Empty formula.');

  // Split off hydration water: "C2H3NaO2*3H2O" -> anhydrous + 3 H2O.
  const parts = trimmed.split(HYDRATE_SEPARATORS);
  let hydration = 0;
  const atoms: Record<string, number> = {};
  let charge = 0;

  for (const [index, rawPart] of parts.entries()) {
    const part = rawPart.trim();
    if (part === '') throw new FormulaError(`Empty segment in "${input}".`);

    if (index > 0) {
      // Trailing segments must be water, optionally with a leading count.
      const match = /^(\d*)\s*H2O$/i.exec(part);
      if (match === null) {
        throw new FormulaError(
          `Only water is supported after a hydrate separator; got "${part}".`,
        );
      }
      const count = match[1] === '' ? 1 : Number(match[1]);
      hydration += count;
      addAtoms(atoms, { H: 2 * count, O: count });
      continue;
    }

    const { body, charge: parsedCharge } = splitCharge(part);
    charge += parsedCharge;
    addAtoms(atoms, parseBody(body, input));
  }

  return Object.freeze({
    atoms: Object.freeze(atoms),
    charge,
    hydration,
    input: trimmed,
  });
}

/**
 * Split a trailing charge from the formula body.
 *
 * The notation is genuinely ambiguous: in `C2H3O2-` the 2 belongs to the
 * oxygens and the charge is -1, while in `HPO4 2-` the 2 is the charge. The
 * rule here is that a charge magnitude counts only when a space or a caret
 * separates it from the formula; a bare sign means a magnitude of one.
 */
function splitCharge(part: string): { body: string; charge: number } {
  const signMatch = /([+-])$/.exec(part);
  if (signMatch === null) return { body: part, charge: 0 };

  const sign = signMatch[1] === '-' ? -1 : 1;
  const withoutSign = part.slice(0, -1);

  const magnitudeMatch = /[\s^](\d+)$/.exec(withoutSign);
  if (magnitudeMatch !== null) {
    return {
      body: withoutSign.slice(0, magnitudeMatch.index),
      charge: sign * Number(magnitudeMatch[1]),
    };
  }
  return { body: withoutSign, charge: sign };
}

function parseBody(body: string, original: string): Record<string, number> {
  const tokens = body.matchAll(
    /(?<open>\()|(?<close>\)(?<closeCount>\d*))|(?<element>[A-Z][a-z]?)(?<count>\d*)|(?<bad>.)/g,
  );

  // A stack of scopes; index 0 is the outermost.
  const stack: Record<string, number>[] = [{}];

  for (const token of tokens) {
    const g = token.groups!;
    if (g.bad !== undefined) {
      throw new FormulaError(
        `Unexpected character "${g.bad}" in "${original}".`,
      );
    }
    if (g.open !== undefined) {
      stack.push({});
      continue;
    }
    if (g.close !== undefined) {
      const group = stack.pop();
      if (group === undefined || stack.length === 0) {
        throw new FormulaError(`Unbalanced parentheses in "${original}".`);
      }
      const multiplier = g.closeCount === '' ? 1 : Number(g.closeCount);
      addAtoms(stack.at(-1)!, group, multiplier);
      continue;
    }
    const symbol = g.element!;
    if (!Object.hasOwn(ELEMENTS, symbol)) {
      throw new FormulaError(`Unknown element "${symbol}" in "${original}".`);
    }
    const count = g.count === '' ? 1 : Number(g.count);
    addAtoms(stack.at(-1)!, { [symbol]: count });
  }

  if (stack.length !== 1) {
    throw new FormulaError(`Unbalanced parentheses in "${original}".`);
  }
  const result = stack[0];
  if (Object.keys(result).length === 0) {
    throw new FormulaError(`No atoms found in "${original}".`);
  }
  return result;
}

function addAtoms(
  target: Record<string, number>,
  source: Record<string, number>,
  multiplier = 1,
): void {
  for (const [symbol, count] of Object.entries(source)) {
    target[symbol] = (target[symbol] ?? 0) + count * multiplier;
  }
}

/** Molar mass in g/mol, hydration water included. */
export function molarMass(formula: ParsedFormula): number {
  let total = 0;
  for (const [symbol, count] of Object.entries(formula.atoms)) {
    total += ELEMENTS[symbol].mass * count;
  }
  return total;
}

/** Carbon atoms per formula unit. */
export function carbonCount(formula: ParsedFormula): number {
  return formula.atoms.C ?? 0;
}

/** Mass fraction of carbon, g C per g of compound as weighed. */
export function carbonMassFraction(formula: ParsedFormula): number {
  const mass = molarMass(formula);
  if (mass === 0) return 0;
  return (carbonCount(formula) * ELEMENTS.C.mass) / mass;
}

/**
 * Total degree of reduction: electron equivalents released per formula unit
 * on oxidation to CO2, H2O and NH3.
 *
 * Returns `null` when the formula contains an element whose oxidation state
 * is ambiguous (Fe, Cu), rather than guessing.
 *
 * Water of hydration contributes zero (2(+1) + 1(-2) = 0), so gamma is
 * invariant to hydration state. This is asserted in the tests.
 */
export function degreeOfReductionTotal(formula: ParsedFormula): number | null {
  let total = 0;
  for (const [symbol, count] of Object.entries(formula.atoms)) {
    const valence = ELEMENTS[symbol].valence;
    if (valence === null) return null;
    total += valence * count;
  }
  // An anion carries extra electrons, so oxidising it releases more: the
  // charge is subtracted. Acetate C2H3O2- gives 8 + 3 - 4 - (-1) = 8.
  return total - formula.charge;
}

/**
 * Degree of reduction per carbon (gamma). 4.00 for glucose and acetate,
 * 4.67 for glycerol, 6.00 for ethanol.
 *
 * Returns `null` for ambiguous formulae and for compounds without carbon.
 */
export function degreeOfReduction(formula: ParsedFormula): number | null {
  const carbons = carbonCount(formula);
  if (carbons === 0) return null;
  const total = degreeOfReductionTotal(formula);
  if (total === null) return null;
  return total / carbons;
}

/**
 * Number of dissolved particles per formula unit, for osmolality.
 *
 * Strong-electrolyte approximation: each alkali or alkaline-earth
 * counterion dissociates, and covalent compounds give one particle. This
 * is an upper bound on osmolality; see docs/theory/05-osmolality.md for
 * the caveat about activity coefficients.
 *
 * Counting the anions is the part that needs care, and an earlier version
 * of this function got it wrong. It added exactly one particle for "the
 * anion", which is right when a single polyatomic anion carries the whole
 * charge (sulfate, phosphate, citrate) and wrong whenever a divalent
 * cation is balanced by two monovalent ones. CaCl2 came back as two
 * particles rather than three, a third low, and CaCl2 and MgCl2 are in
 * most defined media.
 *
 * The charge alone cannot settle it: a balancing charge of -2 is one
 * sulfate or two chlorides, and the formula does not say which. So the
 * monovalent anions that actually pair with calcium and magnesium are
 * identified by their atoms, the same way the cations are, and everything
 * else keeps the single-anion assumption.
 *
 * What is still approximate: any other polyatomic monovalent anion in a
 * salt of a divalent cation, calcium formate or magnesium acetate for
 * instance, is counted as one anion rather than two. Those are rare in
 * media and the error, when it happens, is in the same direction as
 * before and is stated here rather than hidden.
 */
export function particleCount(formula: ParsedFormula): number {
  let counterions = 0;
  for (const symbol of ['Na', 'K', 'Li', 'Mg', 'Ca'] as const) {
    counterions += formula.atoms[symbol] ?? 0;
  }
  counterions += ammoniumCount(formula);
  if (counterions === 0) return 1;
  return counterions + anionCount(formula);
}

/**
 * Ammonium ions per formula unit.
 *
 * Ammonium is not an alkali metal and was left out of the counterion
 * list, which made ammonium chloride a non-electrolyte worth one
 * particle instead of two, and ammonium sulfate worth one instead of
 * three. Both are in most defined media and both are in this library, so
 * the error reached a reported osmolality every time either was used.
 *
 * It is left out of the cation list proper because it cannot be read off
 * an atom count as reliably as sodium can: N and H appear together in
 * every amino acid. The test used here is narrow on purpose. No carbon,
 * because that is what separates an ammonium salt from an amine or an
 * amino acid; and at least four hydrogens for every nitrogen, because
 * that is what separates ammonium from ammonia.
 *
 * What it still misses, stated rather than hidden: ammonium nitrate,
 * where half the nitrogen is in the anion and the hydrogen count no
 * longer reaches four per nitrogen, and ammonium salts of organic acids
 * such as ammonium acetate, which carry carbon. Both come back one
 * particle low. Neither is common as a defined-medium component, and
 * guessing at them from atom counts would misread glycine.
 */
function ammoniumCount(formula: ParsedFormula): number {
  if ((formula.atoms['C'] ?? 0) > 0) return 0;
  const nitrogen = formula.atoms['N'] ?? 0;
  if (nitrogen === 0) return 0;
  const hydrogen =
    (formula.atoms['H'] ?? 0) - 2 * formula.hydration;
  return hydrogen >= 4 * nitrogen ? nitrogen : 0;
}

/** Halogens, each of which is its own singly charged anion in a salt. */
const HALIDES = ['F', 'Cl', 'Br', 'I'] as const;

/**
 * How many anions the formula releases, where that can be read from the
 * atoms themselves. Defaults to one, the single polyatomic anion.
 */
function anionCount(formula: ParsedFormula): number {
  // What is left once the cations and the water of hydration are removed.
  const rest: Record<string, number> = { ...formula.atoms };
  for (const symbol of ['Na', 'K', 'Li', 'Mg', 'Ca'] as const) {
    delete rest[symbol];
  }
  // Whatever went into ammonium leaves with it, or the sulfate of
  // ammonium sulfate would be read as leftover hydrogen too.
  const ammonium = ammoniumCount(formula);
  if (ammonium > 0) {
    rest['N'] = (rest['N'] ?? 0) - ammonium;
    rest['H'] = (rest['H'] ?? 0) - 4 * ammonium;
  }
  if (formula.hydration > 0) {
    rest['H'] = (rest['H'] ?? 0) - 2 * formula.hydration;
    rest['O'] = (rest['O'] ?? 0) - formula.hydration;
  }
  for (const symbol of Object.keys(rest)) {
    if (rest[symbol] === 0 || Number.isNaN(rest[symbol])) delete rest[symbol];
  }
  const symbols = Object.keys(rest);
  if (symbols.length === 0) return 1;

  // Halides: every atom is an ion of its own.
  if (symbols.every((s) => (HALIDES as readonly string[]).includes(s))) {
    return symbols.reduce((total, s) => total + rest[s], 0);
  }
  // Nitrate, the other monovalent anion that pairs with calcium and
  // magnesium in media: N and O in exactly the ratio 1 to 3.
  if (
    symbols.length === 2 &&
    rest['N'] !== undefined &&
    rest['O'] === 3 * rest['N']
  ) {
    return rest['N'];
  }
  return 1;
}

/** Cations this module treats as fully dissociating. */
const STRONG_CATIONS: Readonly<Record<string, number>> = Object.freeze({
  Na: 1,
  K: 1,
  Li: 1,
  Mg: 2,
  Ca: 2,
});

export interface IonBreakdown {
  /** One entry per distinct cation: its symbol, charge and count per unit. */
  readonly cations: readonly {
    readonly symbol: string;
    readonly charge: number;
    readonly count: number;
  }[];
  /**
   * Charge of the counter-anion, deduced from electroneutrality. Zero when
   * the compound releases no strong cation.
   */
  readonly anionCharge: number;
  /** True when the formula releases no ions by this rule. */
  readonly isNonElectrolyte: boolean;
}

/**
 * Ions released on dissolution, by the strong-electrolyte rule.
 *
 * The anion's charge is not read from the formula; it is deduced from the
 * cations by electroneutrality. Writing `Na2HPO4` tells you there are two
 * sodiums, and that is enough: the remainder must carry -2, so it is
 * HPO4(2-). This avoids having to parse which hydrogens are acidic.
 *
 * A weak acid written as the free acid (acetic acid, citric acid) releases
 * no strong cation and comes back as a non-electrolyte. That is correct for
 * the neutral molecule and wrong for the solution at pH 7, where it is
 * mostly ionised. Resolving that needs a pH and a pKa, which is why
 * `ionicStrength` in solution.ts takes both and this function does not.
 */
export function ionBreakdown(formula: ParsedFormula): IonBreakdown {
  const cations: { symbol: string; charge: number; count: number }[] = [];
  let cationCharge = 0;
  for (const [symbol, charge] of Object.entries(STRONG_CATIONS)) {
    const count = formula.atoms[symbol] ?? 0;
    if (count === 0) continue;
    cations.push({ symbol, charge, count });
    cationCharge += charge * count;
  }
  return Object.freeze({
    cations: Object.freeze(cations),
    // Neutral salt: the anion balances the cations. A formula given as a
    // bare ion carries its own charge, which is used directly.
    anionCharge:
      formula.charge !== 0 ? formula.charge : cationCharge === 0 ? 0 : -cationCharge,
    isNonElectrolyte: cationCharge === 0 && formula.charge === 0,
  });
}
