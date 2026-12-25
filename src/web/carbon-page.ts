/**
 * The equal-carbon media calculator.
 *
 * A thin view over `equalise` in src/core/carbon.ts. Everything numeric
 * happens in the core; this file reads the form, calls one function, and
 * renders what comes back. If a figure here looks wrong, the bug is in the
 * core and there is a test missing, not a rendering problem.
 *
 * Three things the page owes the user beyond the numbers:
 *   - the equation and the source behind every column
 *   - a recipe card that prints
 *   - the methods paragraph, the CSV and the JSON record, all copyable
 */

import './topbar.ts';
import {
  dissipationPerCmolBiomass,
  equalise,
  type Basis,
  type Portion,
  type Recipe,
} from '../core/carbon.ts';
import { compound, loadLibrary } from '../core/library.ts';
import type { Compound } from '../core/compound.ts';
import { carbonDocument } from '../core/documents.ts';
import { methodsText, type DocumentContext } from '../core/report.ts';
import { osmolality } from '../core/solution.ts';
import { figure, niceTicks } from './figure.ts';
import { exportActions } from './exports.ts';
import {
  byId,
  el,
  formula,
  noteList,
  percent,
  provenanceBlock,
  replace,
  severityLabel,
  sig,
  typeset,
  type Child,
} from './dom.ts';
import { proseRuns } from './format.ts';
import {
  followAddress,
  listFrom,
  numberFrom,
  oneOf,
  readState,
  writeState,
} from './state.ts';

const ENGINE_VERSION = '0.1.0';

const BASES: readonly Basis[] = ['mass', 'carbon', 'electrons'];
const UNITS = ['gPerL', 'mmolPerL', 'mmolCarbonPerL', 'mmolElectronsPerL'] as const;
type Unit = (typeof UNITS)[number];

const UNIT_LABEL: Record<Unit, string> = {
  gPerL: 'g/L as weighed',
  mmolPerL: 'mmol/L',
  mmolCarbonPerL: 'mmol C/L',
  mmolElectronsPerL: 'mmol e\u207b/L',
};

const BASIS_LABEL: Record<Basis, string> = {
  mass: 'Mass, which matches nothing',
  carbon: 'Carbon, the element',
  electrons: 'Electrons, reducing power',
};

/** Carbon sources, for the pickers. */
function carbonSources(): readonly Compound[] {
  return [...loadLibrary().compounds.values()]
    .filter((c) => c.carbons > 0)
    .sort((a, b) => a.spec.name.localeCompare(b.spec.name));
}

function context(): DocumentContext {
  const library = loadLibrary();
  return {
    dataHash: library.dataHash,
    engineVersion: ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    sources: [...library.sources.values()],
  };
}

/** Provenance records for a set of source ids, for display. */
function sourceRecords(ids: readonly string[]) {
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

// --- The form ------------------------------------------------------------

type Language = 'en' | 'es';
const LANGUAGES: readonly Language[] = ['en', 'es'];

interface FormState {
  language: Language;
  reference: string;
  amount: number;
  unit: Unit;
  basis: Basis;
  liters: number;
  comparators: string[];
}

function initialState(): FormState {
  const state = readState();
  const ids = new Set(carbonSources().map((c) => c.spec.id));
  const comparators = listFrom(state, 'with', [
    'glycerol',
    'ethanol',
    'sodium-acetate-trihydrate',
  ]).filter((id) => ids.has(id));

  return {
    language: oneOf(state, 'lang', LANGUAGES, 'en'),
    reference: ids.has(state.ref ?? '') ? state.ref! : 'glucose',
    amount: numberFrom(state, 'amount', 10),
    unit: oneOf(state, 'unit', UNITS, 'gPerL'),
    basis: oneOf(state, 'basis', BASES, 'carbon'),
    liters: numberFrom(state, 'liters', 1),
    comparators,
  };
}

function persist(form: FormState): void {
  writeState({
    lang: form.language,
    ref: form.reference,
    amount: String(form.amount),
    unit: form.unit,
    basis: form.basis,
    liters: String(form.liters),
    // An emptied list has to survive a reload, and an empty value is dropped.
    with: form.comparators.join(',') || 'none',
  });
}

// --- Rendering -----------------------------------------------------------

function severityOrder(severity: string): number {
  return severity === 'error' ? 0 : severity === 'warn' ? 1 : 2;
}

function renderWarnings(recipe: Recipe): HTMLElement {
  const all = [
    ...recipe.warnings,
    ...[recipe.reference, ...recipe.portions].flatMap((p) => p.warnings),
  ].sort((a, b) => severityOrder(a.severity) - severityOrder(b.severity));

  if (all.length === 0) {
    return el('p', { class: 'muted' }, 'No warnings for this recipe.');
  }

  return el(
    'ul',
    { class: 'warnings' },
    ...all.map((warning) =>
      el(
        'li',
        { 'data-severity': warning.severity },
        el(
          'span',
          { class: 'severity' },
          el('span', { class: 'warning-text', lang: 'en' }, severityLabel(warning.severity)),
          el('span', { class: 'warning-text', lang: 'es' }, severityLabel(warning.severity, 'es')),
        ),
        el(
          'span',
          { class: 'warning-text', lang: 'en' },
          typeset(proseRuns(warning.message)),
        ),
        el(
          'span',
          { class: 'warning-text', lang: 'es' },
          typeset(proseRuns(warning.messageEs)),
        ),
      ),
    ),
  );
}

interface Column {
  readonly label: string;
  readonly unit: string;
  readonly value: (portion: Portion) => string;
  /** Relative to the reference, printed under the value. */
  readonly relative?: (portion: Portion) => string;
  readonly equation: string;
  readonly explanation: string;
  readonly sources?: readonly string[];
  /** Highlighted: the figure the user is here for. */
  readonly primary?: boolean;
}

function columns(basis: Basis): readonly Column[] {
  return [
    {
      label: 'Weigh',
      unit: 'g/L',
      primary: true,
      value: (p) => sig(p.gPerL),
      equation: 'g/L = (mmol/L \u00d7 *M*) / 1000 / purity',
      explanation:
        'The mass of material to put on the balance, for the compound as ' +
        'supplied. M is the molar mass including water of hydration, so a ' +
        'trihydrate asks for more mass than the anhydrous salt for the same ' +
        'amount of substance. Purity, where recorded, is already divided out.',
    },
    {
      label: 'Volume',
      unit: 'mL/L',
      value: (p) => sig(p.mlPerL),
      equation: 'mL/L = (g/L) / density',
      explanation:
        'For reagents that are liquids. Nobody weighs out ethanol. Empty ' +
        'for a solid, because a solid has no useful volume: its crystal ' +
        'density tells you nothing about how to measure it out.',
      sources: ['crc-handbook-density'],
    },
    {
      label: 'Amount',
      unit: 'mmol/L',
      value: (p) => sig(p.mmolPerL),
      equation: 'n/V, the amount of substance per liter',
      explanation:
        'Independent of hydration state: the trihydrate and the anhydrous ' +
        'salt at the same mmol/L are the same solution.',
    },
    {
      label: 'Carbon',
      unit: 'mmol C/L',
      primary: basis === 'carbon',
      value: (p) => sig(p.mmolCarbonPerL),
      relative: (p) => percent(p.carbonRelative),
      equation: 'mmol C/L = mmol/L \u00d7 (carbon atoms per formula unit)',
      explanation:
        'Counted from the parsed formula. This is the quantity \u201cequal ' +
        'carbon\u201d means, and the one a recipe in g/L gets wrong whenever the ' +
        'compounds differ in molar mass or hydration. The percentage is ' +
        'against the reference, and 100% means matched.',
    },
    {
      label: 'Electrons',
      unit: 'mmol e\u207b/L',
      primary: basis === 'electrons',
      value: (p) => sig(p.mmolElectronsPerL),
      relative: (p) => percent(p.electronsRelative),
      equation: 'mmol e\u207b/L = mmol C/L \u00d7 *\u03b3*',
      explanation:
        'Electron equivalents released on complete oxidation. Blank when a ' +
        'formula contains an element of ambiguous oxidation state (iron, ' +
        'copper): the degree of reduction is refused rather than guessed, ' +
        'and the carbon figure stays exact. No basis matches everything. ' +
        'The percentage shows what is left unmatched against the reference.',
      sources: ['heijnen-roels-reduction'],
    },
    {
      label: '\u03b3',
      unit: 'e\u207b/C',
      value: (p) => sig(p.compound.gamma, 3),
      equation: '*\u03b3* = (4C + H \u2212 2O \u2212 3N + 6S + 5P \u2212 charge) / C',
      explanation:
        'Degree of reduction per carbon, with CO\u2082, H\u2082O and NH\u2083 as ' +
        'the reference states. 4.00 for glucose and acetate, 4.67 for ' +
        'glycerol, 6.00 for ethanol. Water of hydration contributes zero, ' +
        'so \u03b3 is invariant to hydration state, which the tests assert.',
      sources: ['heijnen-roels-reduction'],
    },
    {
      label: 'Osmolality',
      unit: 'mOsm/L',
      value: (p) => sig(p.mOsmPerL, 3),
      equation: 'mOsm/L = mmol/L \u00d7 (dissolved particles per formula unit)',
      explanation:
        'An upper bound: the osmotic coefficient is set to one, so real ' +
        'media run 5\u201310% below this for a 1:1 salt and further below for ' +
        '2:1 and 3:1 salts. Useful as a comparison between treatments, ' +
        'where the systematic overestimate largely cancels, not as a ' +
        'predicted osmometer reading.',
    },
    {
      label: 'Na\u207a\u00a0+\u00a0K\u207a',
      unit: 'mmol/L',
      value: (p) => sig(p.alkaliMmolPerL, 3),
      equation: 'mmol/L \u00d7 (alkali atoms per formula unit)',
      explanation:
        'The counterion that arrives with a salt of a weak acid. Unless ' +
        'every treatment is matched for it, cation load is confounded with ' +
        'the carbon source, and nothing in the recipe shows it.',
    },
  ];
}

function renderTable(recipe: Recipe): HTMLElement {
  const cols = columns(recipe.basis);
  const portions = [recipe.reference, ...recipe.portions];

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
          el('th', { scope: 'col' }, 'Compound'),
          ...cols.map((column) =>
            el(
              'th',
              { scope: 'col', class: column.primary === true ? 'primary' : '' },
              el('span', { class: 'col-label' }, column.label),
              column.unit === ''
                ? null
                : el('span', { class: 'col-unit' }, column.unit),
            ),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        ...portions.map((portion, index) =>
          el(
            'tr',
            { class: index === 0 ? 'reference-row' : '' },
            el(
              'th',
              { scope: 'row' },
              el('span', { class: 'compound-name' }, portion.compound.spec.name),
              formula(portion.compound.spec.formula),
              index === 0
                ? el('span', { class: 'badge' }, 'reference')
                : null,
            ),
            ...cols.map((column) =>
              el(
                'td',
                { class: column.primary === true ? 'primary' : '' },
                column.value(portion),
                column.relative === undefined
                  ? null
                  : el('span', { class: 'col-unit' }, column.relative(portion)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

function renderProvenance(recipe: Recipe): HTMLElement {
  return el(
    'div',
    { class: 'provenance-list' },
    ...columns(recipe.basis).map((column) =>
      provenanceBlock({
        summary: `${column.label}${column.unit === '' ? '' : ` (${column.unit})`}`,
        equation: column.equation,
        explanation: column.explanation,
        citations: sourceRecords(column.sources ?? []),
      }),
    ),
  );
}

/** The printable preparation card. */
function renderCard(recipe: Recipe, total: number): HTMLElement {
  const portions = [recipe.reference, ...recipe.portions];
  const litres = total;

  return el(
    'div',
    { class: 'card' },
    el('h3', {}, 'Preparation card'),
    el(
      'p',
      { class: 'card-meta' },
      `For ${Number(litres.toPrecision(6))} L of each treatment. Basis: ${recipe.basis}. ` +
        `Reference: ${recipe.reference.compound.spec.name} at ` +
        `${sig(recipe.reference.gPerL)} g/L. Data ${loadLibrary().dataHash}.`,
    ),
    el(
      'ol',
      { class: 'card-list' },
      ...portions.map((portion) =>
        el(
          'li',
          {},
          el('strong', {}, portion.compound.spec.name),
          formula(portion.compound.spec.formula),
          el(
            'div',
            { class: 'card-amount' },
            portion.mlPerL === null
              ? `Weigh ${sig(portion.gPerL * litres)} g`
              : `Measure ${sig(portion.mlPerL * litres)} mL ` +
                `or ${sig(portion.gPerL * litres)} g`,
            el(
              'span',
              { class: 'card-check' },
              `, make up to ${Number(litres.toPrecision(6))} L`,
            ),
          ),
          portion.compound.formula.hydration > 0
            ? el(
                'div',
                { class: 'card-flag' },
                `Hydrate: ${portion.compound.formula.hydration} H\u2082O per ` +
                  `formula unit. Check the jar says so.`,
              )
            : null,
        ),
      ),
    ),
    el('p', { class: 'card-sign' }, 'Prepared by ____________  Date __________'),
  );
}

// --- Page ----------------------------------------------------------------

/**
 * What matching carbon leaves unmatched.
 *
 * Once carbon is held constant, the electrons a treatment carries are
 * fixed entirely by its degree of reduction: the ratio is gamma over the
 * reference's gamma and nothing else. That is a straight line, and
 * putting the chosen compounds on it turns a column of percentages into
 * a statement about why they differ.
 *
 * The line is drawn from the relation, the marks from the engine's own
 * output. On the carbon basis they must agree. Matched on electrons the
 * figure turns around and shows the carbon that is left over, on the
 * reciprocal line. Matched on mass nothing is held, so the marks leave the
 * line by the carbon each source falls short, and the caption says so.
 */
const LEFT_OVER: Record<
  Basis,
  {
    readonly title: string;
    readonly axis: string;
    readonly line: string;
    readonly description: string;
    readonly caption: string;
  }
> = {
  carbon: {
    title: 'What equal carbon leaves unmatched',
    axis: 'Electrons, % of the reference\u2019s',
    line: '\u03b3 / \u03b3 of the reference',
    description:
      'Electron equivalents delivered, relative to the reference, against ' +
      'degree of reduction, with each treatment marked.',
    caption:
      'With carbon held constant the electrons a treatment carries depend ' +
      'on nothing but its degree of reduction. A source further from the ' +
      'reference\u2019s \u03b3 is further from its reducing power, and no choice ' +
      'of carbon dose can close that gap. The reference sits at 100% by ' +
      'construction.',
  },
  electrons: {
    title: 'What equal electrons leave unmatched',
    axis: 'Carbon, % of the reference\u2019s',
    line: '\u03b3 of the reference / \u03b3',
    description:
      'Carbon delivered, relative to the reference, against degree of ' +
      'reduction, with each treatment marked.',
    caption:
      'With electrons held constant the carbon a treatment carries depends ' +
      'on nothing but its degree of reduction. A more reduced source ' +
      'reaches the same electrons with less carbon. The reference sits at ' +
      '100% by construction.',
  },
  mass: {
    title: 'What equal mass leaves unmatched',
    axis: 'Electrons, % of the reference\u2019s',
    line: 'if carbon were matched',
    description:
      'Electron equivalents delivered at equal mass, relative to the ' +
      'reference, against degree of reduction, with the line on which every ' +
      'treatment would fall if carbon were matched.',
    caption:
      'On equal mass neither carbon nor electrons are held. The line is ' +
      'where every source would fall if carbon were matched, and the ' +
      'distance from it is the difference in carbon.',
  },
};

/**
 * The other thing equal carbon leaves unequal, and the one the electron
 * count cannot show.
 *
 * Glucose and acetate have the same degree of reduction, so at equal
 * carbon they carry the same electrons and the figure above puts them
 * on the same point. They are not the same substrate. A cell growing on
 * acetate has to dissipate nearly twice the Gibbs energy to build a
 * C-mol of itself, so the same carbon buys less biomass. The published
 * correlation for that is in carbon number and degree of reduction,
 * which is exactly what this page already knows about every compound in
 * the recipe.
 */
function dissipationTable(recipe: Recipe): HTMLElement | null {
  const portions = [recipe.reference, ...recipe.portions].filter(
    (portion) => portion.compound.gamma !== null && portion.compound.carbons >= 1,
  );
  if (portions.length === 0) return null;
  const estimates = portions.map((portion) => ({
    portion,
    estimate: dissipationPerCmolBiomass(
      portion.compound.carbons,
      portion.compound.gamma as number,
    ),
  }));
  const reference = estimates[0].estimate.kJPerCmolBiomass;

  return el(
    'details',
    { class: 'provenance' },
    el('summary', {}, 'What equal carbon leaves unequal in energy'),
    el(
      'p',
      { class: 'explanation' },
      'The Gibbs energy a cell has to dissipate to build one C-mol of ' +
        'itself from each source, by the correlation of Heijnen and van ' +
        'Dijken. A higher figure means a less efficient substrate: the ' +
        'same carbon buys less biomass. It is a first estimate with the ' +
        '30% error its authors state, and it cannot tell apart two ' +
        'sources that share a carbon number and a degree of reduction.',
    ),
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
            el('th', { scope: 'col', class: 'col-text' }, 'Source'),
            el(
              'th',
              { scope: 'col' },
              el('span', { class: 'col-label' }, 'Dissipation'),
              el('span', { class: 'col-unit' }, 'kJ per C-mol biomass'),
            ),
            el(
              'th',
              { scope: 'col' },
              el('span', { class: 'col-label' }, 'Relative'),
              el('span', { class: 'col-unit' }, '% of the reference'),
            ),
          ),
        ),
        el(
          'tbody',
          {},
          ...estimates.map(({ portion, estimate }) =>
            el(
              'tr',
              {},
              el('th', { scope: 'row' }, portion.compound.spec.name),
              el('td', { class: 'primary' }, sig(estimate.kJPerCmolBiomass, 3)),
              el(
                'td',
                {},
                `${((100 * estimate.kJPerCmolBiomass) / reference).toFixed(0)}%`,
              ),
            ),
          ),
        ),
      ),
    ),
    noteList([...estimates[0].estimate.warnings], 'info'),
  );
}

function confoundFigure(recipe: Recipe): HTMLElement | null {
  const referenceGamma = recipe.reference.compound.gamma;
  if (referenceGamma === null || referenceGamma === 0) return null;

  const portions = [recipe.reference, ...recipe.portions].filter(
    (portion) => portion.compound.gamma !== null,
  );
  if (portions.length === 0) return null;

  const gammas = portions.map((portion) => portion.compound.gamma!);
  const low = Math.min(2, ...gammas) * 0.9;
  const high = Math.max(7, ...gammas) * 1.05;

  const words = LEFT_OVER[recipe.basis];
  const onElectrons = recipe.basis === 'electrons';
  const expected = (gamma: number) =>
    100 * (onElectrons ? referenceGamma / gamma : gamma / referenceGamma);
  const line = Array.from({ length: 41 }, (_, index) => {
    const gamma = low + ((high - low) * index) / 40;
    return [gamma, expected(gamma)] as const;
  });

  // Compounds of equal gamma land on the same point -- glucose and acetate
  // both sit at 4.00 -- and their labels would overprint each other into
  // something unreadable. Coincident marks are merged and share one label.
  const grouped = new Map<
    string,
    { x: number; y: number; names: string[]; isReference: boolean }
  >();
  for (const portion of portions) {
    const x = portion.compound.gamma!;
    const y = ((onElectrons ? portion.carbonRelative : portion.electronsRelative) ?? 1) * 100;
    const key = `${x.toFixed(3)}:${y.toFixed(2)}`;
    const existing = grouped.get(key);
    if (existing === undefined) {
      grouped.set(key, {
        x,
        y,
        names: [portion.compound.spec.name],
        isReference: portion === recipe.reference,
      });
    } else {
      existing.names.push(portion.compound.spec.name);
      existing.isReference ||= portion === recipe.reference;
    }
  }

  const midpoint = (low + high) / 2;
  const marks = [...grouped.values()].map((group) => {
    // "(anhydrous)" is in the table; here it would only cost room.
    const joined = group.names
      .map((name) => name.replace(/ \(anhydrous\)$/, ''))
      .join(' and ');
    const counted = `${group.names.length} sources, \u03b3 ${group.x.toFixed(2)}`;
    return {
      x: group.x,
      y: group.y,
      tone: (group.isReference ? 'own' : 'main') as 'own' | 'main',
      // Two names fit; anything longer becomes a count, or the label runs
      // off the plot.
      label: joined.length <= 42 ? joined : counted,
      shortLabel: group.names.length === 1 ? joined : counted,
      // A mark in the right half gets its label to the left of it, for the
      // same reason.
      anchor: (group.x > midpoint ? 'end' : 'start') as 'start' | 'end',
    };
  });

  // The line has to end inside the frame as well as the marks.
  const yMax =
    Math.max(140, line[0][1], line[line.length - 1][1], ...marks.map((mark) => mark.y)) * 1.04;

  return figure(
    [
      {
        title: words.title,
        x: {
          min: low,
          max: high,
          label: 'Degree of reduction, \u03b3 (electrons per carbon)',
          ticks: [2, 3, 4, 5, 6, 7].filter((t) => t >= low && t <= high),
        },
        y: {
          min: 0,
          max: yMax,
          label: words.axis,
          ticks: niceTicks(yMax),
        },
        curves: [
          {
            points: line,
            tone: 'soft',
            label: words.line,
            labelNear: low + (high - low) * 0.06,
          },
        ],
        marks,
        lines: [],
        read: (x) =>
          recipe.basis === 'mass'
            ? null
            : `\u03b3 = ${x.toFixed(2)} carries ${expected(x).toFixed(0)}%`,
      },
    ],
    words.description,
    words.caption,
  );
}

export function mount(): void {
  const form = initialState();
  const sources = carbonSources();

  const referenceSelect = el(
    'select',
    { id: 'reference', 'aria-label': 'Reference compound' },
    ...sources.map((c) =>
      el(
        'option',
        { value: c.spec.id, selected: c.spec.id === form.reference },
        c.spec.name,
      ),
    ),
  );

  const amountInput = el('input', {
    id: 'amount',
    type: 'number',
    min: '0',
    step: 'any',
    value: String(form.amount),
    'aria-label': 'Amount of the reference',
  });

  const unitSelect = el(
    'select',
    { id: 'unit', 'aria-label': 'Unit' },
    ...UNITS.map((unit) =>
      el(
        'option',
        { value: unit, selected: unit === form.unit },
        UNIT_LABEL[unit],
      ),
    ),
  );

  const basisSelect = el(
    'select',
    { id: 'basis', 'aria-label': 'What to hold constant' },
    ...BASES.map((basis) =>
      el(
        'option',
        { value: basis, selected: basis === form.basis },
        BASIS_LABEL[basis],
      ),
    ),
  );

  const volumeInput = el('input', {
    id: 'volume',
    type: 'number',
    min: '0',
    step: 'any',
    value: String(form.liters),
    'aria-label': 'Liters of each treatment',
  });

  const comparatorBoxes = sources.map((c) =>
    el(
      'label',
      { class: 'checkbox' },
      el('input', {
        type: 'checkbox',
        value: c.spec.id,
        checked: form.comparators.includes(c.spec.id),
      }),
      el('span', {}, c.spec.name),
      formula(c.spec.formula),
    ),
  );

  const output = byId('output');
  const cardSlot = byId('card');
  const errorSlot = byId('error');

  let language: Language = form.language;

  const languageButtons = LANGUAGES.map((code) =>
    el(
      'button',
      {
        type: 'button',
        lang: code,
        onclick: () => {
          language = code;
          render();
        },
      },
      code === 'en' ? 'English' : 'Espa\u00f1ol',
    ),
  );

  function readForm(): FormState {
    return {
      language,
      reference: referenceSelect.value,
      amount: Number(amountInput.value),
      unit: unitSelect.value as Unit,
      basis: basisSelect.value as Basis,
      liters: Number(volumeInput.value) || 1,
      comparators: comparatorBoxes
        .map((label) => label.querySelector('input')!)
        .filter((input) => input.checked)
        .map((input) => input.value),
    };
  }

  function render(): void {
    const current = readForm();
    persist(current);
    replace(errorSlot);

    for (const [index, button] of languageButtons.entries()) {
      button.setAttribute(
        'aria-pressed',
        String(LANGUAGES[index] === current.language),
      );
    }
    output.setAttribute('data-lang', current.language);

    if (!Number.isFinite(current.amount) || current.amount <= 0) {
      replace(
        errorSlot,
        el('p', { class: 'error' }, 'Enter a positive amount.'),
      );
      replace(output);
      replace(cardSlot);
      return;
    }

    let recipe: Recipe;
    try {
      recipe = equalise(
        compound(current.reference),
        { [current.unit]: current.amount },
        current.comparators
          .filter((id) => id !== current.reference)
          .map((id) => compound(id)),
        current.basis,
      );
    } catch (error) {
      // The core refuses impossible requests -- equalising on electrons
      // when the reference has an ambiguous gamma, for instance. Its message
      // explains why, so it is shown rather than replaced.
      replace(
        errorSlot,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      replace(output);
      replace(cardSlot);
      return;
    }

    const litres = current.liters;
    const methods = methodsText(recipe, context());
    const exported = carbonDocument(recipe, context(), {
      litres,
      methods: methods[current.language],
    });
    // Each treatment is its own flask, so the figure that means something
    // is the spread between them, not a sum across them.
    const osmolalities = [recipe.reference, ...recipe.portions].map((p) =>
      osmolality([{ compound: p.compound, mmolPerL: p.mmolPerL }]),
    );
    const lowest = Math.min(...osmolalities.map((o) => o.mOsmPerL));
    const highest = Math.max(...osmolalities.map((o) => o.mOsmPerL));

    replace(
      output,
      el('h2', {}, 'Recipe'),
      renderTable(recipe),
      el(
        'p',
        { class: 'summary' },
        `From the carbon source alone, osmolality runs ${sig(lowest, 3)} to ` +
          `${sig(highest, 3)} mOsm/L across the treatments ` +
          `(${(highest / lowest).toFixed(1)}-fold). That spread is the ` +
          `figure that matters: each treatment is its own flask, so the ` +
          `totals never add. Both ends are upper bounds computed the same ` +
          `way, so the ratio is more trustworthy than either number.`,
      ),
      el('h2', {}, 'What this recipe does not match'),
      ...(() => {
        const drawn = confoundFigure(recipe);
        return drawn === null ? [] : [drawn];
      })(),
      ...(() => {
        const energy = dissipationTable(recipe);
        return energy === null ? [] : [energy];
      })(),
      renderWarnings(recipe),
      el('h2', {}, 'Where every number comes from'),
      el(
        'p',
        { class: 'muted' },
        'One block per column: the equation, what it assumes, and the source ' +
          'behind it. A column with no citation is derived from the chemical ' +
          'formula and can be checked by hand.',
      ),
      renderProvenance(recipe),
      el('h2', {}, 'Methods paragraph'),
      el('p', { class: 'muted' }, 'Written to state the residual confound, not to hide it.'),
      el('blockquote', { class: 'methods', lang: 'en' }, typeset(proseRuns(methods.en))),
      el('blockquote', { class: 'methods', lang: 'es' }, typeset(proseRuns(methods.es))),
      exportActions(exported, {
        printTarget: 'card',
        copy: [
          { label: 'Methods in English', text: methods.en },
          { label: 'M\u00e9todos en espa\u00f1ol', text: methods.es, lang: 'es' },
        ],
      }),
    );

    replace(cardSlot, renderCard(recipe, litres));
  }

  for (const control of [
    referenceSelect,
    amountInput,
    unitSelect,
    basisSelect,
    volumeInput,
  ]) {
    control.addEventListener('input', render);
    control.addEventListener('change', render);
  }
  for (const label of comparatorBoxes) {
    label.querySelector('input')!.addEventListener('change', render);
  }

  replace(
    byId('controls'),
    el('div', { class: 'lang-toggle' }, ...languageButtons),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'reference' }, 'Reference compound'),
      referenceSelect,
    ),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'amount' }, 'At'),
      el('div', { class: 'inline' }, amountInput, unitSelect),
    ),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'basis' }, 'Hold constant'),
      basisSelect,
    ),
    el(
      'div',
      { class: 'field' },
      el('label', { for: 'volume' }, 'Liters of each treatment'),
      volumeInput,
    ),
    el(
      'fieldset',
      { class: 'comparators' },
      el('legend', {}, 'Compare against'),
      ...comparatorBoxes,
    ),
  );

  followAddress();
  render();
}

mount();
