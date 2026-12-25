/**
 * Numbers and notation as text, with no DOM.
 *
 * Two halves. The first turns a number into the string a bench can use. The
 * second splits a line of light markup into runs, so that a formula, an
 * equation or an axis label is typeset the same way in HTML and in SVG.
 */

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  '-': '\u207b',
  0: '\u2070',
  1: '\u00b9',
  2: '\u00b2',
  3: '\u00b3',
  4: '\u2074',
  5: '\u2075',
  6: '\u2076',
  7: '\u2077',
  8: '\u2078',
  9: '\u2079',
};

/** What stands in for a figure that does not exist. */
export const ABSENT = '\u2013';

/** Scientific notation as it is printed, 5.00 × 10⁶ rather than 5.00e+6. */
export function scientific(value: number, figures = 3): string {
  const [mantissa, exponent] = value.toExponential(figures - 1).split('e');
  const raised = [...String(Number(exponent))]
    .map((digit) => SUPERSCRIPT[digit])
    .join('');
  return `${mantissa.replace('-', '\u2212')} \u00d7 10${raised}`;
}

/**
 * A number formatted for a bench, not for a computer.
 *
 * Significant figures rather than fixed decimals, because a recipe spans
 * five orders of magnitude: 0.002 mL and 22660 mg are both plausible, and
 * `toFixed(3)` serves neither. Four significant figures is the most a
 * two-decimal balance can use.
 *
 * Outside the range a reader takes in at a glance the notation changes to
 * scientific. Without that, 1.2e-7 printed as "0.000000", which reads as
 * nothing at all.
 */
export function sig(value: number | null, figures = 4): string {
  if (value === null || Number.isNaN(value)) return ABSENT;
  if (!Number.isFinite(value)) return value > 0 ? '\u221e' : '\u2212\u221e';
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size < 1e-3 || size >= 1e6) return scientific(value, figures);
  // The exponent is read after rounding, so 9.9996 at four figures is
  // "10.00" and not "10.000".
  const magnitude = Number(size.toExponential(figures - 1).split('e')[1]);
  return value
    .toFixed(Math.max(0, figures - 1 - magnitude))
    .replace('-', '\u2212');
}

/** A cell count or a density: scientific from a hundred thousand up. */
export function count(value: number | null, figures = 3): string {
  return value !== null && Number.isFinite(value) && Math.abs(value) >= 1e5
    ? scientific(value, figures)
    : sig(value, figures);
}

/** A ratio as a percentage, where 1 means matched. */
export function percent(value: number | null, decimals = 0): string {
  if (value === null || !Number.isFinite(value)) return ABSENT;
  return `${(value * 100).toFixed(decimals)}%`;
}

/**
 * A figure the user typed, given back as typed. A volume entered as 50 is
 * 50 mL; "50.0 mL" would claim a precision nobody stated.
 */
export function plain(value: number): string {
  return String(Number(value.toPrecision(6)));
}

// --- Notation ------------------------------------------------------------

export type RunKind = 'text' | 'variable' | 'sub' | 'sup' | 'taxon' | 'small';

export interface Run {
  readonly kind: RunKind;
  readonly text: string;
}

function runs(
  source: string,
  pattern: RegExp,
  read: (match: RegExpExecArray) => readonly Run[],
): Run[] {
  const out: Run[] = [];
  let from = 0;
  for (const match of source.matchAll(pattern)) {
    if (match.index > from) {
      out.push({ kind: 'text', text: source.slice(from, match.index) });
    }
    out.push(...read(match as RegExpExecArray));
    from = match.index + match[0].length;
  }
  if (from < source.length) out.push({ kind: 'text', text: source.slice(from) });
  return out;
}

/**
 * Markup written by hand in the page modules: `*D*` for a variable,
 * `_{max}` for an inferior, `^{2}` for a superior.
 */
export function markup(source: string): readonly Run[] {
  return runs(source, /\*([^*]+)\*|_\{([^}]+)\}|\^\{([^}]+)\}/g, (match) =>
    match[1] !== undefined
      ? [{ kind: 'variable', text: match[1] }]
      : match[2] !== undefined
        ? [{ kind: 'sub', text: match[2] }]
        : [{ kind: 'sup', text: match[3] }],
  );
}

/** A stored formula, `C2H3NaO2*3H2O`, with its counts as inferiors. */
export function formulaRuns(formula: string): readonly Run[] {
  return runs(formula, /\s*[*\u00b7]\s*(\d*)|(?<=[A-Za-z)])(\d+)/g, (match) =>
    match[2] !== undefined
      ? [{ kind: 'sub', text: match[2] }]
      : // The coefficient of the water of crystallisation is on the line.
        [{ kind: 'text', text: ` \u00b7 ${match[1]}` }],
  );
}

const LEVEL: Readonly<Record<string, readonly ['sup' | 'sub', string]>> = {
  ...Object.fromEntries(
    Object.entries(SUPERSCRIPT).map(([digit, raised]) => [
      raised,
      ['sup', digit === '-' ? '\u2212' : digit],
    ]),
  ),
  '\u207a': ['sup', '+'],
  ...Object.fromEntries(
    [...'0123456789'].map((digit, i) => [
      String.fromCharCode(0x2080 + i),
      ['sub', digit],
    ]),
  ),
  '\u2098': ['sub', 'm'],
  '\u2090': ['sub', 'a'],
  '\u2093': ['sub', 'x'],
  '\u209b': ['sub', 's'],
  '\u1d62': ['sub', 'i'],
};


/**
 * Computer exponential notation, set as a scientist writes it.
 *
 * `toExponential` is the only way to keep significant figures across the
 * five orders of magnitude a recipe spans, so the engine produces
 * `1.00e+8`, and that string is right in the two places it is consumed
 * as data: a CSV cell a spreadsheet will parse, and LaTeX, where siunitx
 * sets it properly from the same text.
 *
 * On a page it is neither. `1.00e+8` is how a machine writes a number
 * and `1.00 \u00d7 10\u2078` is how the reader of a methods section writes it,
 * and this project puts figures in front of people who would write the
 * second. So the conversion belongs here, at the boundary where engine
 * text becomes a page, rather than in the engine: one rewrite fixes every
 * figure on every page, and the exports keep the form their consumers
 * need.
 *
 * The pattern requires a sign on the exponent, which `toExponential`
 * always emits, so a bare `1e8` typed by a person is left alone, and so
 * is any identifier that happens to contain a letter e between digits.
 */
export function scientificNotation(text: string): string {
  return text.replace(
    /(-?\d(?:\.\d+)?)e([+-])(\d+)/g,
    (_match, mantissa: string, sign: string, exponent: string) => {
      const digits = [...exponent].map((digit) => SUPERSCRIPT[digit]).join('');
      const raised = sign === '-' ? `${SUPERSCRIPT['-']}${digits}` : digits;
      return `${mantissa.replace('-', '\u2212')} \u00d7 10${raised}`;
    },
  );
}

/** Unicode superiors and inferiors, pulled apart from the text around them. */
export function raisedRuns(text: string): readonly Run[] {
  const out: { kind: RunKind; text: string }[] = [];
  for (const character of scientificNotation(text)) {
    const [kind, letter] = LEVEL[character] ?? (['text', character] as const);
    const last = out.at(-1);
    if (last?.kind === kind) last.text += letter;
    else out.push({ kind, text: letter });
  }
  return out.length === 0 ? [{ kind: 'text', text }] : out;
}

/**
 * Prose from the engine and the data files, which is plain text. The three
 * small molecules it names take their inferiors, and organisms take the
 * italic that nomenclature requires.
 */
export function proseRuns(text: string): readonly Run[] {
  return runs(
    // Typewriter quotation marks in the source become the printed ones.
    scientificNotation(text)
      .replace(/(^|[\s(])"/g, '$1\u201c')
      .replaceAll('"', '\u201d')
      .replaceAll("'", '\u2019'),
    /\b(H2O|CO2|NH3)\b|\b(Saccharomyces cerevisiae|S\. cerevisiae|Escherichia coli|E\. coli)\b/g,
    (match) =>
      match[2] !== undefined
        ? [{ kind: 'taxon', text: match[2] }]
        : formulaRuns(match[1]),
  );
}

/** A compound's name, with the D and L of its configuration in small caps. */
export function nameRuns(name: string): readonly Run[] {
  return runs(name, /\b(DL|D|L)(?=-)/g, (match) => [
    { kind: 'small', text: match[1] },
  ]);
}
