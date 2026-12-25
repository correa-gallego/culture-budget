/**
 * Designing the experiment, which is the half of the work that happens
 * before anything is measured and that almost no public tool touches.
 *
 * The published software in this area is overwhelmingly post hoc: it
 * takes a plate reader file and fits growth curves. That is useful and
 * well served. What is not served is the arithmetic that decides whether
 * the plate reader file will be worth anything: how many replicates the
 * comparison needs, how the concentrations should be spaced, and where on
 * the plate each one goes.
 *
 * Three tools, and they answer in the order the questions actually arise:
 *
 *   series       the concentrations, and the pipetting that builds them
 *   layout       which well each replicate goes in, randomised and seeded
 *   replicates   whether the design can see what it is looking for
 *
 * The well map exports in the long shape a growth-curve package merges
 * against its reader output, so the design made here is the design the
 * analysis reads, without anybody retyping a plate map.
 */

import './topbar.ts';
import { designDocument } from '../core/documents.ts';
import { loadLibrary } from '../core/library.ts';
import { exportActions, exportGroup, pageContext } from './exports.ts';
import { figure, niceTicks } from './figure.ts';
import {
  blankDrift,
  joinToLayout,
  measuredVariation,
  mergedRows,
  parsePlateReader,
  type MeasuredVariation,
  type ParsedPlate,
  type PlateJoin,
} from '../core/plates.ts';
import {
  blockAcrossPlates,
  crossFactors,
  detectableEffect,
  dilutionPlan,
  replicatesNeeded,
  series,
  seriesFoldStep,
  type BlockedDesign,
  type DilutionStep,
  type EdgePolicy,
  type FactorSpec,
  type PlateLayout,
  type ReplicatePlan,
  type SeriesSpec,
} from '../core/design.ts';
import {
  byId,
  copyToClipboard,
  download,
  el,
  fileButton,
  noteList,
  numberField,
  provenanceBlock,
  replace,
  reportOnButton,
  selectField,
  sig,
  svg,
} from './dom.ts';
import {
  followAddress,
  numberFrom,
  oneOf,
  readState,
  writeState,
} from './state.ts';

/**
 * Whatever the reader has filled in, so one export carries the parts of
 * the design that exist rather than demanding all three.
 */
interface Latest {
  spec?: SeriesSpec;
  concentrations?: readonly number[];
  unit?: string;
  steps?: readonly DilutionStep[];
  volumeUnit?: string;
  layout?: PlateLayout;
  /** Every plate the design needs, which is one whenever it fits. */
  plates?: readonly PlateLayout[];
  plateRows?: number;
  /** The treatments in the order the map numbers them. */
  treatments?: readonly string[];
  /** Spread measured from a reader file, when one has been pasted. */
  variation?: number;
  plateColumns?: number;
  plan?: ReplicatePlan;
  planInputs?: {
    effect: number;
    coefficientOfVariation: number;
    power: number;
    comparisons: number;
  };
  detectable?: number;
  detectableAt?: number;
}

/**
 * The whole page's state in the fragment, written once.
 *
 * The three tools write their own slice of it and then ask for the
 * address to be rebuilt, because `writeState` replaces the fragment
 * entirely and three independent writers would each erase the other two.
 *
 * This page is the one where a shareable address earns its keep. A plate
 * layout is random, and the only thing that makes a random layout
 * reproducible is the seed; a URL carries the seed, the treatments, the
 * plate and the edge policy together, so "the layout we used" is a link
 * rather than a screenshot.
 */
const address: Record<string, string> = {};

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

function syncAddress(slice: Readonly<Record<string, string>>): void {
  Object.assign(address, slice);
  writeState(address);
}

const initial = readState();

/** Past these a slip of the keyboard would freeze the page it was made on. */
const MOST = { points: 384, wells: 3840 } as const;

// --- Concentration series ------------------------------------------------

function mountSeries(latest: Latest, refresh: () => void): void {
  const host = byId('series');
  const output = el('div', {});
  const rerender = () => render();

  const top = numberField({
    label: 'Highest concentration',
    value: numberFrom(initial, 'top', 100),
    step: 'any',
    onInput: rerender,
  });
  const bottom = numberField({
    label: 'Lowest, not counting zero',
    value: numberFrom(initial, 'bottom', 0.1),
    step: 'any',
    onInput: rerender,
  });
  const steps = numberField({
    label: 'Points',
    value: numberFrom(initial, 'steps', 8),
    min: '2',
    step: '1',
    onInput: rerender,
  });
  const mode = selectField<'log' | 'linear'>({
    label: 'Spacing',
    values: ['log', 'linear'],
    labels: (value) => (value === 'log' ? 'Logarithmic' : 'Linear'),
    selected: oneOf(initial, 'mode', ['log', 'linear'] as const, 'log'),
    onChange: rerender,
  });
  const unit = selectField({
    label: 'Unit',
    values: ['mg/L', 'g/L', 'mM', '\u00b5M', '%'],
    labels: (value) => (value === '%' ? '% (w/v)' : value),
    selected: oneOf(
      initial,
      'unit',
      ['mg/L', 'g/L', 'mM', '\u00b5M', '%'] as const,
      'mg/L',
    ),
    onChange: rerender,
  });
  const stock = numberField({
    label: 'Stock concentration',
    value: numberFrom(initial, 'stock', 1000),
    step: 'any',
    onInput: rerender,
  });
  const finalVolume = numberField({
    label: 'Volume of each point (mL)',
    value: numberFrom(initial, 'pointVolume', 5),
    step: 'any',
    onInput: rerender,
  });
  const strategy = selectField<'direct' | 'serial'>({
    label: 'Dilute',
    values: ['direct', 'serial'],
    labels: (value) =>
      value === 'direct' ? 'Each point from the stock' : 'Each point from the one above',
    selected: oneOf(initial, 'strategy', ['direct', 'serial'] as const, 'direct'),
    onChange: rerender,
  });
  const minimumVolume = numberField({
    label: 'Smallest accurate transfer (mL)',
    value: numberFrom(initial, 'floor', 0.002),
    step: 'any',
    onInput: rerender,
  });
  const zero = el('input', {
    type: 'checkbox',
    id: 'include-zero',
    checked: initial.zero !== 'no',
    onchange: rerender,
  }) as HTMLInputElement;

  function render(): void {
    syncAddress({
      top: top.input.value,
      bottom: bottom.input.value,
      steps: steps.input.value,
      mode: mode.select.value,
      unit: unit.select.value,
      zero: zero.checked ? 'yes' : 'no',
      stock: stock.input.value,
      pointVolume: finalVolume.input.value,
      strategy: strategy.select.value,
      floor: minimumVolume.input.value,
    });

    const spec: SeriesSpec = {
      top: Number(top.input.value),
      bottom: Number(bottom.input.value),
      steps: Number(steps.input.value),
      mode: mode.select.value as 'log' | 'linear',
      includeZero: zero.checked,
    };

    let concentrations: readonly number[];
    let plan: readonly DilutionStep[];
    try {
      if (spec.steps > MOST.points) {
        throw new Error(`A series of more than ${MOST.points} points is not drawn here.`);
      }
      concentrations = series(spec);
      plan = dilutionPlan({
        stockConcentration: Number(stock.input.value),
        targets: concentrations,
        finalVolume: Number(finalVolume.input.value),
        minimumPipetteVolume: Number(minimumVolume.input.value),
        strategy: strategy.select.value as 'direct' | 'serial',
      });
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      latest.concentrations = undefined;
      latest.steps = undefined;
      refresh();
      return;
    }

    latest.spec = spec;
    latest.concentrations = concentrations;
    latest.unit = unit.select.value;
    latest.steps = plan;
    latest.volumeUnit = 'mL';
    refresh();

    const fold = spec.mode === 'log' ? seriesFoldStep(spec) : null;
    const flagged = plan.flatMap((step) => step.warnings);

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        fold === null ? sig(spec.top / spec.steps, 3) : sig(fold, 3),
        el(
          'span',
          { class: 'headline-unit' },
          fold === null ? ` ${unit.select.value} between points` : '-fold between points',
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        `${concentrations.length} points, from ${sig(spec.top, 3)} down to ` +
          `${sig(spec.bottom, 3)} ${unit.select.value}.` +
          // The zero control is a point of the series and not a row of the
          // pipetting plan, because there is nothing to pipette into it.
          // Saying so is the difference between a table that looks short
          // by one and a table that is right.
          (spec.includeZero === true
            ? ` The last is a zero control, which takes diluent only, so ` +
              `the plan below has ${plan.length} rows rather than ` +
              `${concentrations.length}.`
            : '') +
          (spec.mode === 'linear'
            ? ' A linear series spends most of its points where the response ' +
              'has already saturated; a logarithmic one spaces them evenly in ' +
              'the variable growth responds to.'
            : ''),
      ),
      planTable(plan, unit.select.value),
      noteList(sayOnce(flagged), flagged.length > 0 ? 'warn' : 'info'),
      provenanceBlock({
        summary: 'Why the spacing matters more than the endpoints',
        equation:
          'c_i = c_top (c_bottom / c_top)^(i / (n-1)),  i = 0 ... n-1',
        explanation:
          'A dose response is a curve in the logarithm of concentration, ' +
          'which is why a log series is almost always right: it puts the ' +
          'points where the curve is changing. A linear series over the ' +
          'same range puts half of them above the midpoint, where most ' +
          'responses have flattened, and leaves the rising part of the ' +
          'curve with two or three points to define it. Diluting each ' +
          'point from the stock rather than from the point above costs ' +
          'more stock and buys independence: a serial dilution carries ' +
          'every earlier pipetting error forward into every later point, ' +
          'so its errors are correlated down the whole series and a ' +
          'single bad transfer tilts the entire curve.',
      
        citations: citationsFor(['pipetting-floor-convention']),
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Concentration series'),
    el(
      'p',
      { class: 'muted' },
      'The concentrations, and what to pipette to get them.',
    ),
    el('div', { class: 'row' }, top.field, bottom.field, steps.field, unit.field),
    el(
      'div',
      { class: 'row' },
      mode.field,
      el(
        'label',
        { class: 'checkbox', for: 'include-zero' },
        zero,
        el('span', {}, 'Add a zero control'),
      ),
    ),
    el('div', { class: 'row' }, stock.field, finalVolume.field, strategy.field, minimumVolume.field),
    output,
  );
  render();
}

/**
 * Notes that differ only in their first sentence, as one note: the first
 * sentences in turn and then the advice they share, said once.
 */
function sayOnce(notes: readonly string[]): readonly string[] {
  const byAdvice = new Map<string, string[]>();
  for (const note of notes) {
    const end = note.indexOf('. ') + 1;
    const first = end === 0 ? note : note.slice(0, end);
    const advice = end === 0 ? '' : note.slice(end);
    byAdvice.set(advice, [...(byAdvice.get(advice) ?? []), first]);
  }
  return [...byAdvice].map(([advice, firsts]) => firsts.join(' ') + advice);
}

function planTable(
  plan: readonly DilutionStep[],
  unit: string,
): HTMLElement {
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
          el(
            'th',
            { scope: 'col' },
            el('span', { class: 'col-label' }, 'Target'),
            el('span', { class: 'col-unit' }, unit),
          ),
          el(
            'th',
            { scope: 'col' },
            el('span', { class: 'col-label' }, 'Transfer'),
            el('span', { class: 'col-unit' }, 'mL'),
          ),
          el(
            'th',
            { scope: 'col' },
            el('span', { class: 'col-label' }, 'Diluent'),
            el('span', { class: 'col-unit' }, 'mL'),
          ),
          el(
            'th',
            { scope: 'col' },
            el('span', { class: 'col-label' }, 'From'),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        ...plan.map((step) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, sig(step.targetConcentration, 3)),
            el(
              'td',
              { class: step.warnings.length > 0 ? 'card-flag' : 'primary' },
              sig(step.transferVolume, 3),
            ),
            el('td', {}, sig(step.diluentVolume, 3)),
            el('td', {}, step.from === 'stock' ? 'stock' : 'the point above'),
          ),
        ),
      ),
    ),
  );
}

// --- Plate layout ---------------------------------------------------------

/** Treatments a tone can tell apart; the next ones take an inner ring. */
const TONES = 5;

/** The classes of a treatment's well, on the map and in the key alike. */
function toneOf(number: number): string {
  return `plate__well plate__well--tone${((number - 1) % TONES) + 1}`;
}

/** One well, centred, with whatever tells its content apart in one ink. */
function wellMark(
  cx: number,
  cy: number,
  r: number,
  content: number | 'water' | 'empty',
): SVGElement[] {
  if (content === 'empty') return [svg('circle', { class: 'plate__none', cx, cy, r: 1.3 })];
  if (content === 'water') return [svg('circle', { class: 'plate__water', cx, cy, r })];
  const dark = (content - 1) % TONES >= 3;
  return [
    svg('circle', { class: toneOf(content), cx, cy, r }),
    ...(Math.floor((content - 1) / TONES) % 2 === 1
      ? [svg('circle', { class: `plate__again${dark ? ' plate__again--on-dark' : ''}`, cx, cy, r: r - 2.2 })]
      : []),
    svg(
      'text',
      { class: `plate__index${dark ? ' plate__index--on-dark' : ''}`, x: cx, y: cy, dy: '0.36em', 'text-anchor': 'middle' },
      String(content),
    ),
  ];
}

type Well = PlateLayout['wells'][number];

/** The plate as it is to be filled. */
function designedMark(treatments: readonly string[], water: boolean) {
  const index = new Map(treatments.map((name, i) => [name, i + 1]));
  return (well: Well, cx: number, cy: number, r: number): SVGElement[] =>
    wellMark(
      cx,
      cy,
      r,
      well.treatment !== null
        ? (index.get(well.treatment) ?? 'empty')
        : well.isEdge && water
          ? 'water'
          : 'empty',
    );
}

/**
 * The same plate as it came back.
 *
 * On the map above a tone names a treatment. Here it is the reading, from
 * paper at zero to ink at the highest well, and only the number still says
 * which treatment it was. Replicates that agree are therefore wells with the
 * same number and the same gray, and a gradient across the plate shows as a
 * gradient. Before there is a file the wells are outlines, waiting; a well
 * that was assigned and is not in the file stays one, in the color of a fault.
 */
function returnedMark(
  treatments: readonly string[],
  readings: ReadonlyMap<string, number> | null,
  highest: number,
) {
  const index = new Map(treatments.map((name, i) => [name, i + 1]));
  return (well: Well, cx: number, cy: number, r: number): SVGElement[] => {
    const value = readings?.get(well.label);
    const number = well.treatment === null ? undefined : index.get(well.treatment);
    if (value === undefined && number === undefined) {
      return [svg('circle', { class: 'plate__none', cx, cy, r: 1.3 })];
    }
    const depth =
      value === undefined || highest <= 0 ? 0 : Math.min(1, Math.max(0, value / highest));
    const shade = Math.round(240 - 210 * depth);
    const state = value !== undefined ? 'read' : readings === null ? 'waiting' : 'absent';
    return [
      svg(
        'circle',
        {
          class: `plate__${state}`,
          cx,
          cy,
          r,
          fill: value === undefined ? undefined : `rgb(${shade} ${shade} ${shade})`,
        },
        value === undefined
          ? null
          : svg('title', {}, `${well.label}, ${well.treatment ?? 'no treatment'}, ${sig(value, 4)}`),
      ),
      number === undefined
        ? null
        : svg(
            'text',
            {
              class: `plate__index${depth > 0.55 ? ' plate__index--on-dark' : ''}${state === 'waiting' ? ' plate__index--waiting' : ''}`,
              x: cx,
              y: cy,
              dy: '0.36em',
              'text-anchor': 'middle',
            },
            String(number),
          ),
    ].filter((node): node is SVGElement => node !== null);
  };
}

/** A drawing that is made again whenever its place changes width. */
function fitted(host: HTMLElement): (draw: ((available: number) => void) | null) => void {
  let current: ((available: number) => void) | null = null;
  let drawnAt = 0;
  new ResizeObserver(([entry]) => {
    const available = Math.floor(entry.contentRect.width);
    if (available === drawnAt || available === 0) return;
    drawnAt = available;
    current?.(available);
  }).observe(host);
  return (draw) => {
    current = draw;
    if (draw === null) replace(host);
    else draw(drawnAt || Math.floor(host.clientWidth) || 360);
  };
}

const CELL = { smallest: 22, largest: 36 } as const;

/**
 * The plate, drawn.
 *
 * A table of 96 wells is unreadable and a drawing of them is obvious at a
 * glance, which is the whole argument for this figure: the thing a reader
 * needs to check is that no treatment has ended up in a stripe or a
 * corner, and that is a question about shape.
 *
 * The number says which treatment it is and the tone lets the eye follow
 * one. There are five tones because that is how many grays stay apart in
 * black ink; from the sixth treatment they return with an inner ring. A
 * well to fill with water is an open circle and a well with nothing in it
 * is a point, because at the bench those are different instructions. The
 * outline has its corner cut at A1, as the plate does.
 *
 * Below the smallest cell that holds a number the map keeps its size and
 * scrolls, since a map without numbers is only a pattern.
 */
function plateMap(
  layout: PlateLayout,
  rows: number,
  columns: number,
  available: number,
  description: string,
  mark: (well: Well, cx: number, cy: number, r: number) => SVGElement[],
): SVGElement {
  const margin = { top: 24, right: 1, bottom: 1, left: 24 };
  // Between the wells and the outline there is a fifth of a well each side.
  const cell = Math.max(
    CELL.smallest,
    Math.min(
      CELL.largest,
      (available - margin.left - margin.right) / (columns + 0.4),
    ),
  );
  const rim = cell * 0.2;
  const width = margin.left + margin.right + cell * columns + 2 * rim;
  const height = margin.top + margin.bottom + cell * rows + 2 * rim;
  const across = (column: number) => margin.left + rim + cell * (column + 0.5);
  const down = (row: number) => margin.top + rim + cell * (row + 0.5);
  const corner = cell * 0.66;
  const bend = cell * 0.25;

  return svg(
    'svg',
    {
      class: 'plate',
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      role: 'img',
      'aria-label': description,
    },
    svg('path', {
      class: 'plate__outline',
      d:
        `M${margin.left + corner} ${margin.top}H${width - margin.right - bend}` +
        `q${bend} 0 ${bend} ${bend}V${height - margin.bottom - bend}` +
        `q0 ${bend} ${-bend} ${bend}H${margin.left + bend}` +
        `q${-bend} 0 ${-bend} ${-bend}V${margin.top + corner}Z`,
    }),
    Array.from({ length: columns }, (_, column) =>
      svg(
        'text',
        {
          x: across(column),
          y: margin.top - 8,
          'text-anchor': 'middle',
        },
        String(column + 1),
      ),
    ),
    Array.from({ length: rows }, (_, row) =>
      svg(
        'text',
        {
          x: margin.left - 9,
          y: down(row),
          dy: '0.36em',
          'text-anchor': 'end',
        },
        String.fromCharCode(65 + row),
      ),
    ),
    layout.wells.map((well) =>
      mark(well, across(well.column), down(well.row), cell * 0.4),
    ),
  );
}

/** The key: the same wells as on the map, each beside what it holds. */
function plateKey(
  layout: PlateLayout,
  treatments: readonly string[],
  water: boolean,
): HTMLElement {
  const entry = (content: number | 'water' | 'empty', name: string) =>
    el(
      'li',
      {},
      svg(
        'svg',
        { class: 'plate', viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true' },
        wellMark(12, 12, 11, content),
      ),
      name,
    );
  const vacant = layout.wells.filter((well) => well.treatment === null);
  const ring = vacant.filter((well) => well.isEdge && water);
  const entries = [
    ...treatments.map((name, i) => entry(i + 1, name)),
    ...(ring.length === 0 ? [] : [entry('water', 'Sterile water')]),
    ...(ring.length === vacant.length ? [] : [entry('empty', 'Empty')]),
  ];
  // One column while it is no taller than the map beside it.
  return el(
    'ol',
    { class: entries.length > 9 ? 'plate-key plate-key--long' : 'plate-key' },
    ...entries,
  );
}

/** The same map as a list, for paper: it prints and is not shown on screen. */
function wellTable(layout: PlateLayout, water: boolean): HTMLElement {
  return el(
    'table',
    { class: 'results wells print-only' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', { scope: 'col' }, 'Well'),
        el('th', { scope: 'col' }, 'Contents'),
      ),
    ),
    ...Array.from({ length: Math.max(...layout.wells.map((w) => w.row)) + 1 }, (_, row) =>
      el(
        'tbody',
        {},
        ...layout.wells
          .filter((well) => well.row === row)
          .map((well) =>
            el(
              'tr',
              {},
              el('th', { scope: 'row' }, well.label),
              el(
                'td',
                { class: well.treatment === null ? '' : 'primary' },
                well.treatment ?? (well.isEdge && water ? 'Sterile water' : 'Empty'),
              ),
            ),
          ),
      ),
    ),
  );
}

/**
 * Read the treatment box as either a list or a crossed design.
 *
 * A line with a colon is a factor and its levels, so
 *
 *     Carbon: glucose, glycerol, acetate
 *     Temperature: 25 C, 37 C
 *
 * is six treatments. A line without one is a treatment, so the plain
 * list keeps working exactly as before and nobody has to learn a
 * syntax to use the page. Mixing the two forms is a mistake rather than
 * a feature, so a box with any factor line in it treats every line as a
 * factor and a line without levels becomes a factor with one.
 */
function readFactors(text: string): {
  readonly factors: readonly FactorSpec[];
  readonly treatments: readonly string[];
} {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0) return { factors: [], treatments: [] };

  if (!lines.some((line) => line.includes(':'))) {
    return {
      factors: [{ name: 'Treatment', levels: lines }],
      treatments: lines,
    };
  }

  const factors: FactorSpec[] = [];
  for (const line of lines) {
    const colon = line.indexOf(':');
    const name = colon === -1 ? line : line.slice(0, colon).trim();
    const levels = (colon === -1 ? line : line.slice(colon + 1))
      .split(',')
      .map((level) => level.trim())
      .filter((level) => level !== '');
    if (levels.length === 0) continue;
    factors.push({ name: name === '' ? 'Factor' : name, levels });
  }
  if (factors.length === 0) return { factors: [], treatments: [] };
  return {
    factors,
    treatments: crossFactors(factors).map((treatment) => treatment.label),
  };
}

function mountLayout(latest: Latest, refresh: () => void): void {
  const host = byId('layout');
  const output = el('div', {});
  // One figure per plate. A design that outgrows a plate is drawn as the
  // several plates it will actually be, because a reader who is shown one
  // map will set up one plate.
  const mapHost = el('div', {});
  const show = fitted(mapHost);
  const clearMap = () => show(null);
  const rerender = () => render();

  const PLATES: Readonly<Record<string, string>> = {
    '8x12': '96-well (8 \u00d7 12)',
    '4x6': '24-well (4 \u00d7 6)',
    '3x4': '12-well (3 \u00d7 4)',
    '2x3': '6-well (2 \u00d7 3)',
    '16x24': '384-well (16 \u00d7 24)',
  };
  const format = selectField({
    label: 'Plate',
    values: Object.keys(PLATES),
    labels: (value) => PLATES[value],
    selected:
      initial.plate !== undefined && initial.plate in PLATES
        ? initial.plate
        : '8x12',
    onChange: rerender,
  });
  const replicates = numberField({
    label: 'Replicates of each',
    value: numberFrom(initial, 'reps', 6),
    min: '1',
    step: '1',
    onInput: rerender,
  });
  const EDGE_LABEL: Readonly<Record<EdgePolicy, string>> = {
    'fill-with-water': 'Leave empty, fill with water',
    'leave-empty': 'Leave empty and dry',
    use: 'Put samples in it',
  };
  const edge = selectField<EdgePolicy>({
    label: 'Outer ring',
    values: ['fill-with-water', 'leave-empty', 'use'],
    labels: (value) => EDGE_LABEL[value],
    selected: oneOf(
      initial,
      'edge',
      ['fill-with-water', 'leave-empty', 'use'] as const,
      'fill-with-water',
    ),
    onChange: rerender,
  });
  const seed = numberField({
    label: 'Seed',
    value: numberFrom(initial, 'seed', 1),
    min: '0',
    step: '1',
    onInput: rerender,
  });
  const names = el('textarea', {
    rows: 5,
    'aria-label': 'Treatments, or factors to cross, one per line',
    oninput: rerender,
  }) as HTMLTextAreaElement;
  // The treatments travel in the address as newline-separated text, which
  // URLSearchParams encodes, so a name may contain a comma without the
  // list splitting in the wrong place.
  names.value =
    initial.treatments ?? 'Control\nGlucose\nGlycerol\nEthanol\nAcetate';

  function render(): void {
    syncAddress({
      plate: format.select.value,
      reps: replicates.input.value,
      edge: edge.select.value,
      seed: seed.input.value,
      treatments: names.value,
    });

    const [rows, columns] = format.select.value.split('x').map(Number);
    const { factors, treatments } = readFactors(names.value);

    if (treatments.length === 0) {
      replace(output, el('p', { class: 'muted' }, 'Name at least one treatment.'));
      clearMap();
      latest.layout = undefined;
      refresh();
      return;
    }

    let design: BlockedDesign;
    try {
      if (treatments.length * Number(replicates.input.value) > MOST.wells) {
        throw new Error(
          `More than ${MOST.wells} wells of sample are not laid out here. ` +
            `Lower the replicates or split the experiment.`,
        );
      }
      design = blockAcrossPlates({
        rows,
        columns,
        treatments,
        replicates: Number(replicates.input.value),
        edgePolicy: edge.select.value as EdgePolicy,
        seed: Number(seed.input.value),
      });
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      clearMap();
      latest.layout = undefined;
      refresh();
      return;
    }

    // The record and the exports carry the first plate, which is the
    // whole design whenever it fits on one. Where it does not, the well
    // map below lists every plate.
    latest.layout = design.plates[0];
    latest.plates = design.plates;
    latest.plateRows = rows;
    latest.plateColumns = columns;
    latest.treatments = treatments;
    refresh();

    const water = edge.select.value === 'fill-with-water';
    show((available) => {
      replace(
        mapHost,
        ...design.plates.map((plate, index) =>
          el(
            'figure',
            { class: 'plate-figure' },
            design.plates.length === 1
              ? null
              : el('figcaption', {}, `Plate ${index + 1} of ${design.plates.length}, seed ${plate.seed}`),
            el(
              'div',
              { class: 'plate-map' },
              plateMap(
                plate,
                rows,
                columns,
                available,
                `Map of the plate, ${rows} rows by ${columns} columns. ` +
                  'The table that prints and exports lists it well by well.',
                designedMark(treatments, water),
              ),
            ),
            index === 0 ? plateKey(plate, treatments, water) : null,
          ),
        ),
      );
    });

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        design.plates.length === 1
          ? String(design.plates[0].requiredWells)
          : String(design.plates.length),
        el(
          'span',
          { class: 'headline-unit' },
          design.plates.length === 1
            ? ` of ${design.plates[0].usableWells} available wells used`
            : ' plates, each carrying every treatment',
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        (factors.length > 1
          ? `${factors.length} factors crossed into ${treatments.length} ` +
            `treatments \u00d7 `
          : `${treatments.length} treatments \u00d7 `) +
          `${replicates.input.value} replicates, placed at random from seed ` +
          `${seed.input.value}. The same seed and the same inputs give this ` +
          `exact map again.`,
      ),
      noteList(
        [...design.notes, ...design.plates[0].notes],
        design.verdict === 'single-plate' ? 'info' : 'warn',
      ),
      ...design.plates.map((plate, index) =>
        el(
          'div',
          {},
          design.plates.length === 1
            ? null
            : el('h3', {}, `Plate ${index + 1} of ${design.plates.length}`),
          wellTable(plate, water),
        ),
      ),
      provenanceBlock({
        summary: 'Why the positions are shuffled, and why the seed is kept',
        equation:
          'treatments \u00d7 replicates \u2264 wells available under the edge policy',
        explanation:
          'Randomizing the allocation is what licenses the error estimate. ' +
          'If treatments sit in a tidy order, then position and treatment ' +
          'vary together and any gradient across the plate -- evaporation ' +
          'at the edges, a temperature slope in the incubator, the order ' +
          'the wells were filled in -- is indistinguishable from the ' +
          'treatment effect. Shuffling does not remove the gradient; it ' +
          'makes the gradient add to the residual rather than to the ' +
          'difference between treatments. The seed is recorded so the ' +
          'shuffle can be regenerated. A randomization nobody can ' +
          'reproduce is a randomization nobody can check.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Plate layout'),
    el(
      'p',
      { class: 'muted' },
      'Treatments placed at random, with the outer ring handled on purpose ' +
        'rather than by accident.',
    ),
    el('div', { class: 'row' }, format.field, replicates.field, edge.field, seed.field),
    el(
      'div',
      { class: 'field' },
      el("label", { for: "treatment-names" }, "Treatments, one per line, or factors to cross"),
      names,
    ),
    mapHost,
    output,
  );
  names.id = 'treatment-names';
  render();
}

// --- Replicates -----------------------------------------------------------

/**
 * What the replicates buy, across the range anybody actually runs.
 *
 * The curve is the smallest difference detectable at 80% power, against
 * replicates per group, at the spread the reader entered. It exists
 * because the single most common design in this field is triplicate, and
 * the single most common surprise is what triplicate can and cannot see.
 *
 * Every point is a real power calculation from the non-central t, not a
 * 1/sqrt(n) sketch.
 */
function replicateFigure(
  coefficientOfVariation: number,
  power: number,
  alpha: number,
  comparisons: number,
  chosen: number | null,
): HTMLElement {
  const counts = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
  const points = counts.map((n) => {
    const effect = detectableEffect({
      replicates: n,
      coefficientOfVariation,
      power,
      alpha,
      comparisons,
    });
    return [n, Math.min(220, effect * 100)] as const;
  });
  const reference = counts.map((n) => {
    const effect = detectableEffect({
      replicates: n,
      coefficientOfVariation: coefficientOfVariation / 2,
      power,
      alpha,
      comparisons,
    });
    return [n, Math.min(220, effect * 100)] as const;
  });
  const ceiling = Math.min(
    220,
    Math.max(20, Math.max(points[0][1], reference[0][1]) * 1.08),
  );
  const own =
    chosen === null
      ? null
      : detectableEffect({
          replicates: chosen,
          coefficientOfVariation,
          power,
          alpha,
          comparisons,
        }) * 100;

  return figure(
    [
      {
        title: 'What the replicates buy',
        x: {
          min: 2,
          max: 50,
          log: true,
          label: 'Replicates per group',
          ticks: [2, 3, 5, 10, 20, 50],
          format: (value) => String(Math.round(value)),
        },
        y: {
          min: 0,
          // Framed on the two-replicate point, the worst case on the
          // curve: scaling to the three-replicate point ran the left end
          // of the curve off the top of the panel, which read as a
          // drawing error rather than as a steep curve.
          max: ceiling,
          label: 'Smallest detectable difference (%)',
          ticks: niceTicks(ceiling, 4),
        },
        curves: [
          {
            points,
            tone: 'main',
            label: `CV ${(coefficientOfVariation * 100).toFixed(0)}%`,
            labelNear: 6,
          },
          {
            points: reference,
            tone: 'soft',
            label: `CV ${((coefficientOfVariation / 2) * 100).toFixed(0)}%`,
            labelNear: 12,
          },
        ],
        marks:
          own === null || own > ceiling
            ? []
            : [
                {
                  x: Math.min(50, Math.max(2, chosen!)),
                  y: own,
                  tone: 'own',
                  label: `yours, ${own.toFixed(0)}%`,
                  anchor: 'start',
                },
              ],
      },
    ],
    'The smallest detectable difference falls as the square root of the ' +
      'replicate count, and falls in proportion to the spread between ' +
      'replicates. Halving the spread does what quadrupling the replicates ' +
      'does.',
    'Halving the noise is worth as much as quadrupling the replicates, and ' +
      'is usually cheaper. The lower curve is the same experiment with half ' +
      'the spread between replicates.',
  );
}

interface Replicates {
  readonly render: () => void;
  /** Enter a spread, in percent, as if the reader had typed it. */
  readonly setSpread: (percent: string) => void;
}

function mountReplicates(latest: Latest, refresh: () => void): Replicates {
  const host = byId('replicates');
  const output = el('div', {});
  const rerender = () => render();

  const effect = numberField({
    label: 'Difference worth detecting (%)',
    value: numberFrom(initial, 'effect', 20),
    step: 'any',
    onInput: rerender,
  });
  const cv = numberField({
    label: 'Spread between replicates, CV (%)',
    value: numberFrom(initial, 'cv', 10),
    step: 'any',
    onInput: rerender,
  });
  const power = numberField({
    label: 'Power (%)',
    value: numberFrom(initial, 'power', 80),
    min: '1',
    step: 'any',
    onInput: rerender,
  });
  const alpha = numberField({
    label: 'Significance level',
    value: numberFrom(initial, 'alpha', 0.05),
    step: 'any',
    onInput: rerender,
  });
  const comparisons = numberField({
    label: 'Treatments against one control',
    value: numberFrom(initial, 'comparisons', 1),
    min: '1',
    step: '1',
    onInput: rerender,
  });
  const have = numberField({
    label: 'Replicates you can run',
    value: numberFrom(initial, 'have', 3),
    min: '2',
    step: '1',
    onInput: rerender,
  });

  function render(): void {
    syncAddress({
      effect: effect.input.value,
      cv: cv.input.value,
      power: power.input.value,
      alpha: alpha.input.value,
      comparisons: comparisons.input.value,
      have: have.input.value,
    });

    const effectFraction = Number(effect.input.value) / 100;
    const cvFraction = Number(cv.input.value) / 100;
    const targetPower = Number(power.input.value) / 100;
    const alphaValue = Number(alpha.input.value);
    const comparisonCount = Number(comparisons.input.value);
    const available = Number(have.input.value);

    let plan: ReplicatePlan;
    let smallest: number;
    try {
      plan = replicatesNeeded({
        effect: effectFraction,
        coefficientOfVariation: cvFraction,
        power: targetPower,
        alpha: alphaValue,
        comparisons: comparisonCount,
      });
      smallest = detectableEffect({
        replicates: available,
        coefficientOfVariation: cvFraction,
        power: targetPower,
        alpha: alphaValue,
        comparisons: comparisonCount,
      });
    } catch (error) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          error instanceof Error ? error.message : String(error),
        ),
      );
      latest.plan = undefined;
      refresh();
      return;
    }

    latest.plan = plan;
    latest.planInputs = {
      effect: effectFraction,
      coefficientOfVariation: cvFraction,
      power: targetPower,
      comparisons: comparisonCount,
    };
    latest.detectable = smallest;
    latest.detectableAt = available;
    refresh();

    const enough = plan.replicates !== null && available >= plan.replicates;

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        plan.replicates === null ? 'too many' : String(plan.replicates),
        el('span', { class: 'headline-unit' }, ' replicates per group'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        plan.replicates === null
          ? 'No practical number of replicates reaches this power at this spread.'
          : `That reaches ${(plan.achievedPower * 100).toFixed(0)}% power; ` +
            `one fewer reaches ${(plan.powerBelow * 100).toFixed(0)}%. With ` +
            `the ${available} you said you can run, the smallest difference ` +
            `you could detect is ` +
            `${Number.isFinite(smallest) ? `${(smallest * 100).toFixed(0)}%` : 'nothing'}. ` +
            `${
              enough
                ? 'That covers the difference you named.'
                : 'That is larger than the difference you named.'
            }`,
      ),
      replicateFigure(
        cvFraction,
        targetPower,
        alphaValue,
        comparisonCount,
        available,
      ),
      // The weakest joint in this panel is the spread, which it has to
      // be told. When a reader file has been pasted below, it has been
      // measured instead, and saying so is the whole point of the loop.
      latest.variation === undefined
        ? null
        : el(
            'p',
            { class: 'intermediate' },
            `Your own plate, pasted below, scattered by ` +
              `${sig(latest.variation * 100, 3)}%` +
              (Math.abs(latest.variation - cvFraction) < 0.002
                ? ', which is what you entered above.'
                : `, against the ${(cvFraction * 100).toFixed(1)}% entered ` +
                  `above. At the measured figure this design needs ` +
                  `${
                    replicatesNeeded({
                      effect: effectFraction,
                      coefficientOfVariation: latest.variation,
                      power: targetPower,
                      alpha: alphaValue,
                      comparisons: comparisonCount,
                    }).replicates ?? 'more than the limit searched'
                  } replicates rather than ${plan.replicates ?? '--'}.`),
          ),
      noteList([...plan.warnings], enough ? 'info' : 'warn'),
      provenanceBlock({
        summary: 'Where the replicate count comes from',
        equation:
          'power = P(|T| > t_(1-alpha/2, 2n-2)),  T ~ non-central t with delta = d sqrt(n/2)',
        explanation:
          'Exact power from the non-central t distribution, not the normal ' +
          'approximation. The difference matters precisely where biology ' +
          'works: at three or four replicates the approximation overstates ' +
          'the power, because it ignores that the variance is itself ' +
          'estimated from the same handful of observations. The ' +
          'standardized effect d is the difference divided by the spread, ' +
          'and because both are given as fractions of the control mean, ' +
          'the mean cancels exactly. Everything here rests on the ' +
          'coefficient of variation, which has to come from your own ' +
          'replicate data: there is no default for it, and a guessed ' +
          'spread gives a guessed replicate count.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Replicates'),
    el(
      'p',
      { class: 'muted' },
      'Whether the design can see what it is looking for. Triplicate against ' +
        'a 10% spread detects a 31% difference and nothing smaller.',
    ),
    el('div', { class: 'row' }, effect.field, cv.field, power.field, alpha.field),
    el('div', { class: 'row' }, comparisons.field, have.field),
    output,
  );
  render();
  return {
    render,
    setSpread: (percent) => {
      cv.input.value = percent;
      render();
    },
  };
}

// --- What came back -------------------------------------------------------

/**
 * The loop closing.
 *
 * Everything above this point is a plan. This is where the plate comes
 * back, and it belongs on this page rather than on one of its own
 * because the map it has to be joined to is already here: paste the
 * reader file and the design is standing beside it.
 *
 * Three things, and no curve fitting. Whether the plate that was read
 * is the plate that was designed, which nothing downstream can check
 * because the map never reaches it. What the replicates actually
 * scattered by, which is the number the panel above has to ask for and
 * cannot know. And whether the empty wells held still, which is the
 * only direct evidence this project can ever have about the edge
 * effect it reasons about in the abstract.
 */
function mountReadings(
  latest: Latest,
  refresh: () => void,
  planner: Replicates,
): () => void {
  const host = byId('readings');
  const plateSlot = el('div', {});
  const answer = el('div', {});
  const mapHost = el('div', {});
  const details = el('div', { class: 'arrival__details' });
  const show = fitted(mapHost);

  // What an instrument wrote is neither set by the reader nor worked out
  // by the engine, so it is not blue, it is not wrapped, and it keeps to a
  // window of its own however long it is.
  const area = el('textarea', {
    class: 'arrives',
    id: 'reader-file',
    placeholder:
      'Time (h),A1,A2,A3\n0,0.051,0.049,0.050\n2,0.063,0.058,0.061',
  }) as HTMLTextAreaElement;
  area.wrap = 'off';
  area.spellcheck = false;

  // Only the first plate goes to the record, but any of them can come back.
  let which = 0;
  let offered = 0;
  function offerPlates(count: number): void {
    if (count === offered) return;
    offered = count;
    which = 0;
    if (count < 2) {
      replace(plateSlot);
      return;
    }
    const { field, select } = selectField({
      label: 'Which plate this file is',
      values: Array.from({ length: count }, (_, index) => String(index)),
      labels: (value) => `Plate ${Number(value) + 1} of ${count}`,
      selected: '0',
      onChange: () => {
        which = Number(select.value);
        render();
      },
    });
    replace(plateSlot, field);
  }

  /** The plate on this side of the panel, with or without its readings. */
  function drawPlate(
    layout: PlateLayout,
    readings: ReadonlyMap<string, number> | null,
    label: string,
  ): void {
    const treatments = latest.treatments ?? [];
    const rows = latest.plateRows ?? 8;
    const columns = latest.plateColumns ?? 12;
    const highest = readings === null ? 0 : Math.max(0, ...readings.values());
    const absent =
      readings !== null &&
      layout.wells.some((well) => well.treatment !== null && !readings.has(well.label));
    show((available) =>
      replace(
        mapHost,
        el(
          'figure',
          { class: 'plate-figure' },
          el(
            'div',
            { class: 'plate-map' },
            plateMap(
              layout,
              rows,
              columns,
              available,
              readings === null
                ? 'The plate as designed, waiting for its readings.'
                : 'The plate as it was read. The table below gives the mean ' +
                    'and the spread of each treatment.',
              returnedMark(treatments, readings, highest),
            ),
          ),
          el(
            'figcaption',
            {},
            readings === null
              ? 'The plate as designed. Each well takes its shade from its reading.'
              : `The shade is the reading${label}. Wells with the same ` +
                  'number should be the same gray.',
            readings === null
              ? null
              : el(
                  'span',
                  { class: 'plate-scale' },
                  el('span', {}, '0'),
                  el('span', { class: 'plate-scale__bar', 'aria-hidden': 'true' }),
                  el('span', {}, sig(highest, 3)),
                ),
            absent
              ? el('span', { class: 'plate-scale plate-scale--absent' }, 'Dashed, assigned and not in the file.')
              : null,
          ),
        ),
      ),
    );
  }

  function render(): void {
    const plates = latest.layout === undefined ? [] : (latest.plates ?? [latest.layout]);
    offerPlates(plates.length);
    const layout = plates[which];
    const text = area.value.trim();
    const hadVariation = latest.variation !== undefined;
    latest.variation = undefined;
    host.classList.toggle('is-waiting', text === '');

    const stop = (message: string | null) => {
      replace(answer, message === null ? null : el('p', { class: 'error' }, message));
      replace(details);
      if (layout === undefined) show(null);
      else drawPlate(layout, null, '');
      if (hadVariation) planner.render();
      refresh();
    };
    if (text === '') return stop(null);
    if (layout === undefined) return stop('There is no plate layout to join this to.');

    let parsed: ParsedPlate;
    try {
      parsed = parsePlateReader(text);
    } catch (error) {
      return stop(error instanceof Error ? error.message : String(error));
    }

    const join = joinToLayout(parsed, layout);
    const variation = measuredVariation(join);
    const drift = blankDrift(join);
    latest.variation = variation.pooled ?? undefined;
    refresh();
    // The panel above asks for a spread it cannot know. Now it has been
    // measured, so that panel is redrawn to say so.
    planner.render();

    const agrees = join.unexpected.length === 0 && join.missing.length === 0;
    const spread = variation.pooled === null ? null : sig(variation.pooled * 100, 3);
    const timed = parsed.timeLabel !== 'none';

    drawPlate(
      layout,
      new Map(
        join.rows
          .filter((row) => row.time === variation.atTime)
          .map((row) => [row.well, row.value]),
      ),
      timed ? ` at the last time in the file, ${plain(variation.atTime)} in ${parsed.timeLabel}` : '',
    );
    replace(
      answer,
      el(
        'p',
        { class: 'headline' },
        spread === null ? 'no spread' : `${spread}%`,
        el(
          'span',
          { class: 'headline-unit' },
          spread === null ? ' could be measured' : ' measured spread between replicates',
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        `${parsed.readings.length} readings over ${parsed.wells.length} wells ` +
          `and ${parsed.times.length} time point` +
          `${parsed.times.length === 1 ? '' : 's'}, read as a ` +
          `${parsed.shape} file. ` +
          (spread === null
            ? 'Without replicates of a treatment there is no spread to measure.'
            : 'The spread is taken at the last reading.'),
      ),
      spread === null
        ? null
        : el(
            'div',
            { class: 'actions' },
            el(
              'button',
              {
                type: 'button',
                onclick: (event) => {
                  planner.setSpread(spread);
                  reportOnButton(event.currentTarget as HTMLButtonElement, 'Entered above', true);
                },
              },
              `Use ${spread}% for the replicate count`,
            ),
          ),
    );
    replace(
      details,
      variationTable(variation),
      noteList(join.warnings, agrees ? 'info' : 'error'),
      variation.warnings.length === 0 ? null : noteList(variation.warnings, 'warn'),
      drift === null
        ? noteList(
            [
              'No well on this plate was left empty, so there is nothing ' +
                'to measure drift against. An empty well is the only ' +
                'thing that can tell you whether the plate is drying.',
            ],
            'info',
          )
        : noteList(drift.warnings, Math.abs(drift.relativeChange) > 0.1 ? 'warn' : 'info'),
      parsed.warnings.length === 0 ? null : noteList(parsed.warnings, 'info'),
      el(
        'div',
        { class: 'export-block' },
        exportGroup('Copy', 'copy', [
          el(
            'button',
            {
              type: 'button',
              onclick: (event) =>
                void copyToClipboard(
                  mergedCsv(join),
                  event.currentTarget as HTMLButtonElement,
                ),
            },
            'Merged table as CSV',
          ),
        ]),
        exportGroup('Download', 'download', [
          el(
            'button',
            {
              type: 'button',
              onclick: () =>
                download(
                  'culture-budget-merged-readings.csv',
                  mergedCsv(join),
                  'text/csv',
                ),
            },
            'Merged CSV',
          ),
        ]),
        el(
          'p',
          { class: 'export-note' },
          'One row per well per reading, with the treatment attached. That ' +
            'is what a growth-curve package wants and what a reader never ' +
            'emits. Nothing here fits a curve. gcplyr, QurvE and AMiGA do ' +
            'that and do it well. What they cannot do is this join, because ' +
            'the design never reaches them.',
        ),
      ),
    );
  }

  const receive = (text: string) => {
    area.value = text;
    area.scrollTop = 0;
    render();
  };
  area.addEventListener('input', render);
  replace(
    host,
    el('h3', {}, 'What came back'),
    el(
      'div',
      { class: 'arrival' },
      el(
        'div',
        { class: 'arrival__file' },
        el(
          'p',
          { class: 'muted' },
          'Nothing is set here. The file the plate reader wrote is joined ' +
            'to the map above, which is the only way to find out whether ' +
            'the plate that was read is the plate that was designed.',
        ),
        plateSlot,
        el(
          'div',
          { class: 'field' },
          el('label', { for: 'reader-file' }, 'The reader file, as CSV or tab-separated text'),
          area,
        ),
        fileButton('Or choose the file', '.csv,.tsv,.txt,text/csv,text/plain', receive),
      ),
      el('div', { class: 'arrival__plate' }, answer, mapHost),
      details,
    ),
  );
  render();
  return render;
}

/** A time as the file wrote it, 24 and not 24.00. */
const plain = (value: number) => String(Number(value.toPrecision(4)));

function mergedCsv(join: PlateJoin): string {
  const rows = mergedRows(join);
  return [
    'well,treatment,time,value,position',
    // A crossed treatment has commas in its name.
    ...rows.map((row) =>
      row
        .map(String)
        .map((cell) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join(','),
    ),
  ].join('\n');
}

function variationTable(variation: MeasuredVariation): HTMLElement {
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
          el('th', { scope: 'col', class: 'col-text' }, 'Treatment'),
          el('th', { scope: 'col' }, 'Wells'),
          el('th', { scope: 'col' }, 'Mean'),
          el(
            'th',
            { scope: 'col' },
            el('span', { class: 'col-label' }, 'Spread'),
            el('span', { class: 'col-unit' }, 'CV, %'),
          ),
        ),
      ),
      el(
        'tbody',
        {},
        ...variation.perTreatment.map((entry) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, entry.treatment),
            el('td', {}, String(entry.replicates)),
            el('td', {}, sig(entry.mean, 4)),
            el(
              'td',
              { class: 'primary' },
              Number.isFinite(entry.coefficientOfVariation)
                ? `${(entry.coefficientOfVariation * 100).toFixed(1)}`
                : '--',
            ),
          ),
        ),
      ),
    ),
  );
}

/**
 * The way to each panel, with the answer it is showing.
 *
 * A figure away from its reasoning is what this project warns against, so
 * this is navigation and not a result. It computes nothing and reads no
 * state: it copies the headline that stands in the panel, and says that the
 * panel is waiting when there is none. It cannot show what the panel does
 * not, and a figure cannot outlive the entry it came from, because the
 * copy is made again, before the next frame, whenever the panel changes.
 *
 * Buttons and not anchors, because the address after the # is the setup.
 */
function panelNavigation(): HTMLElement {
  const panels = ['series', 'layout', 'replicates', 'readings'];
  return el(
    'nav',
    { class: 'panel-nav', 'aria-label': 'Panels on this page' },
    ...panels.map((id) => {
      const panel = byId(id);
      const title = panel.querySelector('h3')!;
      const answer = el('span', { class: 'panel-nav__answer' });
      const copy = () => {
        const headline = panel.querySelector('.headline');
        answer.replaceChildren(
          ...(headline === null
            ? ['waiting']
            : Array.from(headline.childNodes, (node) => node.cloneNode(true))),
        );
      };
      new MutationObserver(copy).observe(panel, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      copy();
      return el(
        'button',
        {
          type: 'button',
          onclick: () => {
            const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            panel.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
            title.tabIndex = -1;
            title.focus({ preventScroll: true });
          },
        },
        el('span', { class: 'panel-nav__name' }, title.textContent),
        ' ',
        answer,
      );
    }),
  );
}

export function mount(): void {
  followAddress();
  const latest: Latest = {};
  const exportSlot = el('div', {});
  const refresh = () => {
    replace(exportSlot, exportActions(designDocument(latest, pageContext())));
  };

  mountSeries(latest, refresh);
  // A file already pasted is joined again when the map under it changes.
  let rejoin: () => void = () => {};
  mountLayout(latest, () => {
    refresh();
    rejoin();
  });
  rejoin = mountReadings(latest, refresh, mountReplicates(latest, refresh));

  byId('main').prepend(panelNavigation());
  byId('main').appendChild(
    el(
      'div',
      { class: 'subpanel' },
      el('h3', {}, 'Take it with you'),
      el(
        'p',
        { class: 'muted' },
        'The well map exports one row per well, with a column for each ' +
          'design variable. That is the shape a growth-curve package merges ' +
          'against a plate reader file, so the design leaves here and ' +
          'arrives at the analysis without being retyped.',
      ),
      exportSlot,
    ),
  );
  refresh();
}

mount();
