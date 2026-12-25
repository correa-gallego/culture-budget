/**
 * Anything that is not in the library.
 *
 * Every other page works from the thirty-eight compounds this project
 * carries, each with a source for every stored property. That is the
 * right default and it is also a ceiling: a medium with a compound
 * nobody here thought of cannot be analyzed at all.
 *
 * This page lifts the ceiling without pretending the ceiling was
 * arbitrary. Everything that follows from a chemical formula is
 * computed for any compound, because it is arithmetic: molar mass,
 * carbon content, degree of reduction, dissolved particles. Everything
 * that does not follow from a formula is reported as absent, because it
 * is absent: no pKa, no solubility, no density, no source.
 *
 * It is also the one page that talks to the internet, and it says so.
 * The others promise that nothing you type leaves the machine. A lookup
 * cannot keep that promise, so this page breaks it openly rather than
 * quietly.
 */

import {
  anhydrousMolarMass,
  buildCompound,
  type Compound,
  type CompoundSpec,
} from '../core/compound.ts';
import { parseFormula, particleCount } from '../core/formula.ts';
import {
  checkAgainstPubChem,
  importMediaDiveMedium,
  normaliseFormula,
  type ImportedMedium,
  type PubChemCheck,
} from '../core/import.ts';
import { osmolality } from '../core/solution.ts';
import {
  byId,
  el,
  formula as formulaElement,
  noteList,
  numberField,
  provenanceBlock,
  replace,
  sig,
} from './dom.ts';

const PUBCHEM = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound';
const PROPERTIES = 'MolecularFormula,MolecularWeight,Title';

interface Looked {
  readonly title: string;
  readonly cid: number | null;
  readonly reportedFormula: string;
  readonly reportedMass: number | null;
}

/**
 * Ask PubChem for one compound.
 *
 * By CID when the box holds digits, by name otherwise. PubChem serves
 * `access-control-allow-origin: *`, so a static page can call it; this
 * was measured rather than assumed, and MediaDive was measured too and
 * does not, which is why the medium below is pasted instead.
 */
async function lookUp(query: string): Promise<Looked> {
  const route = /^\d+$/.test(query.trim())
    ? `cid/${encodeURIComponent(query.trim())}`
    : `name/${encodeURIComponent(query.trim())}`;
  const response = await fetch(`${PUBCHEM}/${route}/property/${PROPERTIES}/JSON`);
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? `PubChem has nothing under "${query}". Try the exact name, or a CID.`
        : `PubChem answered ${response.status}.`,
    );
  }
  const payload: unknown = await response.json();
  const first = (
    payload as {
      PropertyTable?: {
        Properties?: readonly {
          CID?: number;
          MolecularFormula?: string;
          MolecularWeight?: string;
          Title?: string;
        }[];
      };
    }
  ).PropertyTable?.Properties?.[0];
  if (first === undefined || first.MolecularFormula === undefined) {
    throw new Error('PubChem answered, but with no formula in the record.');
  }
  return {
    title: first.Title ?? query,
    cid: first.CID ?? null,
    reportedFormula: first.MolecularFormula,
    reportedMass:
      first.MolecularWeight === undefined ? null : Number(first.MolecularWeight),
  };
}

/** `condensed` when the formula is PubChem's, which has lost any water. */
function derivedTable(compound: Compound, condensed: boolean): HTMLElement {
  const rows: readonly (readonly [string, string])[] = [
    ['Molar mass', `${sig(compound.molarMass, 6)} g/mol`],
    // The one that moves when the hydration is lost. The hydrated mass
    // is the same either way, so it hides the error; this does not.
    [
      'Anhydrous molar mass',
      compound.formula.hydration === 0
        ? condensed
          ? 'not known from this formula'
          : 'the same, there is no water of hydration'
        : `${sig(anhydrousMolarMass(compound), 6)} g/mol`,
    ],
    ['Carbon atoms', String(compound.carbons)],
    [
      'Degree of reduction',
      compound.gamma === null
        ? 'not defined for this formula'
        : sig(compound.gamma, 4),
    ],
    [
      'Dissolved particles',
      `${particleCount(compound.formula)} per formula unit`,
    ],
    [
      'Water of hydration',
      compound.formula.hydration === 0
        ? condensed
          ? 'not known from this formula'
          : 'none'
        : `${compound.formula.hydration} per formula unit`,
    ],
    [
      'Osmolality at 100 mmol/L',
      `${sig(osmolality([{ compound, mmolPerL: 100 }]).mOsmPerL, 4)} mOsm/L`,
    ],
  ];
  return el(
    'table',
    { class: 'figures' },
    el(
      'tbody',
      {},
      ...rows.map(([label, value]) =>
        el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, value)),
      ),
    ),
  );
}

function checkList(
  check: PubChemCheck,
  looked: Looked,
  condensed: boolean,
): HTMLElement {
  const items = [
    ...(check.mass === null
      ? ['PubChem reported no molar mass, so there was nothing to check against.']
      : [
          check.mass.agrees
            ? `The molar mass derived from the formula agrees with PubChem's ` +
              `to ${sig(Math.abs(check.mass.relativeDifference) * 100, 2)}%, ` +
              `which ` +
              `is the check that the formula was read correctly.`
            : `Molar mass disagrees with PubChem: ${check.mass.verdict}`,
        ]),
    ...check.warnings,
    `PubChem's record is adopted for the identifier${
      check.identifier === null ? '' : ` (${check.identifier})`
    } and for the mass check` +
      (condensed
        ? `, and for the formula, because none was written. PubChem writes a ` +
          `hydrate with its water condensed. If yours is a hydrate, write ` +
          `the formula with its water and look it up again.`
        : `. Nothing else is taken from it: the formula string this page ` +
          `uses is the one you entered, because PubChem writes a hydrate ` +
          `with its water condensed and the hydration state is exactly ` +
          `what a medium recipe must not lose.`),
    `Nothing here has a source in this project. ${looked.title} has no ` +
      `recorded pKa, solubility, density or purity, so it cannot be used ` +
      `as a buffer, and no solubility warning will fire for it. The ` +
      `figures above are arithmetic on the formula and need no source; ` +
      `everything a formula does not determine is simply missing.`,
  ];
  return noteList(items, check.mass?.agrees === false ? 'error' : 'info');
}

// --- Any compound ----------------------------------------------------------

function mountCompound(): void {
  const host = byId('compound');
  const output = el('div', {});
  const query = el('input', {
    type: 'text',
    id: 'pubchem-query',
    value: 'trisodium citrate dihydrate',
  }) as HTMLInputElement;
  const formulaBox = el('input', {
    type: 'text',
    id: 'formula-box',
    value: '',
    placeholder: 'C6H5Na3O7*2H2O',
  }) as HTMLInputElement;

  function show(spec: CompoundSpec, looked: Looked | null): void {
    let compound: Compound;
    try {
      compound = buildCompound(spec);
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      return;
    }
    const condensed = looked !== null && spec.formula === looked.reportedFormula;
    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        sig(compound.molarMass, 6),
        el('span', { class: 'headline-unit' }, ' g/mol'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        el('span', {}, `${spec.name}, `),
        formulaElement(spec.formula),
        el(
          'span',
          {},
          compound.gamma === null
            ? '. No degree of reduction: the formula carries no carbon.'
            : `. ${compound.carbons} carbon` +
              `${compound.carbons === 1 ? '' : 's'}, degree of reduction ` +
              `${sig(compound.gamma, 4)}.`,
        ),
      ),
      derivedTable(compound, condensed),
      looked === null
        ? noteList(
            [
              'This formula was typed, not looked up, so there is nothing to ' +
                'check it against. Everything above follows from it by ' +
                'arithmetic; if the formula is wrong, so is all of it.',
            ],
            'warn',
          )
        : checkList(
            checkAgainstPubChem(spec.formula, {
              CID: looked.cid ?? undefined,
              MolecularFormula: looked.reportedFormula,
              MolecularWeight: looked.reportedMass ?? undefined,
              Title: looked.title,
            }),
            looked,
            condensed,
          ),
      provenanceBlock({
        summary: 'What is computed here, and what cannot be',
        equation: 'M = sum over atoms,  gamma = (4C + H - 2O - 3N + 6S + 5P) / C',
        explanation:
          'The molar mass, the carbon count, the degree of reduction and ' +
          'the particle count all follow from the parsed formula and the ' +
          'standard atomic weights. They are arithmetic and need no ' +
          'source, which is why this page can offer them for any compound ' +
          'rather than only for the ones in the library. A pKa, a ' +
          'solubility, a density or a purity does not follow from a ' +
          'formula. It has to be measured, and measured values are the ' +
          'ones this project insists on sourcing, so a compound looked up ' +
          'here simply does not have them.',
      }),
    );
  }

  async function search(): Promise<void> {
    const text = query.value.trim();
    if (text === '') return;
    replace(output, el('p', { class: 'muted' }, 'Asking PubChem...'));
    try {
      const looked = await lookUp(text);
      // The formula box wins when it has something in it, because the
      // hydration state is the part PubChem cannot be trusted with.
      const written = formulaBox.value.trim();
      const chosen = written === '' ? looked.reportedFormula : written;
      show({ id: 'looked-up', name: looked.title, formula: chosen }, looked);
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
    }
  }

  function fromFormula(): void {
    const written = formulaBox.value.trim();
    if (written === '') return;
    try {
      parseFormula(written);
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      return;
    }
    show({ id: 'written', name: query.value.trim() || written, formula: written }, null);
  }

  const onEnter = (input: HTMLInputElement, act: () => void) =>
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') act();
    });
  onEnter(query, () => void search());
  onEnter(formulaBox, fromFormula);
  for (const input of [query, formulaBox]) {
    input.spellcheck = false;
    input.autocomplete = 'off';
  }

  replace(
    host,
    el('h3', {}, 'Any compound'),
    el(
      'p',
      { class: 'muted' },
      'Look a compound up by name or CID, or write its formula. Everything ' +
        'that follows from the formula is computed for it, and nothing else is.',
    ),
    // Each way in beside its own button.
    el(
      'div',
      { class: 'row row--wide' },
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'pubchem-query' }, 'Name, or PubChem CID'),
        query,
        el('button', { type: 'button', onclick: () => void search() }, 'Look it up in PubChem'),
      ),
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'formula-box' }, 'Formula, with hydration as * nH\u2082O'),
        formulaBox,
        el('button', { type: 'button', onclick: fromFormula }, 'Compute from the formula alone'),
      ),
    ),
    output,
  );
}

// --- A medium from MediaDive -----------------------------------------------

function mediumTable(medium: ImportedMedium): HTMLElement {
  return el(
    'div',
    { class: 'table-scroll' },
    el(
      'table',
      { class: 'results' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col', class: 'col-text' }, 'Ingredient'),
          el('th', { scope: 'col' }, 'g/L'),
          el('th', { scope: 'col', class: 'col-text' }, 'Defined'),
          el('th', { scope: 'col', class: 'col-text' }, 'Optional'),
        ),
      ),
      el(
        'tbody',
        {},
        ...medium.ingredients.map((ingredient) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, ingredient.name),
            el('td', {}, ingredient.gPerL === null ? '' : sig(ingredient.gPerL, 4)),
            el(
              'td',
              { class: 'col-text' },
              ingredient.complex ? 'no, complex' : 'yes',
            ),
            el('td', { class: 'col-text' }, ingredient.optional ? 'yes' : ''),
          ),
        ),
      ),
    ),
  );
}

function mountMedium(): void {
  const host = byId('medium');
  const output = el('div', {});
  const area = el('textarea', {
    class: 'arrives',
    id: 'mediadive-json',
    placeholder: '{"medium": {"id": 382, ...}, "solutions": [...]}',
  }) as HTMLTextAreaElement;
  area.spellcheck = false;

  function render(): void {
    const text = area.value.trim();
    if (text === '') {
      replace(output);
      return;
    }
    let medium: ImportedMedium;
    try {
      medium = importMediaDiveMedium(JSON.parse(text));
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      return;
    }
    const complex = medium.ingredients.filter((i) => i.complex);
    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        String(medium.ingredients.length),
        el(
          'span',
          { class: 'headline-unit' },
          medium.defined
            ? ' ingredients, all of them defined'
            : ` ingredients, ${complex.length} of them undefined`,
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        medium.name +
          (medium.defined
            ? '. Every ingredient has a formula, so an elemental budget can be built from it.'
            : `. ${complex.map((i) => i.name).join(', ')} ` +
              `${complex.length === 1 ? 'has' : 'have'} no formula, so the ` +
              `carbon and the elemental budget of this medium cannot be ` +
              `computed. Knowing which part is undefined is more useful ` +
              `than a refusal.`),
      ),
      mediumTable(medium),
      noteList([...medium.warnings, medium.attribution], 'info'),
    );
  }

  area.addEventListener('input', render);
  replace(
    host,
    el('h3', {}, 'A medium from MediaDive'),
    el(
      'p',
      { class: 'muted' },
      'MediaDive does not allow a page to fetch from it directly, so the ' +
        'record is pasted. Open the medium on mediadive.dsmz.de, take its ' +
        'JSON from the API, and paste it here.',
    ),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'mediadive-json' }, 'The medium record, as JSON'),
      area,
    ),
    output,
  );
  render();
}

export function mount(): void {
  mountCompound();
  mountMedium();
}

mount();
