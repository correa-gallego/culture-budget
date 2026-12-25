/**
 * Counting cells, and saying how well you counted them.
 *
 * Three tools, one theme: each of these numbers is routinely reported to
 * three significant figures and each of them is routinely good to about
 * one. A plate with 50 colonies is good to ±29%. A three-tube MPN is good
 * to a factor of about three. An OD reading converted with somebody else's
 * calibration factor is not a measurement at all.
 */

import './topbar.ts';
import { countingDocument } from '../core/documents.ts';
import { exportActions, pageContext } from './exports.ts';
import { figure } from './figure.ts';
import {
  applyCalibration,
  calibrateOpticalDensity,
  mostProbableNumber,
  plateCount,
  poissonInterval,
  type Calibration,
  type CalibrationModel,
  type CalibrationPoint,
  type MostProbableNumber,
  type MpnLevel,
  type PlateCount,
} from '../core/counting.ts';
import {
  addButton,
  byId,
  count,
  el,
  figures,
  noteList,
  numberField,
  provenanceBlock,
  removeButton,
  replace,
  selectField,
  sig,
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

function exponential(value: number, figuresCount = 3): string {
  return count(value, figuresCount);
}

// --- Plate counts --------------------------------------------------------

/**
 * The latest result of each tool, so one export row can carry whichever
 * of them the reader has actually used. Each sub-tool writes its result
 * here and asks for the row to be redrawn.
 */
interface Latest {
  plate?: PlateCount;
  mpn?: MostProbableNumber;
  mpnLevels?: readonly MpnLevel[];
  calibration?: Calibration;
  calibrationPoints?: readonly CalibrationPoint[];
}

/**
 * Why counting more colonies is the only thing that buys precision.
 *
 * Diluting further moves the estimate and leaves its relative width
 * exactly where it was; four times the count halves it. That is the
 * single most useful thing to know before reporting a CFU/mL to four
 * figures, and a curve says it in a way a number cannot.
 *
 * Every point is a real Poisson interval, not a 1/sqrt(n) sketch.
 */
function precisionFigure(colonies: number): HTMLElement {
  const counts = [
    3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 25, 30, 35, 42, 50, 60, 70, 85, 100,
    120, 140, 170, 200, 225, 250, 290, 320, 360, 400, 450, 500,
  ];
  const points = counts.map((n) => {
    const interval = poissonInterval(n);
    return [n, (100 * (interval.high - interval.low)) / (2 * n)] as const;
  });
  const own =
    colonies >= 1
      ? (100 * (poissonInterval(colonies).high - poissonInterval(colonies).low)) /
        (2 * colonies)
      : null;

  return figure(
    [
      {
        title: 'What the count buys you',
        x: {
          min: 3,
          max: 500,
          log: true,
          label: 'Colonies counted',
          ticks: [3, 10, 25, 100, 250, 500],
          format: (value) => String(Math.round(value)),
        },
        y: {
          min: 0,
          max: 140,
          label: 'Half-width of the 95% interval (%)',
          ticks: [0, 25, 50, 75, 100, 125],
        },
        curves: [
          {
            points,
            tone: 'main',
            label: 'exact Poisson interval',
            labelNear: 4,
          },
        ],
        marks:
          own === null
            ? []
            : [
                {
                  x: Math.min(500, Math.max(3, colonies)),
                  y: Math.min(140, own),
                  tone: 'own',
                  label: `yours, \u00b1${own.toFixed(0)}%`,
                  anchor: 'start',
                },
              ],
        bands: [{ from: 25, to: 250, label: 'the countable band' }],
        read: (x) => {
          const n = Math.max(1, Math.round(x));
          const interval = poissonInterval(n);
          return `${n} colonies: \u00b1${(
            (100 * (interval.high - interval.low)) /
            (2 * n)
          ).toFixed(0)}%`;
        },
      },
    ],
    'Relative width of the exact Poisson interval against the number of ' +
      'colonies counted. It falls as the square root of the count.',
    'Dilution and plated volume scale the estimate and the interval by the ' +
      'same factor, so they move the number and not its precision. Only ' +
      'counting more colonies narrows it, and four times the count halves ' +
      'the width. The band is the 25 to 250 convention.',
  );
}

/**
 * More than this on one plate is not a count. Colonies merge long before,
 * and the exact interval behind the page is only right up to about 690.
 */
const TOO_MANY_TO_COUNT = 600;

function mountPlate(latest: Latest, refresh: () => void): void {
  const host = byId('plate');
  const output = el('div', {});
  const rerender = () => render();

  const colonies = numberField({
    label: 'Colonies counted',
    value: numberFrom(initial, 'colonies', 50),
    step: '1',
    onInput: rerender,
  });
  const volume = numberField({
    label: 'Volume plated (mL)',
    value: numberFrom(initial, 'plated', 0.1),
    onInput: rerender,
  });
  const dilution = numberField({
    label: 'Dilution factor (1 : N)',
    value: numberFrom(initial, 'fold', 10000),
    min: '1',
    onInput: rerender,
  });

  function render(): void {
    const count = Number(colonies.input.value);
    shareState({
      colonies: colonies.input.value,
      plated: volume.input.value,
      fold: dilution.input.value,
    });
    // Only what is on the page travels in the export.
    latest.plate = undefined;
    refresh();
    if (!Number.isInteger(count) || count < 0) {
      replace(
        output,
        el('p', { class: 'error' }, 'Colonies must be a whole number, zero or more.'),
      );
      return;
    }
    if (count > TOO_MANY_TO_COUNT) {
      replace(
        output,
        el(
          'p',
          { class: 'error' },
          `More than ${TOO_MANY_TO_COUNT} colonies are too many to count on one ` +
            'plate. Count one from a higher dilution.',
        ),
      );
      return;
    }
    let result;
    try {
      result = plateCount({
        colonies: count,
        volumeMl: Number(volume.input.value),
        dilutionFactor: Number(dilution.input.value),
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
      return;
    }

    latest.plate = result;
    refresh();

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        count === 0 ? `< ${exponential(result.interval.high)}` : exponential(result.cfuPerMl),
        el('span', { class: 'headline-unit' }, ' CFU/mL'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        count === 0
          ? 'Upper bound only. No colonies is not no cells.'
          : `95% interval ${exponential(result.interval.low)} to ` +
            `${exponential(result.interval.high)}, which is ` +
            `\u00b1${(result.relativePrecision * 100).toFixed(0)}%.`,
      ),
      precisionFigure(count),
      noteList([...result.warnings], count === 0 || count > 250 ? 'error' : 'warn'),
      provenanceBlock({
        summary: 'Where the interval comes from',
        equation: 'Exact (Garwood) Poisson limits, inverted from the tails',
        explanation:
          'The interval comes from the count alone. Dilution and plated ' +
          'volume scale the estimate and the interval by the same factor, ' +
          'so they change the number but not its relative precision: ' +
          'precision is bought only by counting more colonies. Four times ' +
          'the count halves the relative width. The interval is ' +
          'conservative by construction, covering at least 95%, which is ' +
          'the honest direction for an interval to err.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Plate count'),
    el('div', { class: 'row' }, colonies.field, volume.field, dilution.field),
    output,
  );
  render();
}

// --- Most probable number ------------------------------------------------

function mountMpn(latest: Latest, refresh: () => void): void {
  const host = byId('mpn');
  const output = el('div', {});
  const rowHost = el('div', { class: 'ingredient-rows' });
  const rerender = () => render();

  interface Level {
    readonly root: HTMLElement;
    readonly volume: HTMLInputElement;
    readonly tubes: HTMLInputElement;
    readonly positive: HTMLInputElement;
  }
  const levels: Level[] = [];

  function addLevel(volumeMl: number, tubes: number, positive: number): void {
    const make = (value: number, label: string, step: string) =>
      el('input', {
        type: 'number',
        value: String(value),
        min: '0',
        step,
        'aria-label': label,
        oninput: rerender,
      });
    const volume = make(volumeMl, 'Volume per tube, mL', 'any');
    const tubeCount = make(tubes, 'Tubes', '1');
    const positiveCount = make(positive, 'Positive tubes', '1');
    const root = el(
      'div',
      { class: 'ingredient-row' },
      volume,
      tubeCount,
      positiveCount,
      removeButton('Remove this level', () => {
        const index = levels.findIndex((l) => l.root === root);
        if (index >= 0) levels.splice(index, 1);
        root.remove();
        render();
      }),
    );
    levels.push({ root, volume, tubes: tubeCount, positive: positiveCount });
    rowHost.appendChild(root);
  }

  function render(): void {
    const parsed: MpnLevel[] = levels.map((level) => ({
      volumeMl: Number(level.volume.value),
      tubes: Number(level.tubes.value),
      positive: Number(level.positive.value),
    }));
    shareState({
      levels: joinRows(
        levels.map((l) => [l.volume.value, l.tubes.value, l.positive.value]),
      ),
    });
    latest.mpn = undefined;
    latest.mpnLevels = undefined;
    refresh();
    if (parsed.length === 0) {
      replace(output, el('p', { class: 'muted' }, 'Add a dilution level.'));
      return;
    }

    let result;
    try {
      result = mostProbableNumber(parsed);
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

    const headline =
      result.perMl === null
        ? result.interval!.high === Number.POSITIVE_INFINITY
          ? `> ${exponential(result.interval!.low)}`
          : `< ${exponential(result.interval!.high)}`
        : exponential(result.perMl);

    latest.mpn = result;
    latest.mpnLevels = parsed;
    refresh();

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        headline,
        el('span', { class: 'headline-unit' }, ' per mL'),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        result.perMl === null
          ? 'No finite estimate: every tube read the same way.'
          : `95% interval ${exponential(result.interval!.low)} to ` +
            `${exponential(result.interval!.high)} per mL ` +
            `(a factor of ${sig(result.interval!.high / result.interval!.low, 2)} ` +
            `from end to end).`,
      ),
      result.perMl === null
        ? null
        : figures([
            ['Per 100 mL', exponential(result.perMl * 100)],
            [
              'Probability of this pattern at its own best fit',
              result.patternProbability === null
                ? '\u2013'
                : exponential(result.patternProbability),
            ],
          ]),
      noteList(
        [...result.warnings],
        (result.patternProbability ?? 1) < 0.01 ? 'error' : 'warn',
      ),
      provenanceBlock({
        summary: 'The likelihood equation',
        equation:
          '\u03a3 g\u1d62v\u1d62 / (1 \u2212 e^(\u2212\u03bbv\u1d62)) = \u03a3 n\u1d62v\u1d62',
        explanation:
          'Solved directly rather than read off a table, which removes the ' +
          'table\u2019s interpolation error and works for any combination of ' +
          'volumes and tube counts, including ones no published table ' +
          'covers. Reproduces the standard three-tube table to better than ' +
          '1%, which is as close as that table\u2019s own rounding allows. The ' +
          'interval is the asymptotic log-normal one from the Fisher ' +
          'information, and it is optimistic at small tube counts.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Most probable number'),
    el(
      'p',
      { class: 'muted' },
      'One row per dilution level: the volume of original sample in each ' +
        'tube (mL), how many tubes, and how many came up positive. The ' +
        'classic series is 10, 1 and 0.1 mL with three tubes each.',
    ),
    el(
      'div',
      { class: 'ingredient-row ingredient-head', 'aria-hidden': 'true' },
      el('span', {}, 'Volume per tube, mL'),
      el('span', {}, 'Tubes'),
      el('span', {}, 'Positive'),
    ),
    rowHost,
    el(
      'div',
      { class: 'actions' },
      addButton('Add a level', () => {
        addLevel(0.01, 3, 0);
        render();
      }),
    ),
    output,
  );

  for (const [perTube, tubes, positive] of rowsFrom(
    initial,
    'levels',
    3,
    (row) => row.every((value) => Number.isFinite(Number(value))),
    [
      ['10', '3', '3'],
      ['1', '3', '2'],
      ['0.1', '3', '1'],
    ],
  )) {
    addLevel(Number(perTube), Number(tubes), Number(positive));
  }
  render();
}

// --- Optical density -----------------------------------------------------

function mountOd(latest: Latest, refresh: () => void): void {
  const host = byId('od');
  const output = el('div', {});
  const rerender = () => render();

  const area = el(
    'textarea',
    { rows: 7, 'aria-label': 'Calibration points', oninput: rerender },
    initial.calibration ??
      '0.05\t4.0e7\n0.10\t7.8e7\n0.20\t1.52e8\n0.40\t2.88e8\n0.80\t5.12e8',
  );

  const model = selectField({
    label: 'Model',
    values: ['linear', 'quadratic', 'linear-through-origin'] as CalibrationModel[],
    labels: (value) =>
      value === 'linear'
        ? 'Straight line'
        : value === 'quadratic'
          ? 'Quadratic (bends above OD 0.3)'
          : 'Straight line through the origin',
    selected: oneOf(
      initial,
      'model',
      ['linear', 'quadratic', 'linear-through-origin'] as const,
      'quadratic',
    ),
    onChange: rerender,
  });

  const reading = numberField({
    label: 'Reading to convert (OD)',
    value: numberFrom(initial, 'reading', 0.35),
    onInput: rerender,
  });

  function parsePoints(): CalibrationPoint[] | string {
    const points: CalibrationPoint[] = [];
    for (const [index, line] of area.value.split('\n').entries()) {
      const trimmed = line.trim();
      if (trimmed === '') continue;
      const parts = trimmed.split(/[\s,;]+/);
      if (parts.length < 2) {
        return `Line ${index + 1} needs two numbers: optical density, then the value.`;
      }
      const opticalDensity = Number(parts[0]);
      const value = Number(parts[1]);
      if (!Number.isFinite(opticalDensity) || !Number.isFinite(value)) {
        return `Line ${index + 1} is not two numbers.`;
      }
      points.push({ opticalDensity, value });
    }
    return points;
  }

  function render(): void {
    shareState({
      calibration: area.value,
      model: model.select.value,
      reading: reading.input.value,
    });
    latest.calibration = undefined;
    latest.calibrationPoints = undefined;
    refresh();
    const parsed = parsePoints();
    if (typeof parsed === 'string') {
      replace(output, el('p', { class: 'error' }, parsed));
      return;
    }

    let calibration;
    try {
      calibration = calibrateOpticalDensity(parsed, model.select.value as CalibrationModel);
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

    if (reading.input.validity.rangeUnderflow) {
      replace(output, el('p', { class: 'error' }, 'A reading has to be zero or more.'));
      return;
    }

    latest.calibration = calibration;
    latest.calibrationPoints = parsed;
    refresh();

    const applied = applyCalibration(calibration, Number(reading.input.value) || 0);

    replace(
      output,
      el(
        'p',
        { class: 'headline' },
        exponential(applied.value),
        el(
          'span',
          { class: 'headline-unit' },
          ` at OD ${sig(applied.opticalDensity, 3)}`,
        ),
      ),
      el(
        'p',
        { class: 'headline-sub' },
        `R\u00b2 = ${calibration.rSquared.toFixed(5)} over ` +
          `${calibration.pointCount} points, OD ` +
          `${sig(calibration.odRange[0], 3)} to ${sig(calibration.odRange[1], 3)}.` +
          (applied.extrapolated ? ' This reading is outside that range.' : ''),
      ),
      figures(
        calibration.coefficients.map(
          (coefficient, power) =>
            [
              power === 0
                ? 'Intercept'
                : power === 1
                  ? 'Linear term'
                  : 'Quadratic term',
              exponential(coefficient, 4),
            ] as const,
        ),
      ),
      noteList(
        [...calibration.warnings, ...applied.warnings],
        applied.extrapolated ? 'error' : 'warn',
      ),
      provenanceBlock({
        summary: 'Why there is no default conversion factor',
        equation: 'value = c\u2080 + c\u2081\u00b7OD + c\u2082\u00b7OD\u00b2',
        explanation:
          'OD600 is turbidity, not cell number. The relationship depends ' +
          'on the spectrophotometer\u2019s geometry, the cuvette path length, ' +
          'and the organism\u2019s size and shape, all of which differ between ' +
          'laboratories and between growth phases of the same strain. A ' +
          'published \u201c1 OD = 8 \u00d7 10\u2078 cells/mL\u201d is a statement about ' +
          'somebody else\u2019s instrument. Above roughly OD 0.3 the ' +
          'relationship bends, because light scattered out of the beam is ' +
          'scattered back into it by a second cell and the instrument ' +
          'under-reads.',
      }),
    );
  }

  replace(
    host,
    el('h3', {}, 'Optical density'),
    el(
      'p',
      { class: 'muted' },
      'Paste your own calibration: one point per line, optical density ' +
        'first, then whatever you measured against it, such as cells/mL or g dry ' +
        'weight/L. The unit is yours and is carried through.',
    ),
    area,
    el('div', { class: 'row' }, model.field, reading.field),
    output,
  );
  render();
}

export function mount(): void {
  followAddress();
  const latest: Latest = {};
  const exportSlot = el('div', {});
  const refresh = () => {
    replace(
      exportSlot,
      exportActions(countingDocument(latest, pageContext())),
    );
  };

  mountPlate(latest, refresh);
  mountMpn(latest, refresh);
  mountOd(latest, refresh);

  byId('main').appendChild(
    el(
      'div',
      { class: 'subpanel' },
      el('h3', {}, 'Take it with you'),
      el(
        'p',
        { class: 'muted' },
        'Whichever of the three above you have filled in travels together: ' +
          'the estimates, their intervals and the caveats that belong with ' +
          'them.',
      ),
      exportSlot,
    ),
  );
  refresh();
}

mount();
