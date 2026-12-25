/**
 * Where the names inside a plot go.
 *
 * The plots redraw at any width and for any values the reader enters, so a
 * position that is clear today sits on a curve tomorrow. Each label is
 * therefore given a list of places that would all be right, best first, and
 * takes the one that covers the least: other labels, curves, marks, and
 * above all the edge of the frame, where it would be cut.
 *
 * Pure geometry in pixels, with no DOM, so that the rule can be tested.
 */

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export type Point = readonly [x: number, y: number];
export type Anchor = 'start' | 'middle' | 'end';

/** A place for a label: the point its baseline is anchored to. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly anchor: Anchor;
}

export interface Wanted {
  readonly width: number;
  /** Every acceptable place, the preferred ones first. */
  readonly places: readonly Place[];
}

const ASCENT = 9;
const DESCENT = 3;

/** What a label of this width covers at a place. */
export function boxAt(place: Place, width: number): Box {
  const x0 =
    place.x - (place.anchor === 'end' ? width : place.anchor === 'middle' ? width / 2 : 0);
  return { x0, x1: x0 + width, y0: place.y - ASCENT, y1: place.y + DESCENT };
}

export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
}

/** How far a box reaches past the frame, summed over its sides. */
function outside(box: Box, frame: Box): number {
  return (
    Math.max(0, frame.x0 - box.x0) +
    Math.max(0, box.x1 - frame.x1) +
    Math.max(0, frame.y0 - box.y0) +
    Math.max(0, box.y1 - frame.y1)
  );
}

/** Points no more than `step` apart along a line, so a box cannot slip through. */
export function densify(points: readonly Point[], step = 3): Point[] {
  const out: Point[] = [];
  for (const [index, [x, y]] of points.entries()) {
    if (index > 0) {
      const [px, py] = points[index - 1];
      const pieces = Math.ceil(Math.hypot(x - px, y - py) / step);
      for (let i = 1; i < pieces; i += 1) {
        out.push([px + ((x - px) * i) / pieces, py + ((y - py) * i) / pieces]);
      }
    }
    out.push([x, y]);
  }
  return out;
}

/**
 * Around a mark: beside it first, then above and below, then further out
 * for the case of many marks close together.
 */
export function aroundMark(
  x: number,
  y: number,
  prefer: Anchor = 'start',
): Place[] {
  const beside = (away: number, down: number): Place[] => [
    { x: x + away, y: y + down, anchor: 'start' },
    { x: x - away, y: y + down, anchor: 'end' },
  ];
  const near: Place[] = [
    ...beside(9, -7),
    ...beside(9, 14),
    ...beside(9, 4),
    { x, y: y - 11, anchor: 'middle' },
    { x, y: y + 18, anchor: 'middle' },
  ];
  const far = [1, 2, 3, 4, 5, 6].flatMap((tier) => [
    ...beside(9, -7 - 13 * tier),
    ...beside(9, 14 + 13 * tier),
    ...beside(24, -7 - 13 * tier),
    ...beside(24, 14 + 13 * tier),
    { x, y: y - 11 - 13 * tier, anchor: 'middle' as const },
    { x, y: y + 18 + 13 * tier, anchor: 'middle' as const },
  ]);
  return [
    ...near.filter((place) => place.anchor === prefer),
    ...near.filter((place) => place.anchor !== prefer),
    ...far,
  ];
}

/**
 * From a mark to a name that had to go further out, or null when the name is
 * close enough to be read as its own.
 */
export function leader(
  x: number,
  y: number,
  place: Place,
  width: number,
): readonly [Point, Point] | null {
  const box = boxAt(place, width);
  const to: Point = [
    Math.min(Math.max(x, box.x0 + 2), box.x1 - 2),
    y < box.y0 ? box.y0 + 1 : y > box.y1 ? box.y1 : y,
  ];
  const length = Math.hypot(to[0] - x, to[1] - y);
  if (length < 17) return null;
  return [[x + ((to[0] - x) * 7) / length, y + ((to[1] - y) * 7) / length], to];
}

/**
 * Along a curve, just above or below it, the nearest to `x` first. The
 * distance is taken over the whole width of the text, so that a steep curve
 * pushes its name further away than a flat one.
 */
export function alongCurve(
  curve: readonly Point[],
  width: number,
  x: number,
): Place[] {
  const line = densify(curve);
  const from = Math.min(...line.map(([px]) => px));
  const to = Math.max(...line.map(([px]) => px));
  const places: Place[] = [];
  for (let left = from + 4; left + width <= to; left += 8) {
    const above = line.filter(([px]) => px >= left - 2 && px <= left + width + 2);
    if (above.length === 0) continue;
    const ys = above.map(([, y]) => y);
    places.push(
      { x: left, y: Math.min(...ys) - DESCENT - 3, anchor: 'start' },
      { x: left, y: Math.max(...ys) + ASCENT + 4, anchor: 'start' },
    );
  }
  return places.sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
}

/**
 * A place for every label, decided in the order given.
 *
 * `solid` are points a label should not cover, from curves, marks and
 * lines. Covering one costs more than any difference of preference, a
 * second label more than that, and leaving the frame more than anything.
 */
export function placeLabels(
  wanted: readonly Wanted[],
  frame: Box,
  solid: readonly Point[],
): (Place | null)[] {
  const taken: Box[] = [];
  return wanted.map(({ width, places }) => {
    let best: Place | null = null;
    let least = Infinity;
    for (const [rank, place] of places.entries()) {
      const box = boxAt(place, width);
      const covered = solid.filter(
        ([x, y]) => x > box.x0 - 1 && x < box.x1 + 1 && y > box.y0 - 2 && y < box.y1 + 1,
      ).length;
      const shared = taken.reduce((sum, other) => sum + overlap(box, other), 0);
      const cost =
        rank * 0.2 + covered * 20 + shared * 40 + outside(box, frame) * 1000;
      if (cost < least) {
        least = cost;
        best = place;
      }
    }
    if (best !== null) taken.push(boxAt(best, width));
    return best;
  });
}

/** Heights at least `gap` apart, moved as little as that allows. */
export function spread(
  heights: readonly number[],
  gap: number,
  low: number,
  high: number,
): number[] {
  const order = heights.map((_, i) => i).sort((a, b) => heights[a] - heights[b]);
  const out = [...heights];
  // Down the page first, then back up from the foot of the frame.
  let floor = low;
  for (const i of order) {
    out[i] = Math.max(out[i], floor);
    floor = out[i] + gap;
  }
  let ceiling = high;
  for (const i of [...order].reverse()) {
    out[i] = Math.min(out[i], ceiling);
    ceiling = out[i] - gap;
  }
  return out;
}
