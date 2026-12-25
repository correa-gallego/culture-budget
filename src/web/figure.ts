/**
 * Plots of what the engine computed.
 *
 * Every point comes from src/core/; no curve here is a sketch of what the
 * function ought to look like.
 *
 * The colour rule of the pages holds here too. Blue marks what the
 * reader set, and black what follows from it. Names inside a plot are placed
 * by labels.ts, so a page says what to name and not where the text goes.
 */

import { el, svg, typesetSvg, type Child } from './dom.ts';
import { markup } from './format.ts';
import {
  alongCurve,
  aroundMark,
  densify,
  leader,
  placeLabels,
  spread,
  type Anchor,
  type Place,
  type Point,
  type Wanted,
} from './labels.ts';

// --- Scales --------------------------------------------------------------

interface Scale {
  readonly min: number;
  readonly max: number;
  readonly log?: boolean;
}

/** Where a value falls on a scale, from 0 to 1. */
function position({ min, max, log }: Scale, value: number): number {
  return log === true
    ? Math.log(value / min) / Math.log(max / min)
    : (value - min) / (max - min);
}

function valueAt({ min, max, log }: Scale, at: number): number {
  return log === true ? min * (max / min) ** at : min + (max - min) * at;
}

/** Round values that divide a linear range into about `wanted` parts. */
export function niceTicks(max: number, wanted = 4): readonly number[] {
  const rough = max / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) =>
    Number((i * step).toPrecision(12)),
  );
}

// --- Panels --------------------------------------------------------------

export interface Axis extends Scale {
  readonly label: string;
  readonly ticks: readonly number[];
  readonly format?: (value: number) => string;
}

export interface Curve {
  readonly points: readonly (readonly [x: number, y: number])[];
  /** `main` is the subject, `soft` its context. */
  readonly tone: 'main' | 'soft' | 'own';
  readonly label?: string;
  /** The x the label should be near, where there is room for it. */
  readonly labelNear?: number;
}

export interface Mark {
  readonly x: number;
  readonly y: number;
  readonly label?: string;
  /** Said instead where the label would take most of the plot. */
  readonly shortLabel?: string;
  readonly tone: 'main' | 'own' | 'open';
  /** The side the label should take, where there is room for it. */
  readonly anchor?: Anchor;
}

export interface Panel {
  readonly title: string;
  readonly x: Axis;
  readonly y: Axis;
  readonly curves: readonly Curve[];
  readonly marks?: readonly Mark[];
  /**
   * Name the curves at their right end, outside the frame, for several that
   * run close together. In a narrow panel the ends carry a number and the
   * names follow under the axis.
   */
  readonly endLabels?: boolean;
  /** A range of x in which something holds, shaded behind the curves. */
  readonly bands?: readonly {
    readonly from: number;
    readonly to: number;
    readonly label: string;
  }[];
  /** Vertical lines, for a threshold or the reader's own setting. */
  readonly lines?: readonly {
    readonly x: number;
    readonly tone: 'own' | 'soft';
    readonly label?: string;
  }[];
  /**
   * Horizontal lines, for a threshold that lives on the y axis: a
   * pipetting floor, a limit of detection, a hundred per cent.
   */
  readonly rules?: readonly {
    readonly y: number;
    readonly tone: 'own' | 'soft';
    readonly label?: string;
  }[];
  /** Under the pointer: what the curves say at this x. */
  readonly read?: (x: number) => string | null;
}

const HEIGHT = 236;
const MARGIN = { top: 34, right: 10, bottom: 40, left: 56 } as const;

/** Below this width the names at the ends become numbers with a key. */
const ROOM_FOR_END_LABELS = 620;
const KEY_LINE = 18;

let ruler: CanvasRenderingContext2D | null | undefined;

/** Width of a label in pixels, at the size the stylesheet sets. */
function widthOf(text: string): number {
  const bare = markup(text)
    .map((run) => run.text)
    .join('');
  if (ruler === undefined) {
    ruler = document.createElement('canvas').getContext('2d');
    if (ruler !== null) ruler.font = `400 12px ${getComputedStyle(document.body).fontFamily}`;
  }
  // A little over, for the inferiors and for the fallback face.
  return (ruler?.measureText(bare).width ?? bare.length * 6.6) + 2;
}

const label = (
  text: string,
  attributes: Readonly<Record<string, string | number | undefined>>,
): SVGElement => svg('text', attributes, typesetSvg(markup(text)));

/** The curves that have a name, the one that ends highest first. */
function byEnd(panel: Panel): readonly Curve[] {
  const end = ({ points }: Curve) => points[points.length - 1][1];
  return panel.curves
    .filter((curve) => curve.label !== undefined)
    .sort((a, b) => end(b) - end(a));
}

/** Every name inside the frame, each where it covers the least. */
function names(
  panel: Panel,
  inner: Readonly<Record<'left' | 'right' | 'top' | 'bottom', number>>,
  px: (x: number) => number,
  py: (y: number) => number,
  outside: boolean,
  keyed: boolean,
): Child[] {
  const wanted: (Wanted & {
    readonly text: string;
    readonly tone: string;
    readonly mark?: Point;
  })[] = [];
  const want = (
    text: string | undefined,
    tone: string,
    places: readonly Place[],
    mark?: Point,
  ) => {
    if (text !== undefined) wanted.push({ text, tone, width: widthOf(text), places, mark });
  };

  const marks = panel.marks ?? [];
  const lines = panel.lines ?? [];
  const rules = panel.rules ?? [];
  const curves = panel.curves.map((curve) => ({
    ...curve,
    drawn: curve.points.map(([x, y]): Point => [px(x), py(y)]),
  }));

  // In order of how few places suit them: a mark, a line, then the curves.
  for (const mark of marks) {
    const at: Point = [px(mark.x), py(mark.y)];
    const long =
      mark.label !== undefined && widthOf(mark.label) > 0.7 * (inner.right - inner.left);
    const text = long ? (mark.shortLabel ?? mark.label) : mark.label;
    want(text, mark.tone, aroundMark(at[0], at[1], mark.anchor), at);
  }
  for (const line of lines) {
    const x = px(line.x);
    want(
      line.label,
      line.tone,
      [9, 23, 37, 51, 65, 79, 93, 107, 121].flatMap((down): Place[] => [
        { x: x + 6, y: inner.top + down, anchor: 'start' },
        { x: x - 6, y: inner.top + down, anchor: 'end' },
      ]),
    );
  }
  for (const band of panel.bands ?? []) {
    const middle = (px(band.from) + px(band.to)) / 2;
    want(
      band.label,
      'soft',
      [12, 26, 40].map((down): Place => ({ x: middle, y: inner.top + down, anchor: 'middle' })),
    );
  }
  for (const rule of rules) {
    const y = py(rule.y);
    want(
      rule.label,
      rule.tone,
      [y - 5, y + 13].flatMap((at): Place[] => [
        { x: inner.left + 6, y: at, anchor: 'start' },
        { x: inner.right - 4, y: at, anchor: 'end' },
        { x: (inner.left + inner.right) / 2, y: at, anchor: 'middle' },
      ]),
    );
  }
  if (!outside) {
    for (const curve of curves) {
      if (curve.label === undefined) continue;
      const near = curve.labelNear === undefined ? inner.left : px(curve.labelNear);
      want(curve.label, curve.tone, alongCurve(curve.drawn, widthOf(curve.label), near));
    }
  }

  const solid: Point[] = [
    ...curves.flatMap((curve) => densify(curve.drawn)),
    ...lines.flatMap(({ x }) => densify([[px(x), inner.top], [px(x), inner.bottom]])),
    ...rules.flatMap(({ y }) => densify([[inner.left, py(y)], [inner.right, py(y)]])),
    ...marks.flatMap(({ x, y }) =>
      [-4, 0, 4].flatMap((dx) => [-4, 0, 4].map((dy): Point => [px(x) + dx, py(y) + dy])),
    ),
  ];
  const frame = {
    x0: inner.left + 2,
    x1: inner.right + (outside ? 0 : MARGIN.right),
    y0: inner.top - 6,
    y1: inner.bottom - 2,
  };
  const drawn: Child[] = placeLabels(wanted, frame, solid).flatMap((place, index) => {
    if (place === null) return [];
    const { text, tone, width, mark } = wanted[index];
    const line = mark === undefined ? null : leader(mark[0], mark[1], place, width);
    return [
      line === null
        ? null
        : svg('path', {
            class: 'plot__leader',
            d: line.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''),
          }),
      label(text, {
        class: `plot__label plot__label--${tone}`,
        x: place.x.toFixed(1),
        y: place.y.toFixed(1),
        'text-anchor': place.anchor,
      }),
    ];
  });

  if (outside) {
    const named = byEnd(panel);
    const ends = named.map(({ points }): Point => {
      const [x, y] = points[points.length - 1];
      return [px(x), py(y)];
    });
    const heights = spread(ends.map(([, y]) => y), 14, inner.top, inner.bottom - 4);
    for (const [index, curve] of named.entries()) {
      const [x, y] = ends[index];
      drawn.push(
        svg('path', {
          class: 'plot__leader',
          d: `M${(x + 2).toFixed(1)} ${y.toFixed(1)}L${(x + 8).toFixed(1)} ${heights[index].toFixed(1)}`,
        }),
        label(keyed ? String(index + 1) : curve.label!, {
          class: `plot__label plot__label--${curve.tone}`,
          x: (x + 12).toFixed(1),
          y: (heights[index] + 4).toFixed(1),
        }),
      );
    }
  }
  return drawn;
}

function drawPanel(panel: Panel, letter: string | null, width: number): SVGElement {
  // From the highest end down, so the numbers of a key read in order.
  const named = byEnd(panel);
  const outside = panel.endLabels === true;
  const keyed = outside && width < ROOM_FOR_END_LABELS;
  const height = HEIGHT + (keyed ? named.length * KEY_LINE + 6 : 0);
  const inner = {
    left: MARGIN.left,
    right:
      width -
      (outside
        ? keyed
          ? 24
          : Math.max(...named.map((curve) => widthOf(curve.label!))) + 12
        : MARGIN.right),
    top: MARGIN.top,
    bottom: HEIGHT - MARGIN.bottom,
  };
  const px = (x: number) =>
    inner.left + position(panel.x, x) * (inner.right - inner.left);
  const py = (y: number) =>
    inner.bottom - position(panel.y, y) * (inner.bottom - inner.top);
  const print = (axis: Axis, value: number) =>
    axis.format === undefined ? String(value) : axis.format(value);

  const guide = svg('line', {
    class: 'plot__guide',
    y1: inner.top,
    y2: inner.bottom,
    visibility: 'hidden',
  });
  const reading = svg('text', {
    class: 'plot__reading',
    x: inner.right,
    y: 12,
    'text-anchor': 'end',
  });

  const root = svg(
    'svg',
    {
      class: 'plot',
      viewBox: `0 0 ${width} ${height}`,
      width,
      height,
      'aria-hidden': 'true',
    },
    svg(
      'g',
      { class: 'plot__title' },
      letter === null
        ? null
        : svg('text', { x: 0, y: 12, class: 'plot__letter' }, letter),
      label(panel.title, { x: letter === null ? 0 : 20, y: 12 }),
    ),
    (panel.bands ?? []).map((band) =>
      svg('rect', {
        class: 'plot__band',
        x: px(band.from),
        y: inner.top,
        width: px(band.to) - px(band.from),
        height: inner.bottom - inner.top,
      }),
    ),
    svg('path', {
      class: 'plot__axis',
      d: `M${inner.left} ${inner.top}V${inner.bottom}H${inner.right}`,
    }),
    panel.x.ticks.map((tick) => [
      svg('path', { class: 'plot__axis', d: `M${px(tick)} ${inner.bottom}v4` }),
      svg(
        'text',
        { x: px(tick), y: inner.bottom + 16, 'text-anchor': 'middle' },
        print(panel.x, tick),
      ),
    ]),
    panel.y.ticks.map((tick) => [
      svg('path', { class: 'plot__axis', d: `M${inner.left} ${py(tick)}h-4` }),
      svg(
        'text',
        { x: inner.left - 7, y: py(tick) + 4, 'text-anchor': 'end' },
        print(panel.y, tick),
      ),
    ]),
    label(panel.x.label, {
      x: (inner.left + inner.right) / 2,
      y: HEIGHT - 6,
      'text-anchor': 'middle',
    }),
    label(panel.y.label, {
      'text-anchor': 'middle',
      transform: `translate(10 ${(inner.top + inner.bottom) / 2}) rotate(-90)`,
    }),
    (panel.lines ?? []).map((line) =>
      svg('line', {
        class: `plot__line plot__line--${line.tone}`,
        x1: px(line.x),
        x2: px(line.x),
        y1: inner.top,
        y2: inner.bottom,
      }),
    ),
    (panel.rules ?? []).map((rule) =>
      svg('line', {
        class: `plot__line plot__line--${rule.tone}`,
        x1: inner.left,
        x2: inner.right,
        y1: py(rule.y),
        y2: py(rule.y),
      }),
    ),
    panel.curves.map((curve) =>
      svg('path', {
        class: `plot__curve plot__curve--${curve.tone}`,
        d: curve.points
          .map(
            ([x, y], index) =>
              `${index === 0 ? 'M' : 'L'}${px(x).toFixed(1)} ${py(y).toFixed(1)}`,
          )
          .join(''),
      }),
    ),
    (panel.marks ?? []).map((mark) =>
      svg('circle', {
        class: `plot__mark plot__mark--${mark.tone}`,
        cx: px(mark.x),
        cy: py(mark.y),
        r: 4.5,
      }),
    ),
    names(panel, inner, px, py, outside, keyed),
    keyed
      ? named.map((curve, index) =>
          label(`${index + 1}  ${curve.label}`, {
            class: `plot__label plot__label--${curve.tone}`,
            x: inner.left,
            y: HEIGHT + 12 + index * KEY_LINE,
          }),
        )
      : null,
    guide,
    reading,
  );

  const { read } = panel;
  if (read !== undefined) {
    root.addEventListener('pointermove', (event) => {
      const box = root.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * width;
      const at = (x - inner.left) / (inner.right - inner.left);
      const text = at < 0 || at > 1 ? null : read(valueAt(panel.x, at));
      guide.setAttribute('visibility', text === null ? 'hidden' : 'visible');
      guide.setAttribute('x1', String(x));
      guide.setAttribute('x2', String(x));
      reading.textContent = text ?? '';
    });
    root.addEventListener('pointerleave', () => {
      guide.setAttribute('visibility', 'hidden');
      reading.textContent = '';
    });
  }
  return root;
}

/**
 * Panels side by side where they fit and stacked where they do not.
 *
 * Each is drawn at the width it is given rather than scaled to it, so the
 * lettering is the same size on a phone as on a desk. The drawing is one
 * image to a screen reader, described by `description`.
 */
export function figure(
  panels: readonly Panel[],
  description: string,
  caption: Child,
): HTMLElement {
  const slots = panels.map((panel, index) => {
    const slot = el('div', { class: 'figure__panel' });
    const letter = panels.length > 1 ? String.fromCharCode(97 + index) : null;
    let drawn = 0;
    new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      if (width === drawn || width === 0) return;
      drawn = width;
      slot.replaceChildren(drawPanel(panel, letter, width));
    }).observe(slot);
    return slot;
  });
  return el(
    'figure',
    { class: 'figure' },
    el(
      'div',
      { class: 'figure__panels', role: 'img', 'aria-label': description },
      ...slots,
    ),
    el('figcaption', {}, caption),
  );
}
