import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { documentCsv } from '../src/core/document.ts';
import { documentLatex } from '../src/core/latex.ts';
import { everyDocument } from './fixtures.ts';

/**
 * The house prose rules, enforced on everything a reader can see.
 *
 * Two of them are mechanical and were both broken in this repository at
 * the same time, which is why they are a test and not a convention:
 *
 *   no em dashes, and American spelling in every visible string.
 *
 * The spelling rule exempts code identifiers, and that exemption is what
 * makes a plain search useless: `analyseLimiting`, `equalise` and
 * `millilitresForMass` are API names and must not be renamed, while the
 * same letters inside a sentence must be. So the scan runs over rendered
 * text and over document content, never over source code, and the only
 * identifiers it can still meet are the few that appear inside a string
 * on purpose. Those are listed below by name.
 */

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Identifiers that legitimately appear inside visible text. */
const IDENTIFIERS = [
  'analyseLimiting',
  'equalise',
  'normaliseFormula',
  'millilitresForMass',
  'fisher-randomisation',
  'sterilisation-note',
  'initialise',
];

const BRITISH = new RegExp(
  '\\b(?:' +
    [
      'randomis(?:e|es|ed|ing|ation)',
      'normalis(?:e|es|ed|ing|ation)',
      'equalis(?:e|es|ed|ing|ation)',
      // Not `analyses`: that is the correct American plural of the noun,
      // and it is far commoner here than the British third person of the
      // verb, which is what the word would otherwise have to be.
      'analys(?:e|ed|ing|er)',
      'characteris(?:e|es|ed|ing|ation)',
      'standardis(?:e|es|ed|ing|ation)',
      'sterilis(?:e|es|ed|ing|ation)',
      'minimis(?:e|es|ed|ing)',
      'maximis(?:e|es|ed|ing)',
      'organis(?:e|es|ed|ing|ation)',
      'summaris(?:e|es|ed|ing)',
      'recognis(?:e|es|ed|ing)',
      'utilis(?:e|es|ed|ing)',
      'serialis(?:e|es|ed|ing)',
      'colour[a-z]*',
      'behaviour[a-z]*',
      'neighbour[a-z]*',
      'favour[a-z]*',
      'centre[a-z]*',
      'litres?',
      'metres?',
      'fibre',
      'labelled',
      'labelling',
      'modelling',
      'practise',
      'defence',
      'licence',
      'grey',
      'sulphur',
      'programme',
      'aluminium',
    ].join('|') +
    ')\\b',
  'gi',
);

/**
 * Strip what the rules exempt, then look for what is left.
 *
 * Two exemptions, both from the rules themselves. Code identifiers are
 * exempt because the rules say so. A quotation is exempt because it is
 * the source's prose and not this project's, and correcting a
 * quotation's spelling would be falsifying it: Davies wrote “mols. per
 * litre” and that is what he wrote. The rules also require typographic
 * quotation marks, which is what makes the exemption unambiguous here,
 * since a straight apostrophe cannot be told from an opening quote.
 */
function offences(text: string): readonly string[] {
  let scrubbed = text.replace(/\u201c[^\u201d]*\u201d/g, ' ');
  for (const identifier of IDENTIFIERS) {
    scrubbed = scrubbed.split(identifier).join(' ');
  }
  const found = new Set<string>();
  if (scrubbed.includes('\u2014')) found.add('em dash');
  for (const match of scrubbed.matchAll(BRITISH)) {
    found.add(match[0].toLowerCase());
  }
  return [...found];
}

/**
 * The text of an HTML page as a reader sees it: elements and comments
 * removed, entities for the dash resolved, scripts and styles dropped
 * along with their contents.
 */
function pageText(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    // Attributes a reader does see.
    .replace(/<[^>]*\b(?:alt|title|content|aria-label)="([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&mdash;/g, '\u2014')
    .replace(/&nbsp;/g, ' ');
}

describe('house prose rules', () => {
  test('no page carries an em dash or a British spelling', () => {
    const directory = here('../web');
    const pages = readdirSync(directory).filter((name) => name.endsWith('.html'));
    assert.ok(pages.length >= 8, 'expected every calculator page to be found');
    for (const page of pages) {
      const found = offences(pageText(readFileSync(`${directory}/${page}`, 'utf8')));
      assert.deepEqual(found, [], `web/${page}: ${found.join(', ')}`);
    }
  });

  /**
   * The documents carry text the pages never show: table headings,
   * column units, the notes that travel with an export. A reader meets
   * them in a CSV, in a JSON record and in a printed PDF, so they are
   * visible strings too.
   */
  test('no exported document carries one either', () => {
    for (const document of everyDocument()) {
      const text = [
        document.title,
        document.subtitle,
        ...document.sections.flatMap((section) => {
          switch (section.kind) {
            case 'table':
              return [
                section.heading,
                section.note ?? '',
                ...section.columns.map((column) => `${column.label} ${column.unit ?? ''}`),
                ...section.rows.flat().map((cell) =>
                  cell.kind === 'text' || cell.kind === 'chem' ? cell.value : '',
                ),
              ];
            case 'figures':
              return [section.heading, ...section.entries.flat()];
            case 'notes':
              return [section.heading, ...section.items.map((note) => note.text)];
            case 'prose':
              return [section.heading, section.text];
          }
        }),
      ].join('\n');
      const found = offences(text);
      assert.deepEqual(found, [], `${document.kind}: ${found.join(', ')}`);
    }
  });

  // The CSV and the LaTeX are what leave the machine, so they are checked
  // as they are written rather than as they are assembled.
  test('no CSV or LaTeX export carries one', () => {
    for (const document of everyDocument()) {
      for (const [format, text] of [
        ['CSV', documentCsv(document)],
        // The LaTeX escape turns an em dash into ---, so the check there
        // is for the escaped form as well as the character.
        ['LaTeX', documentLatex(document).replace(/---/g, '\u2014')],
      ] as const) {
        const found = offences(text);
        assert.deepEqual(found, [], `${document.kind} ${format}: ${found.join(', ')}`);
      }
    }
  });

  test('no prose field of the data files carries one', () => {
    // Keys that hold an identifier, a path or a citation key rather than
    // prose. Everything else in these files is read by someone.
    const identifierKeys = new Set(['id', 'covers', 'doi', 'url', 'sources', 'formula', 'cas']);
    for (const file of ['sources', 'biomass', 'compounds', 'theory']) {
      const data: unknown = JSON.parse(
        readFileSync(here(`../data/${file}.json`), 'utf8'),
      );
      const walk = (node: unknown, key: string, path: string): void => {
        if (typeof node === 'string') {
          if (identifierKeys.has(key)) return;
          const found = offences(node);
          assert.deepEqual(
            found,
            [],
            `data/${file}.json ${path}: ${found.join(', ')} in "${node.slice(0, 80)}"`,
          );
          return;
        }
        if (Array.isArray(node)) {
          node.forEach((item, index) => walk(item, key, `${path}[${index}]`));
          return;
        }
        if (node !== null && typeof node === 'object') {
          for (const [childKey, value] of Object.entries(node)) {
            walk(value, childKey, `${path}.${childKey}`);
          }
        }
      };
      walk(data, '', '');
    }
  });

  // A guard is worth only what it catches, so this checks that it catches.
  test('the scan would notice', () => {
    assert.deepEqual(offences('a plate randomised by seed'), ['randomised']);
    assert.deepEqual(offences('one thing \u2014 and another'), ['em dash']);
    assert.deepEqual(offences('per litre of medium'), ['litre']);
    // And that it leaves alone what the rules exempt.
    assert.deepEqual(offences('analyseLimiting is the function'), []);
    assert.deepEqual(offences('the analysis and its analyses'), []);
    assert.deepEqual(offences('X-ray microanalysis of the organism'), []);
    assert.deepEqual(offences('International Organization for Standardization'), []);
    assert.deepEqual(offences('22.66 g per liter, colored gray'), []);
    // A quotation keeps the source's own spelling and is not an offence.
    assert.deepEqual(
      offences('Davies wrote \u201cmols. per litre or per kg\u201d in 1938'),
      [],
    );
    // But only inside the quotation marks.
    assert.deepEqual(
      offences('\u201cper litre\u201d, and also per litre outside it'),
      ['litre'],
    );
  });
});

/**
 * The README states counts that come from data/sources.json, and one of
 * them was wrong: the verification-route table gave Reading as 10 when
 * the file holds 23, so the table totalled 17 while the paragraph three
 * lines above it said 30 were verified. A reader could have added up the
 * column and caught it; nothing in the repository did.
 *
 * These read the README and the data file and compare them, which is the
 * only kind of check that catches a count going stale.
 */
describe('the counts the README states about provenance', () => {
  const readme = () => readFileSync(here('../README.md'), 'utf8');
  const sources = (): readonly { status: string; verifiedBy?: string }[] => {
    const parsed = JSON.parse(
      readFileSync(here('../data/sources.json'), 'utf8'),
    ) as { sources: { status: string; verifiedBy?: string }[] };
    return parsed.sources;
  };

  const tally = (route: string) =>
    sources().filter(
      (record) => record.status === 'verified' && record.verifiedBy === route,
    ).length;

  test('the verification-route table matches data/sources.json', () => {
    const text = readme();
    // "| Reading | 23 | ..." and its two companions.
    const row = (label: string) => {
      const match = text.match(
        new RegExp(`\\|\\s*${label}\\s*\\|\\s*(\\d+)\\s*\\|`),
      );
      assert.ok(match, `no table row for "${label}" in the README`);
      return Number(match![1]);
    };
    assert.equal(row('Reading'), tally('source'), 'Reading');
    assert.equal(row('Rederivation'), tally('derivation'), 'Rederivation');
    assert.equal(row('External example'), tally('example'), 'External example');
  });

  test('the table adds up to the number of verified sources it claims', () => {
    const text = readme();
    const stated = ['Reading', 'Rederivation', 'External example'].reduce(
      (sum, label) =>
        sum + Number(text.match(new RegExp(`\\|\\s*${label}\\s*\\|\\s*(\\d+)\\s*\\|`))![1]),
      0,
    );
    const verified = sources().filter((record) => record.status === 'verified').length;
    assert.equal(stated, verified, 'the column should total the verified count');
    // And the prose figure beside it, "N of M checkable sources".
    // The README wraps its lines, so the phrase can straddle a newline.
    const prose = text
      .replace(/\s+/g, ' ')
      .match(/(\d+) of (\d+) checkable sources are verified/);
    assert.ok(prose, 'the README should state the checkable-source counts');
    const checkable = sources().filter((record) => record.status !== 'convention').length;
    assert.equal(Number(prose![1]), verified, 'verified');
    assert.equal(Number(prose![2]), checkable, 'checkable');
  });

  test('every page that states the library size states the right one', () => {
    // The README said "thirty-eight" in two places, and the home page and
    // the Lookup page each said it too. The library is the thing that
    // changes, so all four have to follow it, and a number spelled out in
    // words is the easiest kind to leave behind.
    //
    // Only an actual number counts as a statement of the size. Both of
    // Lookup's meta descriptions say "not only the ones in the library",
    // which commits to no figure and is the right way to write a sentence
    // that nobody will remember to update.
    const parsed = JSON.parse(
      readFileSync(here('../data/compounds.json'), 'utf8'),
    ) as { compounds: unknown[] };
    const count = String(parsed.compounds.length);

    /** Number words this project has used for the library size. */
    const SPELLED = new Set([
      'twenty',
      'thirty',
      'thirty-eight',
      'thirty-nine',
      'forty',
      'fifty',
      'sixty',
      'seventy',
      'eighty',
      'ninety',
      'hundred',
    ]);

    const phrases = [
      /not only the ([\w-]+) in the library/g,
      /lifts the ceiling of ([\w-]+) compounds/g,
      /none of the ([\w-]+)\s+compounds carries a claim/g,
      /other pages work from ([\w-]+) compounds/g,
    ];
    const sources: ReadonlyArray<readonly [string, string]> = [
      ['README.md', readme()],
      ['web/index.html', readFileSync(here('../web/index.html'), 'utf8')],
      ['web/lookup.html', readFileSync(here('../web/lookup.html'), 'utf8')],
    ];
    let stated = 0;
    for (const [where, text] of sources) {
      const flat = text.replace(/\s+/g, ' ');
      for (const phrase of phrases) {
        for (const match of flat.matchAll(phrase)) {
          const said = match[1];
          if (/^\d+$/.test(said)) {
            stated += 1;
            assert.equal(
              said,
              count,
              `${where} says "${said}" where the library holds ${count}`,
            );
          } else {
            // A word is only a problem when it is a number.
            assert.ok(
              !SPELLED.has(said.toLowerCase()),
              `${where} spells the library size as "${said}"; it holds ` +
                `${count}, and a spelled-out count goes stale unnoticed`,
            );
          }
        }
      }
    }
    assert.ok(
      stated >= 3,
      `expected the library size to be stated somewhere; found ${stated}`,
    );
  });
});
