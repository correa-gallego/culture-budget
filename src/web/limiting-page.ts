/**
 * Which resource runs out first.
 *
 * The page exists to retire one sentence: "the medium was glucose-limited".
 * A medium is not glucose-limited because glucose is the carbon source; it
 * is glucose-limited only if glucose runs out before nitrogen, phosphorus
 * or sulfur does, and a recipe in g/L never shows which.
 *
 * The second thing it does is newer and matters more. Phosphorus content
 * per C-mol is not a constant — it follows ribosome content, which follows
 * growth rate — and the published values span a factor of two. So the page
 * re-runs the analysis at both ends of that range and says whether the
 * answer survives. A limiting-nutrient call that flips inside the
 * uncertainty of its own input is not a result.
 */

import './topbar.ts';
import { limitingDocument } from '../core/documents.ts';
import { exportActions, pageContext } from './exports.ts';
import { figure } from './figure.ts';
import {
  analyseLimiting,
  criticalRatio,
  limitingSensitivity,
  type BiomassComposition,
  type LimitingSensitivity,
  type MediumComponent,
} from '../core/limiting.ts';
import { biomass, compound, loadLibrary } from '../core/library.ts';
import {
  addButton,
  byId,
  el,
  figures,
  noteList,
  numberField,
  provenanceBlock,
  removeButton,
  replace,
  selectField,
  sig,
  type Child,
} from './dom.ts';
import {
  followAddress,
  joinRows,
  numberFrom,
  oneOf,
  readState,
  rowsFrom,
  shareState,
} from './state.ts';

const initial = readState();

const ALL_IDS = () =>
  [...loadLibrary().compounds.values()]
    .sort((a, b) => a.spec.name.localeCompare(b.spec.name))
    .map((c) => c.spec.id);

const NAME = (id: string) => compound(id).spec.name;

const ELEMENT_NAME: Record<string, string> = {
  C: 'Carbon',
  N: 'Nitrogen',
  P: 'Phosphorus',
  S: 'Sulfur',
  K: 'Potassium',
  Mg: 'Magnesium',
};

interface Row {
  readonly root: HTMLElement;
  readonly id: HTMLSelectElement;
  readonly amount: HTMLInputElement;
}

/**
 * Where the verdict turns over.
 *
 * The page's distinctive claim is that a limiting-nutrient call can flip
 * inside the uncertainty of its own input. A table states that; a figure
 * shows where the crossing is and how far the reader's medium sits from
 * it, which is the thing worth knowing before trusting the verdict.
 *
 * Every point is a real re-run of `analyseLimiting` at a different
 * composition, not a sketch of what the curve ought to look like.
 */
function sensitivityFigure(
  components: readonly MediumComponent[],
  composition: BiomassComposition,
  carbonYield: number,
  entry: LimitingSensitivity,
): HTMLElement | null {
  const range = entry.range;
  if (!(range.low > 0) || !(range.high > range.low)) return null;

  // Sweep the element's content across its published range, widened a
  // little so the crossing does not sit on the frame.
  const low = range.low * 0.8;
  const high = range.high * 1.25;
  const steps = 80;

  const ceilings: [number, number][] = [];
  const others: [number, number][] = [];
  for (let index = 0; index <= steps; index += 1) {
    const value = low * (high / low) ** (index / steps);
    const { ranges: _ranges, ...rest } = composition;
    const varied = { ...rest, [entry.element]: value } as BiomassComposition;
    const run = analyseLimiting(components, varied, carbonYield);

    const thisElement = run.budgets.find((b) => b.element === entry.element);
    if (thisElement?.ceilingCmmolPerL != null) {
      ceilings.push([value, thisElement.ceilingCmmolPerL]);
    }
    // The best any OTHER element allows: the ceiling this one has to beat.
    const rival = run.budgets
      .filter((b) => b.element !== entry.element && b.ceilingCmmolPerL != null)
      .reduce<number | null>(
        (best, b) =>
          best === null ? b.ceilingCmmolPerL! : Math.min(best, b.ceilingCmmolPerL!),
        null,
      );
    if (rival !== null) others.push([value, rival]);
  }
  if (ceilings.length === 0 || others.length === 0) return null;

  const all = [...ceilings, ...others].map(([, y]) => y);
  const yMax = Math.max(...all) * 1.08;
  const current = composition[entry.element as 'P' | 'S'];

  // Where the two curves cross, if they do inside the range.
  let crossing: number | null = null;
  for (let index = 1; index < ceilings.length; index += 1) {
    const before = ceilings[index - 1][1] - others[index - 1][1];
    const after = ceilings[index][1] - others[index][1];
    if (before === 0 || before * after < 0) {
      crossing = ceilings[index][0];
      break;
    }
  }

  const name = ELEMENT_NAME[entry.element] ?? entry.element;

  return figure(
    [
      {
        title: `What ${name.toLowerCase()} per C-mol decides`,
        x: {
          min: low,
          max: high,
          log: true,
          label: `${name} per C-mol of biomass`,
          ticks: [range.low, Math.sqrt(range.low * range.high), range.high],
          format: (value) => value.toPrecision(2),
        },
        y: {
          min: 0,
          max: yMax,
          label: 'Biomass ceiling (C-mmol/L)',
          ticks: niceTicksFor(yMax),
        },
        curves: [
          {
            points: ceilings,
            tone: 'main',
            label: `${name} allows`,
            labelNear: low * (high / low) ** 0.3,
          },
          {
            points: others,
            tone: 'soft',
            label: 'next element allows',
            labelNear: low * (high / low) ** 0.7,
          },
        ],
        marks:
          crossing === null
            ? []
            : [
                {
                  x: crossing,
                  y: ceilings.find(([x]) => x === crossing)?.[1] ?? 0,
                  tone: 'open',
                  label: 'the verdict turns over',
                  anchor: 'start',
                },
              ],
        lines:
          typeof current === 'number'
            ? [{ x: current, tone: 'own', label: 'the figure in use' }]
            : [],
        read: (x) => `at ${x.toPrecision(2)} per C-mol`,
      },
    ],
    `Biomass ceiling against ${name.toLowerCase()} content. The lower of the two curves ` +
      `is the limiting one.`,
    `The ceiling ${name.toLowerCase()} allows falls as its demand rises; the other ` +
      `elements are unaffected. Where the curves cross, the verdict ` +
      `changes element. The blue line is the figure this page is using.`,
  );
}

/** Round tick values for a linear axis up to `max`. */
function niceTicksFor(max: number): readonly number[] {
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  return Array.from(
    { length: Math.floor(max / step) + 1 },
    (_, index) => Number((index * step).toPrecision(12)),
  );
}

export function mount(): void {
  const host = byId('controls');
  const output = byId('output');
  const rowHost = el('div', { class: 'ingredient-rows' });
  const rows: Row[] = [];

  const rerender = () => render();

  const organism = selectField({
    label: 'Biomass composition',
    values: [...loadLibrary().biomass.keys()],
    labels: (id) => biomass(id).name,
    selected: oneOf(initial, 'biomass', [...loadLibrary().biomass.keys()], 'generic-bacterium'),
    onChange: rerender,
  });

  const yieldField = numberField({
    label: 'Carbon yield (C-mol biomass per C-mol substrate)',
    value: numberFrom(initial, 'yield', 0.5),
    step: '0.05',
    onInput: rerender,
  });

  function addRow(id: string, mmolPerL: number): void {
    const idSelect = selectField({
      label: 'Compound',
      values: ALL_IDS(),
      labels: NAME,
      selected: id,
      onChange: rerender,
    }).select;
    const amountInput = el('input', {
      type: 'number',
      value: String(mmolPerL),
      min: '0',
      step: 'any',
      'aria-label': 'mmol/L',
      oninput: rerender,
    });
    const root = el(
      'div',
      { class: 'ingredient-row' },
      idSelect,
      amountInput,
      el('span', { class: 'muted' }, 'mmol/L'),
      removeButton('Remove this component', () => {
        const index = rows.findIndex((r) => r.root === root);
        if (index >= 0) rows.splice(index, 1);
        root.remove();
        render();
      }),
    );
    rows.push({ root, id: idSelect, amount: amountInput });
    rowHost.appendChild(root);
  }

  function render(): void {
    const composition = biomass(organism.select.value);
    const carbonYield = Number(yieldField.input.value);
    shareState({
      biomass: organism.select.value,
      yield: yieldField.input.value,
      medium: joinRows(rows.map((row) => [row.id.value, row.amount.value])),
    });
    const components: MediumComponent[] = rows.map((row) => ({
      compound: compound(row.id.value),
      mmolPerL: Number(row.amount.value) || 0,
    }));

    if (components.length === 0) {
      replace(output, el('p', { class: 'muted' }, 'Add a medium component.'));
      return;
    }

    let analysis;
    let sensitivity;
    try {
      analysis = analyseLimiting(components, composition, carbonYield);
      sensitivity = limitingSensitivity(components, composition, carbonYield);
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

    const limitingName =
      analysis.limiting === null
        ? 'Not determined'
        : (ELEMENT_NAME[analysis.limiting] ?? analysis.limiting);

    const flips = sensitivity.filter((s) => s.changesCall);

    const budgetRows: Child[] = analysis.budgets.map((budget) =>
      el(
        'tr',
        { class: budget.element === analysis.limiting ? 'reference-row' : '' },
        el(
          'th',
          { scope: 'row' },
          ELEMENT_NAME[budget.element] ?? budget.element,
          budget.element === analysis.limiting
            ? el('span', { class: 'badge' }, 'limits')
            : null,
        ),
        el('td', {}, `${sig(budget.suppliedMmolPerL, 4)}`),
        el(
          'td',
          {},
          budget.demandPerCmol === null
            ? 'not known'
            : sig(budget.demandPerCmol, 4),
        ),
        el(
          'td',
          {},
          budget.ceilingCmmolPerL === null
            ? '\u2013'
            : sig(budget.ceilingCmmolPerL, 4),
        ),
        el(
          'td',
          { class: 'formula' },
          budget.contributors
            .slice(0, 2)
            .map((c) => NAME(c.id))
            .join(', '),
        ),
      ),
    );

    replace(
      output,
      el('h2', {}, 'Verdict'),
      el('p', { class: 'headline' }, limitingName, el('span', { class: 'headline-unit' }, ' runs out first')),
      el(
        'p',
        { class: 'headline-sub' },
        analysis.maxBiomassGPerL === null
          ? 'No element could be analyzed with this composition.'
          : `Ceiling: ${sig(analysis.maxBiomassCmmolPerL, 4)} C-mmol/L, ` +
            `about ${sig(analysis.maxBiomassGPerL, 3)} g dry weight per liter.`,
      ),
      flips.length > 0
        ? el(
            'div',
            { class: 'subpanel' },
            el('h3', {}, 'This verdict is not robust'),
            noteList(
              flips.map(
                (s) =>
                  `Varying ${ELEMENT_NAME[s.element] ?? s.element} across its ` +
                  `published range (${s.range.low} to ${s.range.high} per ` +
                  `C-mol) changes the answer: ` +
                  `${ELEMENT_NAME[s.limitingAtLow ?? ''] ?? s.limitingAtLow} ` +
                  `limits at the low end, ` +
                  `${ELEMENT_NAME[s.limitingAtHigh ?? ''] ?? s.limitingAtHigh} ` +
                  `at the high end. ${s.range.note ?? ''}`,
              ),
              'error',
            ),
          )
        : el(
            'p',
            { class: 'muted' },
            sensitivity.length === 0
              ? 'This composition carries no published ranges, so the ' +
                'sensitivity of the verdict was not tested.'
              : 'The verdict survives the published spread in every element ' +
                'that carries one, which is a stronger statement than the ' +
                'verdict alone.',
          ),
      // The figure is drawn for whichever element carries a range: the one
      // that flips the call if any does, otherwise the first, so the
      // reader can see how much room the verdict has either way.
      ...(() => {
        const subject = flips[0] ?? sensitivity[0];
        if (subject === undefined) return [];
        const drawn = sensitivityFigure(
          components,
          composition,
          carbonYield,
          subject,
        );
        return drawn === null ? [] : [drawn];
      })(),
      el('h2', {}, 'Elemental budget'),
      el(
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
              el('th', { scope: 'col' }, 'Element'),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Supplied'),
                el('span', { class: 'col-unit' }, 'mmol/L'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Demand'),
                el('span', { class: 'col-unit' }, 'per C-mol'),
              ),
              el(
                'th',
                { scope: 'col' },
                el('span', { class: 'col-label' }, 'Supports'),
                el('span', { class: 'col-unit' }, 'C-mmol/L'),
              ),
              el('th', { scope: 'col' }, 'From'),
            ),
          ),
          el('tbody', {}, ...budgetRows),
        ),
      ),
      el('h2', {}, 'Critical ratios'),
      el(
        'p',
        { class: 'muted' },
        'The supplied molar C:X ratio at which the limitation switches from ' +
          'carbon to element X. Supply above it and X limits; below it, ' +
          'carbon does.',
      ),
      figures(
        (['N', 'P', 'S'] as const).map((element) => {
          const ratio = criticalRatio(element, composition, carbonYield);
          return [
            `Critical C:${element}`,
            ratio === null
              ? 'not known for this organism'
              : `${sig(ratio, 4)} mol C per mol ${element}`,
          ] as const;
        }),
      ),
      el('h2', {}, 'Notes'),
      noteList([...analysis.notes], 'info'),
      el('h2', {}, 'Where every number comes from'),
      el(
        'div',
        { class: 'provenance-list' },
        provenanceBlock({
          summary: 'Biomass ceiling',
          equation: 'ceiling = supplied / demand per C-mol; the minimum wins',
          explanation:
            "The Sprengel-Liebig law of the minimum on an elemental budget. " +
            "The " +
            'medium is converted to mol of each element per liter, divided ' +
            'by the demand per unit biomass, and the smallest quotient is ' +
            'the ceiling. Carbon is the only element with a yield below ' +
            'one: the rest is assimilated, while much of the carbon leaves ' +
            'as CO\u2082.',
          citations: provenanceFor(composition.sources ?? []),
        }),
        provenanceBlock({
          summary: 'Why phosphorus carries a range',
          equation: 'P per C-mol: 0.0238 to 0.052',
          explanation:
            'Phosphorus is mostly in ribosomes, ribosome content scales ' +
            'with growth rate, and growth rate is the variable a chemostat ' +
            'sets. A single figure would be confidently wrong in exactly ' +
            'the regime this tool is used in. The low end comes from a ' +
            'global compilation of microbial biomass, the high end from ' +
            'direct single-cell X-ray microanalysis.',
          citations: provenanceFor([
            'xu-2015-stoichiometry',
            'fagerbakke-1996-elemental',
          ]),
        }),
      ),
      exportActions(
        limitingDocument(
          analysis,
          sensitivity,
          composition,
          carbonYield,
          pageContext(),
        ),
      ),
    );
  }

  replace(
    host,
    organism.field,
    yieldField.field,
    el(
      'p',
      { class: 'muted' },
      'Typical aerobic carbon yields are 0.4 to 0.6. There is no default ' +
        'worth guessing: it is organism- and condition-specific, and it ' +
        'moves the ceiling proportionally.',
    ),
    el('h3', {}, 'The medium'),
    rowHost,
    el(
      'div',
      { class: 'actions' },
      addButton('Add a component', () => {
        addRow('glucose', 111);
        render();
      }),
    ),
  );

  const known = new Set(ALL_IDS());
  for (const [id, amount] of rowsFrom(initial, 'medium', 2, (row) => known.has(row[0]), [
    ['glucose', '111'],
    ['ammonium-chloride', '18.7'],
    ['potassium-phosphate-monobasic', '22'],
    ['sodium-phosphate-dibasic', '42'],
    ['magnesium-sulfate-heptahydrate', '2'],
  ])) {
    addRow(id, Number(amount));
  }
  followAddress();
  render();
}

function provenanceFor(ids: readonly string[]) {
  const library = loadLibrary();
  return ids
    .map((id) => library.sources.get(id))
    .filter((s): s is NonNullable<typeof s> => s !== undefined)
    .map((s) => ({
      citation: s.citation,
      status: s.status,
      ...(s.doi === undefined ? {} : { doi: s.doi }),
      ...(s.url === undefined ? {} : { url: s.url }),
    }));
}

mount();
