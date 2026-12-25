/**
 * Atomic masses and reduction valences.
 *
 * Atomic masses: IUPAC/CIAAW abridged standard atomic weights, conventional
 * single values. Audited cell by cell against the CIAAW table; see
 * data/sources.json `iupac-2021`, which records the one deviation
 * (iodine carries the full table's extra digit).
 *
 * Reduction valences: used to compute the degree of reduction (gamma), the
 * number of electron equivalents released on oxidation to the reference
 * state. Reference states are CO2, H2O, NH3 (nitrogen), SO4(2-) (sulfur),
 * HPO4(2-) (phosphorus) and the free cations for metals. The nitrogen
 * reference matters: see docs/theory/01-carbon-equivalence.md.
 */

export interface ElementData {
  /** Conventional standard atomic weight, g/mol. */
  readonly mass: number;
  /**
   * Electron equivalents per atom on oxidation to the reference state.
   * `null` means we deliberately refuse to guess: a formula containing this
   * element yields a gamma of `null` rather than a wrong number.
   */
  readonly valence: number | null;
}

export const ELEMENTS: Readonly<Record<string, ElementData>> = Object.freeze({
  // Organic backbone.
  C: { mass: 12.011, valence: 4 },
  H: { mass: 1.008, valence: 1 },
  O: { mass: 15.999, valence: -2 },
  // NH3 reference. With an NO3- reference this would be +5; we fix NH3
  // because it is the nitrogen source in essentially all defined media.
  N: { mass: 14.007, valence: -3 },
  // SO4(2-) reference.
  S: { mass: 32.06, valence: 6 },
  // HPO4(2-) reference.
  P: { mass: 30.974, valence: 5 },

  // Counterions that appear in carbon-source salts. A neutral formula such
  // as C2H3NaO2 carries Na written as a neutral atom, so oxidation to Na+
  // releases one electron: valence +1.
  Na: { mass: 22.990, valence: 1 },
  K: { mass: 39.098, valence: 1 },
  Li: { mass: 6.94, valence: 1 },
  Mg: { mass: 24.305, valence: 2 },
  Ca: { mass: 40.078, valence: 2 },
  Mn: { mass: 54.938, valence: 2 },
  Fe: { mass: 55.845, valence: null }, // +2 or +3; refuse to guess
  Zn: { mass: 65.38, valence: 2 },
  Cu: { mass: 63.546, valence: null }, // +1 or +2; refuse to guess
  Co: { mass: 58.933, valence: 2 },
  Ni: { mass: 58.693, valence: 2 },
  Cl: { mass: 35.45, valence: -1 },
  Br: { mass: 79.904, valence: -1 },
  // 126.90447(3) in the full CIAAW table; the abridged table gives 126.90.
  I: { mass: 126.904, valence: -1 },
  B: { mass: 10.81, valence: 3 },
  Mo: { mass: 95.95, valence: 6 },
  Se: { mass: 78.971, valence: 6 },
});

/** Elements tracked for limiting-nutrient analysis, in report order. */
export const MACRONUTRIENTS = ['C', 'N', 'P', 'S', 'K', 'Mg'] as const;
export type Macronutrient = (typeof MACRONUTRIENTS)[number];

export function isKnownElement(symbol: string): boolean {
  return Object.hasOwn(ELEMENTS, symbol);
}
