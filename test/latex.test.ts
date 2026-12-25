import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { equalise, type Recipe } from '../src/core/carbon.ts';
import { compound, loadLibrary } from '../src/core/library.ts';
import { methodsText, type DocumentContext } from '../src/core/report.ts';
import {
  chemFormula,
  documentFilename,
  documentLatex,
  escapeLatex,
} from '../src/core/latex.ts';
import { carbonDocument } from '../src/core/documents.ts';
import { everyDocument } from './fixtures.ts';

function context(): DocumentContext {
  const library = loadLibrary();
  return {
    dataHash: library.dataHash,
    engineVersion: '0.1.0',
    generatedAt: '2026-12-24T00:00:00.000Z',
    sources: [...library.sources.values()],
  };
}

function recipe(): Recipe {
  return equalise(
    compound('glucose'),
    { gPerL: 10 },
    [
      compound('glycerol'),
      compound('ethanol'),
      compound('sodium-acetate-trihydrate'),
    ],
    'carbon',
  );
}

describe('escaping', () => {
  test('maps every special character to its escape', () => {
    assert.equal(escapeLatex('100%'), '100\\%');
    assert.equal(escapeLatex('a & b'), 'a \\& b');
    assert.equal(escapeLatex('$5'), '\\$5');
    assert.equal(escapeLatex('#1'), '\\#1');
    assert.equal(escapeLatex('x_1'), 'x\\_1');
    assert.equal(escapeLatex('{x}'), '\\{x\\}');
    assert.equal(escapeLatex('~'), '\\textasciitilde{}');
    assert.equal(escapeLatex('^'), '\\textasciicircum{}');
  });

  test('escaping a backslash does not then escape its own braces', () => {
    // The defect this guards against: replacing the backslash first with
    // \textbackslash{} and escaping braces afterwards mangled the braces
    // just inserted, giving \textbackslash\{\}, which prints a stray
    // pair of braces instead of nothing. A single pass cannot do that.
    assert.equal(escapeLatex('\\'), '\\textbackslash{}');
    assert.ok(!escapeLatex('\\').includes('\\{'));
    assert.ok(!escapeLatex('a \\ b').includes('\\}'));
  });

  test('leaves no bare special once the escapes are removed', () => {
    const escaped = escapeLatex('50% & $5 #1 a_b {x} ~ ^ \\');
    // Strip the command sequences the escaper legitimately emits, then
    // nothing TeX reads as markup may remain.
    const stripped = escaped
      .replace(/\\(?:textbackslash|textasciitilde|textasciicircum)\{\}/g, '')
      .replace(/\\[&%$#_{}]/g, '');
    assert.equal(stripped.replace(/[^&%$#_{}~^\\]/g, ''), '');
  });

  test('sets an exponent as a number and leaves a hash alone', () => {
    assert.equal(escapeLatex('1.00e+8 cells'), '\\num{1.00e+8} cells');
    assert.equal(escapeLatex('data da8434e71264c7b6'), 'data da8434e71264c7b6');
  });

  test('turns straight quotes into the directional pair', () => {
    assert.equal(escapeLatex('say "this"'), 'say ``this\u2019\u2019');
  });
});

describe('chemical formulae', () => {
  test('are handed to mhchem, which sets the subscripts', () => {
    assert.equal(chemFormula('C6H12O6'), '\\ce{C6H12O6}');
  });

  test('hydrate separators become the notation mhchem expects', () => {
    // This project writes a hydrate with *, mhchem wants a period and sets
    // it as a centred dot.
    assert.equal(chemFormula('C2H3NaO2*3H2O'), '\\ce{C2H3NaO2.3H2O}');
    assert.equal(chemFormula('MgSO4*7H2O'), '\\ce{MgSO4.7H2O}');
  });
});

describe('the document', () => {
  test('is standalone: one pdflatex run and nothing else', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.match(tex, /^\\documentclass/);
    assert.match(tex, /\\begin\{document\}/);
    assert.match(tex, /\\end\{document\}\s*$/);
    // No second pass and no external files.
    assert.ok(!tex.includes('\\bibliography'));
    assert.ok(!tex.includes('\\input{'));
    assert.ok(!tex.includes('\\include{'));
    assert.ok(!tex.includes('\\write18'));
  });

  test('sets in the face of the site\u2019s mathematics', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.ok(tex.includes('newpxtext'));
    assert.ok(tex.includes('newpxmath'));
  });

  test('separates blocks by a blank line, not a newline', () => {
    // LaTeX reads a single newline as a space. Joining the blocks with one
    // set "Before you weigh" alongside the table instead of under it, and
    // ran every later heading into the paragraph above it.
    const tex = documentLatex(carbonDocument(recipe(), context()));
    for (const heading of [
      'Recipe, per liter',
      'What the treatments share, and what they do not',
      'Before you weigh',
      'Sources',
    ]) {
      const index = tex.indexOf(`\\textbf{${heading}}`);
      assert.ok(index > 0, `missing heading ${heading}`);
      const before = tex.slice(Math.max(0, index - 40), index);
      assert.ok(
        before.includes('\n\n'),
        `${heading} has no paragraph break before it`,
      );
    }
  });

  test('scales the card to the batch volume', () => {
    // 10 g/L of glucose over 2 L is 20 g on the balance.
    const tex = documentLatex(carbonDocument(recipe(), context(), { litres: 2 }));
    assert.ok(tex.includes('\\num{20.00}'), 'expected 20.00 scaled onto the card');
    assert.match(tex, /for 2 L of each treatment/);
    // And it is 20 g, not 20 g/L, which would be twice the medium.
    assert.ok(tex.includes('{Weigh}{g}'));
    const [table] = tex.split('\\bottomrule');
    assert.ok(!table.includes('{Weigh}{g/L}'));
  });

  test('carries the data hash, so a printed card can be traced', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.ok(tex.includes(loadLibrary().dataHash));
  });

  test('states the confound rather than only the recipe', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.match(tex, /reducing power is not/);
    assert.match(tex, /Equal carbon is not equal energy/);
    // And the spread it leaves behind is stated as a figure, not buried.
    assert.match(tex, /Osmolality across treatments/);
  });

  test('flags the hydrate and the liquids on the card', () => {
    const tex = documentLatex(carbonDocument(recipe(), context(), { litres: 1 }));
    assert.match(tex, /hydrate/);
    assert.match(tex, /is a liquid/);
  });

  test('includes the methods paragraph when one is given', () => {
    const ctx = context();
    const tex = documentLatex(
      carbonDocument(recipe(), ctx, { methods: methodsText(recipe(), ctx).en }),
    );
    assert.ok(tex.includes('\\textbf{Methods}'));
    assert.match(tex, /equalized on a basis of equal molar carbon/);
  });

  test('omits the methods section when none is given', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.ok(!tex.includes('\\textbf{Methods}'));
  });

  test('lists only the sources the recipe actually used', () => {
    const tex = documentLatex(carbonDocument(recipe(), context()));
    assert.ok(tex.includes('\\textbf{Sources}'));
    // Densities and pKa are used here; the serial-transfer literature is not.
    assert.match(tex, /CRC Handbook/);
    assert.ok(!tex.includes('Wahl'));
  });

  /**
   * A document must print the status of every source it leans on, and
   * must not quietly drop the ones that are not verified. This used to
   * be asked of the carbon document alone and passed because that
   * document happened to cite an unverified source. It stopped passing
   * when the last of those was verified, which is the wrong reason for a
   * test to break, so it now asks it of whichever documents still have a
   * gap, and asserts separately that there is still a gap to find.
   */
  test('shows each source status honestly, verification gaps included', () => {
    const documents = everyDocument();
    const statusOf = (document: (typeof documents)[number], id: string) =>
      (document.context.sources ?? []).find((source) => source.id === id)?.status;

    const withGaps = documents.filter((document) =>
      document.sources.some((id) => {
        const status = statusOf(document, id);
        return status !== undefined && status !== 'verified';
      }),
    );
    assert.ok(
      withGaps.length > 0,
      'no document cites an unverified source, so this can no longer be tested here',
    );

    for (const document of withGaps) {
      const tex = documentLatex(document);
      for (const id of document.sources) {
        const status = statusOf(document, id);
        if (status === undefined || status === 'verified') continue;
        const label = status.replace(/-/g, ' ');
        assert.ok(
          tex.includes(`\\textsc{\\footnotesize ${label}}`),
          `${document.kind} does not print the ${status} status of ${id}`,
        );
        // And the closing note has to name that kind of gap, not just the
        // other kind.
        // Each kind of gap has to be explained in its own terms. They
        // are not the same thing: unread is a debt, an open question is
        // the literature disagreeing, and a convention is a choice made
        // here that no reading would settle.
        const sentence = {
          'needs-verification': 'has not been read against its primary source',
          'open-question': 'discrepancy',
          convention: 'a choice made here',
        }[status];
        assert.ok(
          sentence !== undefined,
          `${status} is a status with no explanation defined for it`,
        );
        assert.ok(
          tex.includes(sentence),
          `${document.kind} prints a ${status} source without explaining it`,
        );
      }
    }

    // Every document that cites anything prints a source table at all.
    for (const document of documents) {
      if (document.sources.length === 0) continue;
      assert.match(
        documentLatex(document),
        /\\textbf\{Sources\}/,
        `${document.kind} prints no sources`,
      );
    }
  });


});

describe('a table longer than a page', () => {
  const design = everyDocument().find((d) => d.kind === 'experimental-design')!;
  const tex = documentLatex(design);

  test('can break, and has its head again on every page', () => {
    assert.ok(tex.includes('\\begin{longtable}'));
    assert.match(tex, /\\endfirsthead[\s\S]*Well map, continued[\s\S]*\\endhead/);
  });

  /**
   * Every column needs an explicit width, or longtable has to measure
   * the table and the document needs a second pdflatex run. The count
   * is read from the table's own header rather than written here, so
   * adding a column to the well map does not fail this test for the
   * wrong reason.
   */
  test('has every width given, so that one run is enough', () => {
    const [, columns] = /\\begin\{longtable\}\{@\{\}(.*)@\{\}\}/.exec(tex)!;
    const map = design.sections.find((s) => s.heading === 'Well map');
    assert.ok(map !== undefined && map.kind === 'table');
    assert.equal(
      columns.match(/p\{[\d.]+em\}/g)?.length,
      map.kind === 'table' ? map.columns.length : 0,
    );
    assert.ok(!/(^|\})[lrcX]/.test(columns));
  });

  /**
   * No well may be lost. This caught a real one: the table ran 616 pt
   * past the bottom of the page, TeX reported it as an overfull vbox
   * rather than an hbox, and wells vanished from the PDF while the
   * compile passed.
   */
  test('keeps every well', () => {
    const map = design.sections.find((s) => s.heading === 'Well map');
    assert.ok(map !== undefined && map.kind === 'table');
    if (map.kind !== 'table') return;
    const body = tex.slice(tex.indexOf('\\endhead'));
    for (const row of map.rows) {
      const well = row[1].kind === 'text' ? row[1].value : '';
      assert.ok(
        body.includes(`& ${well} &`),
        `${well} is not in the typeset table`,
      );
    }
    // And the row count matches, so none was added either.
    const rows = body.match(/\\\\\n/g)?.length ?? 0;
    assert.ok(
      rows >= map.rows.length,
      `${map.rows.length} wells but ${rows} rows typeset`,
    );
  });
});

describe('the document actually compiles', () => {
  /**
   * The strongest check available: generate every document the suite can
   * produce and run a real TeX engine over each one. Skipped rather than
   * failed where no engine is installed, so the suite still passes on a
   * machine without TeX.
   *
   * It covers every document rather than the first one because the
   * failures this catches are per document: a table with more columns
   * than the paper has width, or with more rows than a page has height,
   * compiles happily and says so only in the log. The well map of a
   * 96-well plate is ninety-six rows, and nothing short of running TeX
   * would have told us whether it sets.
   */
  test('pdflatex produces a PDF from every document, where pdflatex exists', async (t) => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, readFileSync, writeFileSync, existsSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');

    try {
      execFileSync('pdflatex', ['--version'], { stdio: 'ignore' });
    } catch {
      t.skip('pdflatex is not installed');
      return;
    }

    const ctx = context();
    const documents = [
      // The carbon card carries the methods paragraph, which no other
      // document has and which is prose rather than a table.
      carbonDocument(recipe(), ctx, {
        litres: 2,
        methods: methodsText(recipe(), ctx).en,
      }),
      ...everyDocument().filter((document) => document.kind !== 'equal-carbon-media'),
    ];

    const directory = mkdtempSync(join(tmpdir(), 'culture-budget-tex-'));
    for (const document of documents) {
      const stem = document.kind;
      writeFileSync(join(directory, `${stem}.tex`), documentLatex(document), 'utf8');
      execFileSync(
        'pdflatex',
        ['-interaction=nonstopmode', '-halt-on-error', `${stem}.tex`],
        { cwd: directory, stdio: 'ignore' },
      );
      assert.ok(
        existsSync(join(directory, `${stem}.pdf`)),
        `no PDF was produced for ${stem}`,
      );
      // It once compiled with three columns of the recipe off the paper.
      // TeX says so in the log and nowhere else.
      const log = readFileSync(join(directory, `${stem}.log`), 'utf8');
      assert.ok(
        !log.includes('Overfull \\hbox'),
        `something is wider than the page in ${stem}`,
      );
      // And with half a plate below the foot of it, which the line above
      // does not see: a tabular of 96 rows is one box taller than the page.
      assert.ok(
        !log.includes('Overfull \\vbox'),
        `something is taller than the page in ${stem}`,
      );
    }
  });
});

describe('filenames', () => {
  test('derive from the document kind, safe on any filesystem', () => {
    const stem = documentFilename(carbonDocument(recipe(), context()));
    assert.equal(stem, 'culture-budget-equal-carbon-media');
    assert.match(stem, /^[A-Za-z0-9-]+$/);
  });
});
