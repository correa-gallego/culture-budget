import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  alongCurve,
  aroundMark,
  boxAt,
  densify,
  overlap,
  placeLabels,
  spread,
  type Point,
  type Wanted,
} from '../src/web/labels.ts';

const frame = { x0: 56, y0: 34, x1: 400, y1: 196 };

/** Points of the line that a label at this place would cover. */
const covered = (line: readonly Point[], place: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }, width: number) => {
  const box = boxAt(place, width);
  return densify(line).filter(([x, y]) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1).length;
};

describe('names inside a plot', () => {
  const falling: Point[] = Array.from({ length: 60 }, (_, i) => [56 + i * 5.8, 40 + 150 * (1 - 0.94 ** i)]);

  it('keeps every name inside the frame, wherever the mark falls', () => {
    for (let x = 56; x <= 400; x += 8) {
      for (let y = 40; y <= 190; y += 10) {
        const [place] = placeLabels([{ width: 90, places: aroundMark(x, y) }], frame, []);
        const box = boxAt(place!, 90);
        assert.ok(box.x0 >= frame.x0 && box.x1 <= frame.x1, `cut at the side, mark at ${x}, ${y}`);
        assert.ok(box.y0 >= frame.y0 && box.y1 <= frame.y1, `cut above or below, mark at ${x}, ${y}`);
      }
    }
  });

  it('does not write over the curve it names', () => {
    const [place] = placeLabels(
      [{ width: 120, places: alongCurve(falling, 120, 100) }],
      frame,
      densify(falling),
    );
    assert.equal(covered(falling, place!, 120), 0);
  });

  it('does not write two names over each other', () => {
    const wanted: Wanted[] = [
      { width: 70, places: aroundMark(200, 100) },
      { width: 110, places: aroundMark(214, 104) },
      { width: 90, places: aroundMark(190, 96) },
    ];
    const boxes = placeLabels(wanted, frame, []).map((place, i) => boxAt(place!, wanted[i].width));
    assert.equal(overlap(boxes[0], boxes[1]), 0);
    assert.equal(overlap(boxes[0], boxes[2]), 0);
    assert.equal(overlap(boxes[1], boxes[2]), 0);
  });

  it('takes the preferred place when nothing is in the way', () => {
    const places = aroundMark(200, 100, 'end');
    assert.deepEqual(placeLabels([{ width: 60, places }], frame, [])[0], places[0]);
    assert.equal(places[0].anchor, 'end');
  });

  it('has no place for a name longer than its curve, and says so', () => {
    assert.deepEqual(alongCurve([[56, 50], [90, 60]], 200, 60), []);
    assert.deepEqual(placeLabels([{ width: 200, places: [] }], frame, []), [null]);
  });
});

describe('names at the ends of curves', () => {
  it('separates close ends and keeps their order', () => {
    const out = spread([64, 78, 77, 106], 14, 34, 192);
    const sorted = [...out].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i] - sorted[i - 1] >= 14 - 1e-9);
    assert.ok(out[2] < out[1]);
  });

  it('stays above the foot of the frame', () => {
    assert.ok(Math.max(...spread([190, 191, 192], 14, 34, 192)) <= 192);
  });

  it('leaves alone what is already apart', () => {
    assert.deepEqual(spread([40, 80, 120], 14, 34, 192), [40, 80, 120]);
  });
});
