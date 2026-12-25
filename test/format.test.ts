import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  count,
  formulaRuns,
  markup,
  nameRuns,
  percent,
  plain,
  proseRuns,
  raisedRuns,
  scientific,
  scientificNotation,
  sig,
} from '../src/web/format.ts';
import { loadLibrary } from '../src/index.ts';

const text = (runs: readonly { text: string }[]) =>
  runs.map((run) => run.text).join('');

describe('numbers on the page', () => {
  it('keeps significant figures across five orders of magnitude', () => {
    assert.equal(sig(22.6576), '22.66');
    assert.equal(sig(0.0123456), '0.01235');
    assert.equal(sig(1332.4), '1332');
  });

  it('rounds up a decade without gaining a figure', () => {
    assert.equal(sig(9.9996), '10.00');
    assert.equal(sig(99.96, 3), '100');
  });

  it('never prints a small quantity as zero', () => {
    assert.equal(sig(1.2e-7, 2), '1.2 \u00d7 10\u207b\u2077');
    assert.equal(sig(0), '0');
  });

  it('writes exponents as superiors and minus as a minus', () => {
    assert.equal(scientific(5e6), '5.00 \u00d7 10\u2076');
    assert.equal(scientific(-2.5e-4, 2), '\u22122.5 \u00d7 10\u207b\u2074');
    assert.equal(sig(-3.5, 2), '\u22123.5');
  });

  it('marks what does not exist and what has no end', () => {
    assert.equal(sig(null), '\u2013');
    assert.equal(percent(null), '\u2013');
    assert.equal(sig(Number.POSITIVE_INFINITY), '\u221e');
  });

  it('switches a count to scientific notation at a hundred thousand', () => {
    assert.equal(count(99_000), '99000');
    assert.equal(count(1e8), '1.00 \u00d7 10\u2078');
  });

  it('gives back a typed figure as typed', () => {
    assert.equal(plain(50), '50');
    assert.equal(plain(0.25), '0.25');
  });
});

describe('notation', () => {
  it('lowers the counts of a formula and not its water coefficient', () => {
    const runs = formulaRuns('C2H3NaO2*3H2O');
    assert.deepEqual(
      runs.filter((run) => run.kind === 'sub').map((run) => run.text),
      ['2', '3', '2', '2'],
    );
    assert.equal(text(runs), 'C2H3NaO2 \u00b7 3H2O');
  });

  it('lowers the count after a bracket', () => {
    const subs = formulaRuns('(NH4)2SO4').filter((run) => run.kind === 'sub');
    assert.deepEqual(subs.map((run) => run.text), ['4', '2', '4']);
  });

  it('loses no character of any formula or name in the library', () => {
    for (const { spec } of loadLibrary().compounds.values()) {
      assert.equal(
        text(formulaRuns(spec.formula)).replaceAll(' \u00b7 ', '*'),
        spec.formula,
      );
      assert.equal(text(nameRuns(spec.name)), spec.name);
    }
  });

  it('reads the markup used for equations and axis labels', () => {
    assert.deepEqual(markup('*K*_{s} = 5'), [
      { kind: 'variable', text: 'K' },
      { kind: 'sub', text: 's' },
      { kind: 'text', text: ' = 5' },
    ]);
  });

  it('pulls Unicode superiors and inferiors out of the text', () => {
    assert.deepEqual(raisedRuns('5 \u00d7 10\u207b\u2077 mol'), [
      { kind: 'text', text: '5 \u00d7 10' },
      { kind: 'sup', text: '\u22127' },
      { kind: 'text', text: ' mol' },
    ]);
    assert.deepEqual(raisedRuns('plain'), [{ kind: 'text', text: 'plain' }]);
  });

  it('prints curly quotation marks for typewriter ones', () => {
    assert.equal(
      text(proseRuns('the reference\'s "equal" dose')),
      'the reference\u2019s \u201cequal\u201d dose',
    );
  });

  it('sets organisms and small molecules inside engine prose', () => {
    const runs = proseRuns('S. cerevisiae respires to CO2.');
    assert.deepEqual(runs[0], { kind: 'taxon', text: 'S. cerevisiae' });
    assert.deepEqual(runs.at(-2), { kind: 'sub', text: '2' });
  });
});

describe('scientific notation on the page', () => {
  it('sets what toExponential produced as a scientist writes it', () => {
    assert.equal(scientificNotation('1.00e+8'), '1.00 \u00d7 10\u2078');
    assert.equal(scientificNotation('3.5e-7'), '3.5 \u00d7 10\u207b\u2077');
    assert.equal(scientificNotation('-2.5e+3'), '\u22122.5 \u00d7 10\u00b3');
    assert.equal(scientificNotation('1e+12'), '1 \u00d7 10\u00b9\u00b2');
  });

  it('carries the surrounding sentence through', () => {
    assert.equal(
      scientificNotation('A bottleneck of 1.00e+8 cells.'),
      'A bottleneck of 1.00 \u00d7 10\u2078 cells.',
    );
  });

  it('leaves alone anything without the sign toExponential always writes', () => {
    // A person types 1e8; an identifier or a hash may hold a letter e
    // between digits. Neither is a number this function produced, and
    // rewriting them would corrupt text rather than set it.
    for (const text of ['1e8', '3e4f2a', 'take5e7', 'Fe2O3']) {
      assert.equal(scientificNotation(text), text);
    }
  });

  it('typesets the exponent rather than leaving a bare character', () => {
    // The whole point is that the superior digits reach the markup, so
    // the faces do not have to draw them.
    const parts = raisedRuns('1.00e+8 cells');
    assert.deepEqual(
      parts.map((run) => [run.kind, run.text]),
      [
        ['text', '1.00 \u00d7 10'],
        ['sup', '8'],
        ['text', ' cells'],
      ],
    );
  });
});
