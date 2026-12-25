/**
 * The whole DOM vocabulary the pages use.
 *
 * There is no framework and no template language. Every page builds its
 * output by calling `el`, which is a thin wrapper over
 * `document.createElement` that takes attributes and children. That is
 * enough for pages that render a table and some prose, and it keeps the
 * output escaped by construction: text goes in as a string and comes out as
 * a text node, never as parsed HTML.
 *
 * Nothing in src/core/ may import this file. The audit enforces the reverse
 * direction, that core never touches the DOM, by refusing `node:` imports
 * under src/ and by this module being the only place `document` appears.
 */

import { formulaRuns, markup, proseRuns, raisedRuns, type Run } from './format.ts';

export { count, percent, sig } from './format.ts';

export type Child = Node | string | number | null | undefined | false;

export interface Attributes {
  readonly class?: string;
  readonly id?: string;
  readonly type?: string;
  readonly href?: string;
  readonly title?: string;
  readonly value?: string;
  readonly colspan?: number;
  readonly open?: boolean;
  readonly selected?: boolean;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly min?: string;
  readonly max?: string;
  readonly step?: string;
  readonly lang?: string;
  readonly for?: string;
  readonly inputmode?: string;
  readonly placeholder?: string;
  /** File input filter, as `accept` on an `<input type="file">`. */
  readonly accept?: string;
  readonly scope?: string;
  readonly rows?: number;
  readonly readonly?: boolean;
  readonly 'aria-label'?: string;
  readonly 'aria-hidden'?: string;
  readonly role?: string;
  readonly 'aria-pressed'?: string;
  readonly 'aria-live'?: string;
  readonly 'data-severity'?: string;
  readonly onclick?: (event: MouseEvent) => void;
  readonly oninput?: (event: Event) => void;
  readonly onchange?: (event: Event) => void;
  readonly ontoggle?: (event: Event) => void;
}

/** Create an element with attributes and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2), value as EventListener);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  append(node, children);
  return node;
}

export function append(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child !== 'string' && typeof child !== 'number') {
      parent.appendChild(child);
      continue;
    }
    // Superiors and inferiors written in Unicode, as in 10\u2076 and K\u209b,
    // are set as elements. The faces draw those characters unevenly.
    const runs = raisedRuns(String(child));
    if (runs.length === 1 && runs[0].kind === 'text') {
      parent.appendChild(document.createTextNode(runs[0].text));
    } else {
      parent.appendChild(typeset(runs));
    }
  }
}

/** Replace an element's contents. */
export function replace(parent: Element, ...children: Child[]): void {
  parent.replaceChildren();
  append(parent, children);
}

export function byId<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`No element with id "${id}".`);
  return found as T;
}

/** Runs of notation from format.ts as elements. */
export function typeset(runs: readonly Run[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  append(
    fragment,
    runs.map(({ kind, text }) =>
      kind === 'text'
        ? text
        : kind === 'sub' || kind === 'sup'
          ? el(kind, {}, text)
          : el(kind === 'small' ? 'span' : 'i', { class: kind }, text),
    ),
  );
  return fragment;
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** Create an SVG element. Nested lists of children are flattened. */
export function svg(
  tag: string,
  attributes: Readonly<Record<string, string | number | undefined>> = {},
  ...children: (Child | readonly unknown[])[]
): SVGElement {
  const node = document.createElementNS(SVG_NAMESPACE, tag) as SVGElement;
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) node.setAttribute(key, String(value));
  }
  append(node, children.flat(Infinity) as Child[]);
  return node;
}

/**
 * Runs of notation inside an SVG `<text>`. `baseline-shift` is not
 * implemented everywhere, so inferiors move with `dy` and move back.
 */
export function typesetSvg(runs: readonly Run[]): Child[] {
  let shift = 0;
  return runs.map((run) => {
    const level = run.kind === 'sub' ? 0.28 : run.kind === 'sup' ? -0.36 : 0;
    const move = level - shift;
    shift = level;
    const small = level !== 0;
    return svg(
      'tspan',
      {
        class: run.kind === 'text' ? undefined : `run-${run.kind}`,
        // The shift is in units of the full size; an inferior's own em is
        // smaller, so its step is scaled up to match.
        dy: move === 0 ? undefined : `${(move / (small ? 0.7 : 1)).toFixed(3)}em`,
      },
      run.text,
    );
  });
}

/** A chemical formula with its counts as inferiors. */
export function formula(source: string): HTMLElement {
  return el('span', { class: 'formula' }, typeset(formulaRuns(source)));
}

const SEVERITY_LABEL: Readonly<Record<string, readonly [string, string]>> = {
  error: ['Important', 'Importante'],
  warn: ['Caution', 'Precauci\u00f3n'],
  info: ['Note', 'Nota'],
};

/** What a note is called on the page, in the language of its text. */
export function severityLabel(severity: string, lang: Language = 'en'): string {
  return SEVERITY_LABEL[severity]?.[lang === 'es' ? 1 : 0] ?? severity;
}

const STATUS_LABEL: Readonly<Record<string, string>> = {
  verified: 'Verified',
  'needs-verification': 'Needs verification',
  'open-question': 'Open question',
  convention: 'Chosen here',
};

/** Which blocks are open, so that typing in a field does not close them. */
const openBlocks = new Set<string>();

/**
 * A collapsible block holding the equation behind a number and the source
 * it rests on.
 *
 * Every computed quantity on every page gets one. It is a `<details>`
 * element rather than a scripted panel so that it needs no JavaScript, is
 * keyboard-accessible for free, and -- the reason that matters here --
 * expands in the printed page when the browser is asked to print it open.
 */
export function provenanceBlock(options: {
  readonly summary: string;
  readonly equation: string;
  readonly explanation: string;
  readonly citations?: readonly {
    readonly citation: string;
    readonly status: string;
    readonly doi?: string;
    readonly url?: string;
  }[];
}): HTMLElement {
  const links: Child[] = [];
  for (const source of options.citations ?? []) {
    const target =
      source.doi !== undefined
        ? `https://doi.org/${source.doi}`
        : source.url;
    links.push(
      el(
        'li',
        { class: 'citation' },
        el(
          'span',
          { class: `status status-${source.status}` },
          STATUS_LABEL[source.status] ?? source.status,
        ),
        ' ',
        target === undefined
          ? typeset(proseRuns(source.citation))
          : el('a', { href: target }, typeset(proseRuns(source.citation))),
      ),
    );
  }

  const block = el(
    'details',
    {
      class: 'provenance',
      open: openBlocks.has(options.summary),
      ontoggle: () => {
        if (block.open) openBlocks.add(options.summary);
        else openBlocks.delete(options.summary);
      },
    },
    el('summary', {}, options.summary),
    el('p', { class: 'equation' }, typeset(markup(options.equation))),
    el('p', { class: 'explanation' }, options.explanation),
    links.length === 0
      ? el(
          'p',
          { class: 'explanation' },
          'There is no source to cite. Nothing here is a stored value, so ' +
            'it can be checked by hand.',
        )
      : el('ul', { class: 'citations' }, ...links),
  );
  return block;
}

export type IconName =
  | 'add'
  | 'remove'
  | 'copy'
  | 'download'
  | 'upload'
  | 'keep'
  | 'print';

/** An icon beside or instead of a word; the word is always there to be read. */
export function icon(name: IconName): HTMLElement {
  return el('span', { class: `icon icon--${name}`, 'aria-hidden': 'true' });
}

/** A button that adds a line to a list. */
export function addButton(label: string, onclick: () => void): HTMLButtonElement {
  return el('button', { type: 'button', class: 'add', onclick }, icon('add'), label);
}

/**
 * A button that takes away the line it stands on. Drawn as a cross, because
 * the same word five times under each other reads as content.
 *
 * Whoever works from the keyboard is left on the line that took its place
 * and not at the top of the page.
 */
export function removeButton(label: string, onclick: () => void): HTMLButtonElement {
  const button = el(
    'button',
    {
      type: 'button',
      class: 'remove',
      title: label,
      'aria-label': label,
      onclick: () => {
        const list = button.parentElement?.parentElement;
        const crosses = () =>
          Array.from(list?.querySelectorAll<HTMLElement>('.remove') ?? []);
        const at = crosses().indexOf(button);
        onclick();
        const left = crosses();
        left[Math.min(at, left.length - 1)]?.focus();
      },
    },
    icon('remove'),
  );
  return button;
}

/**
 * A file from this computer, read as text and handed over. The native control
 * is there for the keyboard and for a screen reader, and only its label shows.
 */
export function fileButton(
  label: string,
  accept: string,
  onText: (text: string) => void,
): HTMLElement {
  const input = el('input', {
    type: 'file',
    accept,
    onchange: () => {
      const file = input.files?.[0];
      if (file === undefined) return;
      void file.arrayBuffer().then((bytes) => {
        // Instruments on Windows often write UTF-16, and say so in two bytes.
        const [a, b] = new Uint8Array(bytes);
        const encoding =
          a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8';
        onText(new TextDecoder(encoding).decode(bytes));
        // So that the same file can be chosen again after it changes.
        input.value = '';
      });
    },
  });
  return el('label', { class: 'file' }, input, icon('upload'), el('span', {}, label));
}

/** Buttons that are saying so, and what they say when they are not. */
const reporting = new WeakMap<HTMLButtonElement, { label: string; timer: number }>();

/** Say on a button what happened, for two seconds and without moving its neighbors. */
export function reportOnButton(
  button: HTMLButtonElement,
  message: string,
  done: boolean,
): void {
  const earlier = reporting.get(button);
  if (earlier !== undefined) window.clearTimeout(earlier.timer);
  const label = earlier?.label ?? button.textContent ?? '';
  button.style.minWidth = `${button.offsetWidth}px`;
  button.textContent = message;
  button.classList.toggle('is-done', done);
  const timer = window.setTimeout(() => {
    button.textContent = label;
    button.style.minWidth = '';
    button.classList.remove('is-done');
    reporting.delete(button);
  }, 2000);
  reporting.set(button, { label, timer });
}

/** Copy text to the clipboard and report on the button that asked. */
export async function copyToClipboard(
  text: string,
  button: HTMLButtonElement,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    reportOnButton(button, 'Copied', true);
  } catch {
    reportOnButton(button, 'Selected, now copy it', false);
    // The clipboard API needs a secure context; selecting the text at least
    // lets the keyboard shortcut work when opened from a file:// URL.
    const area = el('textarea', { class: 'offscreen' }, text);
    document.body.appendChild(area);
    area.select();
    window.setTimeout(() => area.remove(), 10_000);
  }
}

/**
 * Print one part of the page. The stylesheet keeps only what `data-print` on
 * the root names; the browser's own print command prints the whole page.
 */
export function printOnly(part: string): void {
  const root = document.documentElement;
  root.setAttribute('data-print', part);
  window.addEventListener(
    'afterprint',
    () => root.removeAttribute('data-print'),
    { once: true },
  );
  window.print();
}

/** Offer a string as a file download. */
export function download(
  filename: string,
  text: string,
  mime: string,
): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url });
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * A list of plain-string notes, as the stock, limiting and counting modules
 * produce them. The carbon module's warnings are richer (bilingual, with a
 * severity) and have their own renderer.
 */
export function noteList(
  notes: readonly string[],
  severity: 'info' | 'warn' | 'error' = 'warn',
): HTMLElement {
  if (notes.length === 0) {
    return el('p', { class: 'muted' }, 'Nothing to flag.');
  }
  return el(
    'ul',
    { class: 'warnings' },
    ...notes.map((note) =>
      el(
        'li',
        { 'data-severity': severity },
        el('span', { class: 'severity' }, severityLabel(severity)),
        el('span', { class: 'warning-text' }, typeset(proseRuns(note))),
      ),
    ),
  );
}

/** A two-column definition table, for a handful of figures. */
export function figures(
  rows: readonly (readonly [string, string] | null)[],
): HTMLElement {
  return el(
    'table',
    { class: 'figures' },
    el(
      'tbody',
      {},
      ...rows
        .filter((row): row is readonly [string, string] => row !== null)
        .map(([label, value]) =>
          el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, value)),
        ),
    ),
  );
}

let lastId = 0;
function nextId(): string {
  lastId += 1;
  return `field-${lastId}`;
}

/** A labeled number input. */
export function numberField(options: {
  readonly label: string;
  readonly value: number | string;
  readonly min?: string;
  readonly step?: string;
  readonly onInput: () => void;
}): { readonly field: HTMLElement; readonly input: HTMLInputElement } {
  const id = nextId();
  const input = el('input', {
    id,
    type: 'number',
    inputmode: 'decimal',
    value: String(options.value),
    min: options.min ?? '0',
    step: options.step ?? 'any',
    oninput: options.onInput,
  });
  return {
    field: el(
      'div',
      { class: 'field' },
      el('label', { for: id }, options.label),
      input,
    ),
    input,
  };
}

/** A labeled select over a list of values. */
export function selectField<T extends string>(options: {
  readonly label: string;
  readonly values: readonly T[];
  readonly labels?: (value: T) => string;
  readonly selected: T;
  readonly onChange: () => void;
}): { readonly field: HTMLElement; readonly select: HTMLSelectElement } {
  const id = nextId();
  const select = el(
    'select',
    { id, 'aria-label': options.label, onchange: options.onChange },
    ...options.values.map((value) =>
      el(
        'option',
        { value, selected: value === options.selected },
        options.labels === undefined ? value : options.labels(value),
      ),
    ),
  );
  return {
    field: el(
      'div',
      { class: 'field' },
      el('label', { for: id }, options.label),
      select,
    ),
    select,
  };
}

export type Language = 'en' | 'es';

/**
 * The English/Spanish toggle.
 *
 * The data layer is already bilingual: every warning and the whole methods
 * paragraph exist in both languages. Showing both at once doubles the
 * reading; showing one and discarding the other wastes the translation. A
 * toggle keeps both and shows one, and the CSS does the hiding by `lang`
 * attribute so there is nothing to re-render.
 *
 * The page chrome stays English for now; see docs/roadmap.md.
 */
export function languageToggle(
  initial: Language,
  onChange: () => void,
): {
  readonly element: HTMLElement;
  readonly current: () => Language;
} {
  let language: Language = initial;
  const codes: readonly Language[] = ['en', 'es'];

  const buttons = codes.map((code) =>
    el(
      'button',
      {
        type: 'button',
        'aria-pressed': String(code === language),
        onclick: () => {
          language = code;
          for (const [index, button] of buttons.entries()) {
            button.setAttribute('aria-pressed', String(codes[index] === code));
          }
          onChange();
        },
      },
      code === 'en' ? 'English' : 'Espa\u00f1ol',
    ),
  );

  return {
    element: el('div', { class: 'lang-toggle' }, ...buttons),
    current: () => language,
  };
}
