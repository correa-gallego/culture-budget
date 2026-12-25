/**
 * Stock solutions and dilutions.
 *
 * Two independent tools on one page, because they are two halves of the
 * same evening: what to weigh for a concentrate, and what to pipette from
 * concentrates into a batch.
 *
 * The part worth the page is the pipetting floor. A plan calling for 1.8 µL
 * of a 1000× stock is arithmetically correct and practically worthless, and
 * this page computes the intermediate dilution that fixes it rather than
 * only saying so.
 */

import './topbar.ts';
import { batchDocument } from '../core/documents.ts';
import { compound, loadLibrary } from '../core/library.ts';
import { exportActions, pageContext } from './exports.ts';
import { figure } from './figure.ts';
import {
  defaultSterilisation,
  DEFAULT_MINIMUM_PIPETTE_ML,
  planBatch,
  prepareStock,
  type BatchComponent,
  type StockPreparation,
  type Sterilisation,
} from '../core/stock.ts';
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

// --- Tool 1: prepare a stock --------------------------------------------

/** The latest stock preparation, carried into the batch's export. */
interface Latest {
  stock?: StockPreparation;
  refresh?: () => void;
}

/**
 * The provenance entries for a set of source ids, in the shape the
 * block wants.
 *
 * Worth having because the pipetting floor is the project's own choice
 * rather than a figure from anywhere, and a choice the reader never
 * meets is indistinguishable from a fact. It is on the page beside the
 * field that sets it.
 */
function citationsFor(ids: readonly string[]) {
  return [...loadLibrary().sources.values()]
    .filter((source) => ids.includes(source.id))
    .map((source) => ({
      citation: source.citation,
      status: source.status,
      doi: source.doi,
      url: source.url,
    }));
}

function mountPrepare(latest: Latest): void {
  const host = byId('prepare');
  const output = el('div', {});

  const rerender = () => render();

  const picker = selectField({
    label: 'Compound',
    values: ALL_IDS(),
    labels: NAME,
    selected: oneOf(initial, 'compound', ALL_IDS(), 'glucose'),
    onChange: rerender,
  });
  const concentration = numberField({
    label: 'Stock concentration (mmol/L)',
    value: numberFrom(initial, 'strength', 2000),
    onInput: rerender,
  });
  const volume = numberField({
    label: 'Volume to make (mL)',
    value: numberFrom(initial, 'volume', 50),
    onInput: rerender,
  });
  const final = numberField({
    label: 'Final in medium (mmol/L, optional)',
    value: initial.final === '' ? '' : numberFrom(initial, 'final', 111),
    onInput: rerender,
  });

  /** With no stock on the page, none travels with the batch either. */
  function forget(): void {
    latest.stock = undefined;
    latest.refresh?.();
  }

  function render(): void {
    const mmolPerL = Number(concentration.input.value);
    const volumeMl = Number(volume.input.value);
    const finalMmolPerL = Number(final.input.value);
    shareState({
      compound: picker.select.value,
      strength: concentration.input.value,
      volume: volume.input.value,
      final: final.input.value || '0',
    });

    if (!(mmolPerL > 0) || !(volumeMl > 0)) {
      forget();
      replace(
        output,
        el('p', { class: 'error' }, 'Concentration and volume must be positive.'),
      );
      return;
    }

    let stock;
    try {
      stock = prepareStock({
        compound: compound(picker.select.value),
        mmolPerL,
        volumeMl,
        ...(finalMmolPerL > 0 ? { finalMmolPerL } : {}),
      });
    } catch (error) {
      forget();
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

    latest.stock = stock;
    latest.refresh?.();

    const headline =
      stock.millilitres === null
        ? `Weigh ${sig(stock.grams)} g`
        : `Measure ${sig(stock.millilitres)} mL`;

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        headline,
        el(
          'span',
          { class: 'headline-unit' },
          ` made up to ${Number(volumeMl.toPrecision(6))} mL`,
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        stock.millilitres === null
          ? `${stock.compound.spec.name}, ${sig(stock.gPerLitre, 3)} g/L of stock.`
          : `${stock.compound.spec.name} is a liquid, so measure it. ` +
            `The volume weighs ${sig(stock.grams)} g.`,
      ),
      figures([
        ['Molar mass as weighed', `${sig(stock.compound.molarMass)} g/mol`],
        stock.compound.formula.hydration > 0
          ? [
              'Of which water of hydration',
              `${stock.compound.formula.hydration} H\u2082O per formula unit`,
            ]
          : null,
        ['Stock strength', `${sig(stock.gPerLitre, 3)} g/L`],
        stock.foldConcentration === null
          ? null
          : ['Concentration factor', `${sig(stock.foldConcentration, 3)}\u00d7`],
        [
          'Will it dissolve?',
          stock.dissolves === 'yes'
            ? 'Yes, below the recorded solubility'
            : stock.dissolves === 'no'
              ? 'No, above the recorded solubility'
              : 'Not checked, no solubility recorded',
        ],
        [
          'Sterilize by',
          stock.sterilisation === 'filter'
            ? 'Filtration, because heat alters it'
            : 'Autoclaving',
        ],
      ]),
      noteList(
        [...stock.warnings],
        stock.dissolves === 'no' ? 'error' : 'warn',
      ),
      provenanceBlock({
        summary: 'How the mass is computed',
        equation: 'g = (mmol/L \u00d7 L \u00d7 M) / 1000 / purity',
        explanation:
          'M is the molar mass of the compound as supplied, water of ' +
          'hydration included. The hydrate and the anhydrous salt need ' +
          'different masses for the same amount of substance, and the jar ' +
          'is the only place that difference is recorded.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Make a stock'),
    el(
      'div',
      { class: 'row' },
      picker.field,
      concentration.field,
      volume.field,
      final.field,
    ),
    output,
  );
  render();
}

// --- Tool 2: plan a batch ------------------------------------------------

interface Row {
  readonly root: HTMLElement;
  readonly id: HTMLSelectElement;
  readonly stock: HTMLInputElement;
  readonly final: HTMLInputElement;
}

/**
 * At what batch size each component stops being pipettable.
 *
 * The aliquot falls in proportion to the batch; the pipetting floor does
 * not move. So every component has a batch volume below which it needs an
 * intermediate dilution, and the figure shows where each one crosses.
 * Scaling a protocol down is exactly when people get caught by this, and
 * a table of one batch size cannot show it.
 */
function floorFigure(
  components: readonly BatchComponent[],
  volumeMl: number,
  minimumMl: number,
): HTMLElement | null {
  const usable = components.filter(
    (component) =>
      component.stockMmolPerL > 0 &&
      component.finalMmolPerL > 0 &&
      component.finalMmolPerL <= component.stockMmolPerL,
  );
  if (usable.length === 0) return null;

  const low = 1;
  const high = Math.max(2000, volumeMl * 2);
  const steps = 60;

  // In microlitres: the floor is a couple of them and a plot in mL would
  // bunch every interesting curve against the axis.
  const curves = usable.map((component, index) => {
    const points = Array.from({ length: steps + 1 }, (_, step) => {
      const batch = low * (high / low) ** (step / steps);
      return [
        batch,
        (batch * component.finalMmolPerL * 1000) / component.stockMmolPerL,
      ] as const;
    });
    return {
      points,
      tone: (index === 0 ? 'main' : 'soft') as 'main' | 'soft',
      label: component.compound.spec.name,
    };
  });

  const floorUl = minimumMl * 1000;
  const yMax = Math.max(
    floorUl * 8,
    ...curves.flatMap((curve) => curve.points.map(([, y]) => y)),
  );

  return figure(
    [
      {
        title: 'Where an aliquot stops being pipettable',
        x: {
          min: low,
          max: high,
          log: true,
          label: 'Batch volume (mL)',
          ticks: [1, 10, 100, 1000],
          format: (value) => String(Math.round(value)),
        },
        y: {
          min: floorUl / 10,
          max: yMax,
          log: true,
          label: 'Aliquot (\u00b5L)',
          ticks: [
            floorUl / 10,
            floorUl,
            floorUl * 10,
            floorUl * 100,
            floorUl * 1000,
          ].filter((tick) => tick <= yMax),
          format: (value) =>
            value >= 1000
              ? `${Math.round(value / 1000)}k`
              : value >= 1
                ? String(Math.round(value))
                : value.toFixed(1),
        },
        curves,
        // The aliquots of one recipe run close together and in parallel.
        endLabels: true,
        lines: [{ x: volumeMl, tone: 'own', label: 'your batch' }],
        rules: [
          {
            y: floorUl,
            tone: 'soft',
            label: 'the pipetting floor',
          },
        ],
        marks: [],
        read: (x) => `a ${Math.round(x)} mL batch`,
      },
    ],
    'Aliquot volume against batch volume for each component, with the ' +
      'pipetting floor marked.',
    'Each aliquot falls in proportion to the batch; the floor does not ' +
      'move. Where a curve crosses it, that component needs an ' +
      'intermediate dilution. Scaling a protocol down is when this bites.',
  );
}

function mountBatch(latest: Latest): void {
  const host = byId('batch');
  const output = el('div', {});
  const rowHost = el('div', { class: 'ingredient-rows' });
  const rows: Row[] = [];

  const rerender = () => render();

  const volume = numberField({
    label: 'Batch volume (mL)',
    value: numberFrom(initial, 'batch', 1000),
    onInput: rerender,
  });
  const floor = numberField({
    label: 'Smallest accurate pipette volume (\u00b5L)',
    value: numberFrom(initial, 'floor', DEFAULT_MINIMUM_PIPETTE_ML * 1000),
    onInput: rerender,
  });

  function addRow(id: string, stock: number, final: number): void {
    const idSelect = selectField({
      label: 'Compound',
      values: ALL_IDS(),
      labels: NAME,
      selected: id,
      onChange: rerender,
    }).select;
    const stockInput = el('input', {
      type: 'number',
      value: String(stock),
      min: '0',
      step: 'any',
      'aria-label': 'Stock mmol/L',
      oninput: rerender,
    });
    const finalInput = el('input', {
      type: 'number',
      value: String(final),
      min: '0',
      step: 'any',
      'aria-label': 'Final mmol/L',
      oninput: rerender,
    });
    const root = el(
      'div',
      { class: 'ingredient-row' },
      idSelect,
      stockInput,
      finalInput,
      removeButton('Remove this component', () => {
        const index = rows.findIndex((r) => r.root === root);
        if (index >= 0) rows.splice(index, 1);
        root.remove();
        render();
      }),
    );
    rows.push({ root, id: idSelect, stock: stockInput, final: finalInput });
    rowHost.appendChild(root);
  }

  function render(): void {
    const volumeMl = Number(volume.input.value);
    const minimumPipetteMl = Number(floor.input.value) / 1000;
    shareState({
      batch: volume.input.value,
      floor: floor.input.value,
      parts: joinRows(rows.map((row) => [row.id.value, row.stock.value, row.final.value])),
    });

    const components: BatchComponent[] = rows.map((row) => ({
      compound: compound(row.id.value),
      stockMmolPerL: Number(row.stock.value),
      finalMmolPerL: Number(row.final.value),
    }));

    if (components.length === 0) {
      replace(output, el('p', { class: 'muted' }, 'Add a component.'));
      return;
    }

    let plan;
    try {
      plan = planBatch({ volumeMl, components, minimumPipetteMl });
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

    const group = (which: Sterilisation): Child =>
      plan[which].length === 0
        ? null
        : el(
            'div',
            { class: 'subpanel' },
            el(
              'h3',
              {},
              which === 'autoclave'
                ? 'Autoclave together'
                : 'Add by filtration, after cooling below 50 \u00b0C',
            ),
            el(
              'ol',
              { class: 'card-list' },
              ...plan[which].map((aliquot) =>
                el(
                  'li',
                  {},
                  el('strong', {}, aliquot.compound.spec.name),
                  el(
                    'div',
                    { class: 'card-amount' },
                    `${sig(aliquot.volumeMl)} mL of the ` +
                      `${sig(aliquot.stockMmolPerL, 4)} mmol/L stock`,
                    el(
                      'span',
                      { class: 'card-check' },
                      `, 1:${sig(aliquot.fold, 3)}`,
                    ),
                  ),
                  ...aliquot.warnings.map((warning) =>
                    el('div', { class: 'card-flag' }, warning),
                  ),
                  aliquot.intermediate === null
                    ? null
                    : el(
                        'div',
                        { class: 'intermediate' },
                        el('strong', {}, 'Use an intermediate: '),
                        `dilute the stock 1:${aliquot.intermediate.fold} ` +
                          `(${sig(aliquot.intermediate.fromStockMl)} mL stock ` +
                          `+ ${sig(aliquot.intermediate.diluentMl)} mL water ` +
                          `= ${aliquot.intermediate.makeVolumeMl} mL at ` +
                          `${sig(aliquot.intermediate.mmolPerL, 4)} mmol/L), ` +
                          `then take ` +
                          `${(aliquot.intermediate.aliquotMl * 1000).toFixed(1)} \u00b5L.`,
                      ),
                ),
              ),
            ),
          );

    latest.refresh = render;

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        plan.diluentMl < 0 ? 'It does not fit' : `${sig(plan.diluentMl)} mL`,
        plan.diluentMl < 0
          ? null
          : el('span', { class: 'headline-unit' }, ' of water or base medium'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        plan.diluentMl < 0
          ? `The aliquots below exceed the batch by ${sig(-plan.diluentMl)} mL.`
          : `plus the aliquots below, to ${Number(volumeMl.toPrecision(6))} mL in total.`,
      ),
      group('autoclave'),
      group('filter'),
      floorFigure(components, volumeMl, minimumPipetteMl),
      el('h2', {}, 'Warnings'),
      noteList(
        [...plan.warnings],
        plan.aliquots.some((a) => a.belowPipetteFloor) ? 'error' : 'warn',
      ),
      provenanceBlock({
        summary: 'How the intermediate dilution is chosen',
        equation:
          'aliquot = batch \u00d7 final / stock;  ' +
          'intermediate fold = stock / (final \u00d7 batch / target aliquot)',
        explanation:
          'The smallest round dilution that lifts the aliquot to ten times ' +
          'the pipetting floor, falling back to one that merely clears it. ' +
          'Ten times rather than the minimum because landing exactly on the ' +
          'floor puts the aliquot at the least accurate volume the pipette ' +
          'delivers, which defeats the purpose. A dilution steeper than ' +
          '100-fold is flagged for splitting into two steps.',
        citations: citationsFor(['pipetting-floor-convention']),
      }),
      exportActions(
        batchDocument(
          plan,
          pageContext(),
          latest.stock === undefined ? [] : [latest.stock],
        ),
      ),
    );
  }

  replace(
    host,
    el('h3', {}, 'Plan a batch'),
    el('div', { class: 'row' }, volume.field, floor.field),
    el(
      'p',
      { class: 'muted' },
      'Each row is a component: the compound, the concentration of the ' +
        'stock you have, and the concentration you want in the finished ' +
        'medium, both in mmol/L.',
    ),
    el(
      'div',
      { class: 'ingredient-row ingredient-head', 'aria-hidden': 'true' },
      el('span', {}, 'Compound'),
      el('span', {}, 'Stock, mmol/L'),
      el('span', {}, 'Final, mmol/L'),
    ),
    rowHost,
    el(
      'div',
      { class: 'actions' },
      addButton('Add a component', () => {
        addRow('glucose', 2000, 111);
        render();
      }),
    ),
    output,
  );

  const known = new Set(ALL_IDS());
  for (const [id, stock, final] of rowsFrom(
    initial,
    'parts',
    3,
    (row) => known.has(row[0]),
    [
      ['glucose', '2000', '111'],
      ['ammonium-chloride', '1000', '18.7'],
      ['potassium-phosphate-monobasic', '1000', '22'],
      ['magnesium-sulfate-heptahydrate', '1000', '2'],
    ],
  )) {
    addRow(id, Number(stock), Number(final));
  }
  render();
}

export function mount(): void {
  followAddress();
  const latest: Latest = {};
  mountPrepare(latest);
  mountBatch(latest);
  // Shown so the heat-labile default is visible rather than surprising.
  const sugars = [...loadLibrary().compounds.values()]
    .filter((c) => defaultSterilisation(c) === 'filter')
    .map((c) => c.spec.name);
  replace(
    byId('sterilisation-note'),
    el(
      'p',
      { class: 'muted' },
      `Filter-sterilized by default (${sugars.length} of ` +
        `${loadLibrary().compounds.size} compounds): sugars, polyols, amino ` +
        `acids and neat liquids. Autoclaving a sugar caramelizes it and, ` +
        `with an ammonium or amino nitrogen source present, drives the ` +
        `Maillard reaction, which consumes some of the carbon you just ` +
        `measured out.`,
    ),
  );
}

mount();
