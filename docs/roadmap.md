# Roadmap

## Where this stands

Ten calculators and a contents page, built on a calculation core of
twenty-one modules with no framework, no bundler and no runtime
dependencies.

```
src/core/     pure functions, no DOM, no node: imports
src/web/      thin views; the core never knows a browser exists
data/         compounds, biomass compositions, provenance
docs/theory/  the derivations and the refusals
scripts/      data compilation, site build, provenance audit
figures/      the drawings, computed from the engine rather than drawn
```

The pages: experimental design, equal-carbon media, buffers, stocks and
dilutions, limiting nutrient, counting and calibration, serial transfer,
chemostat, compound lookup, and the experiment record.

423 tests across 91 suites, including a real `pdflatex` compile of every
exported document. 30 of 31 checkable sources verified, with the two that
are not plain facts marked as what they are.

## Done

- **The data layer is environment-neutral.** `data/*.json` compiles to a
  typed TypeScript module, so the engine loads synchronously in Node and in
  a browser with no `fetch`, no `node:fs` and no bundler. Two audit guards
  keep it honest. See [decisions/0003](decisions/0003-generated-data.md).
- **The atomic mass table is verified.** All 23 entries checked cell by cell
  against the CIAAW abridged table; 22 match exactly and the one deviation
  (iodine, which no compound uses) is recorded.
- **Every compound claim has a source.** Was 11 unsourced, now zero. pKa
  values were cross-checked and four were corrected; the citric acid pKa₁
  discrepancy is recorded as open rather than resolved by preference.
- **Phosphorus and sulfur are in**, and the unit error in them is out. The
  published ratios are by *weight* and had been stored as molar, overstating
  phosphorus by 2.6 times. Found by checking the paper's own molar C:N:P
  against the stored values, confirmed three ways, and now guarded by an
  audit rule that a range must bracket its own point estimate.
- **Yeast is no longer un-analysable.** Battley's 1998 calorimetric
  composition closed the gap, with potassium and magnesium, so a standard
  yeast minimal medium can be budgeted. It sits 0.3% from potassium
  limitation, which is the kind of thing nobody notices by eye.
- **The compound library covers a bench.** 38 compounds became 124 on
  28 December 2026: carbon sources beyond the sugars, the nitrogen
  sources, the phosphate and sulfate salts, the calcium and magnesium
  chlorides, the trace metals, chelators, the twenty amino acids, and six
  antibiotics whose formula can be given honestly. Every formula was
  checked twice, once against an independent arithmetic of the molar mass
  and once against PubChem, and every entry carries its Spanish name.
  Almost all of them store nothing but a formula, so they cost no
  provenance and work in every calculator immediately; two stored pKa
  values were added and both earned a source record.
- **Energy normalization is implemented.** Heijnen and van Dijken 1992 was
  obtained and read; equation (1) reproduces their Table VE with a mean
  absolute log error of 0.25 against a paper that states 30% error. The
  older note that this was blocked by paywalls is retired.
- **The buffer pKa is the apparent one.** The tabulated value is
  thermodynamic, and using it directly in Henderson--Hasselbalch is wrong at
  any ionic strength a medium reaches: acetate is 28% off at I = 0.1 and
  citrate's third dissociation moves more than half a pH unit. The Davies
  machinery that fixes it was already in the module, unused.
- **MediaDive import works**, by the route the constraint allows. The API
  sends no CORS header, measured rather than assumed, so a static page
  cannot call it. `scripts/import-medium.ts` does it in Node, where no CORS
  applies, and resolves ingredients by formula: M9 went from 1 recognized
  ingredient to 7 and a real elemental budget.
- **The experimental loop closes.** The design page takes the plate reader
  file back and joins it to the map that made the plate. Nothing is fitted;
  what the join gives is the three things that need the map and that no
  analysis package can therefore do. See
  [theory/08](theory/08-reading-the-plate.md).
- **Units.** Reviewed and deliberately *not* replaced with a dimension type;
  the reasoning, including the reversal of an earlier recommendation, is in
  [decisions/0004](decisions/0004-units-in-names.md).
- **The name is settled: `culture-budget`.** The folder was `equal-carbon`,
  which named the first calculator rather than the project. Every calculator
  budgets something: carbon, electrons, the elemental supply, osmolality,
  pipetting volume, generations, buffer capacity, degrees of freedom.
  Settled before `git init`, which is the only cheap moment: renaming a
  published repository breaks the Zenodo DOI and every link already
  circulated. *Equal-carbon* survives as the name of the first calculator.

## Resolved refusals

**The Delaney factor of two** stays open, and that is the resolution. Read
from the publisher's full text. The factor of two is what the paper's own
derivation produces, and equation 7 additionally drops a (1+ω) term that
equation 6 carries. The printed equation tends to N·r/2 as D → 1 while the
prose says N. The inconsistency is in the paper, not here; `transfer.ts`
implements what is printed with the caveat attached. Reading more of it will
not settle it. It needs the authors.

**The pipetting floor is a choice, not a debt.** It spent months marked as
awaiting ISO 8655. Working through it showed the entry had the problem
backwards: the standard supplies maximum permissible errors per instrument
class, which would let the project say how accurate a given transfer is on
the pipette you own. That is a better thing than a floor and a different
one. The number was never awaiting a document, so it is now recorded as a
`convention`, with its reasoning and what would displace it.

## Still open

**Temperature.** Every activity coefficient this project computes is a 25 °C
figure, used at whatever temperature you grow at. Skoog says plainly that
other values must be used at other temperatures. The project now declares
this rather than leaving it implied, which is not the same as fixing it.

**Full bilingual interface.** The data layer is bilingual: every warning and
the whole methods paragraph exist in both languages, and the carbon page has
a working toggle. The page chrome, headings and provenance text are English
only. Finishing it is mechanical but doubles the editing cost of every
future wording change, so it waits until the wording settles.

**No DOI.** The repository is at `correa-gallego/culture-budget` and the
site is live at `correa-gallego.github.io/culture-budget`, built and
published by [`.github/workflows/pages.yml`](../.github/workflows/pages.yml)
on every push to `main`, with the checks ahead of the build so a change
that breaks a number cannot reach the site. What is left of this item is
the DOI.

This entry read **“Nothing is published. No repository, no DOI, no
hosting”** until 28 December 2026, by which time all three but the DOI
had been done. A roadmap that describes the project as unpublished while
the project is published is the same failure as a stale figure in prose,
and the audit that found it was looking for exactly that.

## Next

1. **A Zenodo DOI**, so it can be cited. This is why the name had to be
   settled first, and it is now the only thing between this and being
   citable: the hosting question that stood here is answered, under the
   GitHub profile rather than a subdomain of correagallego.com.
2. **Per-pipette accuracy** rather than a single floor, if ISO 8655 can be
   obtained. The question becomes how accurate this transfer is on the
   pipette you own, which is the question people actually have.

## Deliberately out of scope

- Predicting final pH.
- Growth-curve fitting. `gcplyr`, `QurvE` and `AMiGA` cover it and are
  published. This project hands over the merged data and stops. That
  boundary is now load-bearing rather than aspirational: the merge was the
  missing piece, not the fit.
- A medium recipe database. MediaDive has over 3000 recipes under CC BY 4.0
  and does not compute carbon totals, C:N or carbon equalization. It is an
  import source, not a competitor; adding the stoichiometric layer on top of
  it is a defensible position, re-entering its data is not.
- Thermodynamics of reactions. eQuilibrator does it properly.
- A built-in OD-to-cells conversion factor. It would be a statement about
  somebody else's spectrophotometer.

## Dissemination, realistically

Small research tools attract between zero and three stars; `gcplyr`, which
is published, has around forty. A repository does not spread on its own. The
levers that are actually available: one page per calculator titled as people
search, a README with a solved example and the formulas, a Zenodo DOI so it
can be cited, and telling the handful of people who would use it.
