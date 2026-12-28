<!-- The images are drawn by the scripts in figures/. Regenerate them with `npm run figures`.
     The one exception is docs/images/equal-carbon.png, which is a screenshot of the running page
     and so cannot be regenerated. It goes stale silently: the first one still showed eight
     calculators after the site had ten. Retake it whenever the page or the topbar changes. -->

<p align="center">
  <br>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.svg"><img src="docs/images/banner-light.svg" alt="culture-budget" width="560"></picture>
</p>

<p align="center">
  Calculators for designing microbial growth experiments.<br>
  Every number shows its equation and its source.
</p>

<p align="center">
  <a href="#the-problem">The problem</a>&emsp;
  <a href="#the-calculators">The calculators</a>&emsp;
  <a href="#quick-start">Quick start</a>&emsp;
  <a href="#how-the-numbers-are-checked">Checks</a>&emsp;
  <a href="#citing">Citing</a>
</p>

<br>

> [!WARNING]
> **In development, and not released.** It can be wrong. Treat every figure as
> a draft, and check anything you are about to weigh out or publish against a
> second calculation. The arithmetic is tested, and as of 25 December 2026
> every source behind a stored constant has been read against the primary
> literature. Two records are still not plain facts, and both say so in
> [`data/sources.json`](data/sources.json) and on the page of the calculator
> that leans on them: one `open-question`, where the published papers
> disagree and reading more of them will not settle it, and one `convention`,
> a figure this project chose rather than took from anywhere. Being read is
> not the same as being right: a reading can be mistaken, and several of
> these corrected an error that had been sitting in the code.

<br>

## The problem

Comparing growth on glucose, glycerol and ethanol "at 10 g/L each" varies three things at once:
which carbon source, how much carbon, and how many electrons come with it.

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/same-mass-dark.svg"><img src="docs/images/same-mass-light.svg" alt="Three panels for glucose, glycerol, ethanol, acetic acid, sodium acetate and sodium acetate trihydrate. At 10 g/L of each, carbon runs from 44% to 130% of glucose. Matched on carbon, the mass to weigh runs from 7.67 to 22.66 g/L. Electrons still run from 100% to 150%." width="840"></picture>
</p>

<sub><b>The same mass is not the same carbon.</b> <b>a</b>, carbon delivered by 10 g/L of each source,
relative to glucose. <b>b</b>, mass that matches the carbon in 10 g/L of glucose. <b>c</b>, electrons
delivered once carbon is matched. The reference is in blue. All values are computed by the engine in
this repository.</sub>

Matching carbon is easy arithmetic. What is not easy, at 7 p.m. with 48 flasks to label, is
remembering that the jar says *trihydrate*. Ten grams per liter of sodium acetate trihydrate carry
44% of the carbon in ten of glucose. Weighing the right amount, 22.66 g/L, brings 166 mmol/L of
sodium and six times the osmolality of the glucose treatment, and neither appears in the recipe.

culture-budget computes those consequences before the medium is made.

## Where to start

**[Before you make the medium](https://correa-gallego.github.io/culture-budget/guide.html)** is an
introduction to the whole of this, for a reader who does not yet know which page they need. It
walks through the nine decisions you make before you inoculate, in the order you make them,
introducing each quantity and then showing what it moves while you are not looking: that equal mass
is not equal carbon, that the nutrient meant to limit growth may not be the one that runs out, that
the pKa in the table is not the pKa in your medium, that triplicate detects a 31% difference and
nothing smaller, that a chemostat's residual substrate ignores the feed entirely.

Seven figures, every one drawn from the same engine the calculators run on. Each step ends with a
link that opens the calculator with that example already loaded, and a link to the derivation. Every
number in its text is read back out of the page by the test suite and checked against the engine.

## The calculators

<table>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/design-dark.svg"><img src="docs/images/glyphs/design-light.svg" alt="" width="56"></picture></td>
    <td><b>Experimental design</b><br>Concentration series and the pipetting that builds them, randomized plate layouts whose seed is kept so that they can be reproduced, and how many replicates a comparison needs, from the exact non-central t and not from a rule of thumb. The well map exports one row per well, the shape a growth-curve package merges against a plate reader file.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/carbon-dark.svg"><img src="docs/images/glyphs/carbon-light.svg" alt="" width="56"></picture></td>
    <td><b>Equal-carbon media</b><br>How much of each carbon source to weigh so that treatments match on carbon, on electrons or on mass, with hydration state, purity, counterions, solubility and osmolality taken into account. Reports what the chosen basis leaves unmatched.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/buffers-dark.svg"><img src="docs/images/glyphs/buffers-light.svg" alt="" width="56"></picture></td>
    <td><b>Buffers</b><br>Buffer capacity across the pH range, and what to weigh of the acid and of its salt by a proton balance that holds for a polyprotic buffer as well as a monoprotic one. The pKa is corrected to the apparent value at your medium's ionic strength, because the tabulated constant is defined at zero ionic strength and the third dissociation of citrate moves by more than half a pH unit. Neither that correction nor the polyprotic treatment is new. <a href="https://phbuffers.org">phbuffers.org</a>, free and dated <i>est. 1996</i>, makes the Debye-H&uuml;ckel correction and a temperature correction this project does not attempt, and is the better tool for a buffer on its own; <a href="https://www.iq.usp.br/gutz/Curtipot_.html">CurTiPot</a>, a free workbook, solves the full polyprotic equilibrium by the same Davies equation used here and reports buffer capacity with it. What is different here is only that the buffer is costed as a medium component: the carbon, the ionic strength and the osmolality it adds to the culture. See <a href="docs/landscape.md">docs/landscape.md</a>, where that claim was narrowed twice on 28 December 2026.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/stocks-dark.svg"><img src="docs/images/glyphs/stocks-light.svg" alt="" width="56"></picture></td>
    <td><b>Stock solutions and dilutions</b><br>What to weigh for a stock, what to pipette for a batch and what to filter rather than autoclave. When an aliquot is too small to pipette it computes the intermediate dilution that fixes it.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/limiting-dark.svg"><img src="docs/images/glyphs/limiting-light.svg" alt="" width="56"></picture></td>
    <td><b>Limiting nutrient</b><br>Which element runs out first and how much biomass it allows. The verdict is run again at both ends of the published range of biomass composition and is reported as not robust when it changes.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/counting-dark.svg"><img src="docs/images/glyphs/counting-light.svg" alt="" width="56"></picture></td>
    <td><b>Counting and calibration</b><br>Plate counts with exact Poisson intervals, most probable numbers by maximum likelihood, and optical density read against a calibration you supply.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/transfer-dark.svg"><img src="docs/images/glyphs/transfer-light.svg" alt="" width="56"></picture></td>
    <td><b>Serial transfer</b><br>Generations per cycle, what a bottleneck costs in rate of adaptation, and effective population size by three estimators that disagree more than twofold, each with its assumption.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/chemostat-dark.svg"><img src="docs/images/glyphs/chemostat-light.svg" alt="" width="56"></picture></td>
    <td><b>Chemostat</b><br>Monod steady states, washout, the most productive dilution rate, and the rate equivalent to a batch protocol.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/lookup-dark.svg"><img src="docs/images/glyphs/lookup-light.svg" alt="" width="56"></picture></td>
    <td><b>Lookup</b><br>Any compound, not only the 124 in the library. What follows from its formula is computed and checked against PubChem, and what does not follow from a formula is reported as missing. It is the one page that talks to the internet.</td>
  </tr>
  <tr>
    <td width="88" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/glyphs/record-dark.svg"><img src="docs/images/glyphs/record-light.svg" alt="" width="56"></picture></td>
    <td><b>Experiment record</b><br>Results from several calculators gathered into one experiment, checked against the nine categories a growth experiment is expected to report, with a warning where two of them disagree.</td>
  </tr>
</table>

Each page prints, and exports its result as CSV, as a JSON record with the hash of the data behind
it, and as LaTeX. The equal-carbon page also writes the methods paragraph, in English and Spanish,
and a preparation card to take to the balance.

<p align="center">
  <img src="docs/images/equal-carbon.png" alt="The equal-carbon calculator. On the left the settings, in blue: glucose at 10 g/L, matched on carbon, against ethanol, glycerol and sodium acetate trihydrate. On the right the recipe table, in black." width="840">
</p>

One rule of color holds on every page and in every drawing here. **What you set is blue, and what
follows from it is black.**

The engine also covers ionic strength and activity coefficients, and the import of
[MediaDive](https://mediadive.dsmz.de) media. These have no page yet and are used from code.

## Quick start

Requires [Node](https://nodejs.org) 24 or later, which runs TypeScript directly.

```bash
npm install
npm run dev
```

The site opens at `localhost:8713`, recompiles on every save and reloads any open tab.

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Builds, watches, serves and reloads |
| `npm run build` | Compiles the site into `dist/` |
| `npm test` | Runs the test suite |
| `npm run typecheck` | Checks the types |
| `npm run audit-data` | Reports where every stored number comes from, and fails on a gap |
| `npm run figures` | Redraws the logo, the mark, the glyphs and the figure above |

There are no runtime dependencies, no framework and no bundler. The TypeScript compiler is the only
build tool. `dist/` is plain static files with relative addresses, so it can be served from any
static host and under any path.

### From code

The pages are thin views over a calculation core that knows nothing about the browser.

```ts
import { compound, equalise } from './src/index.ts';

const recipe = equalise(
  compound('glucose'),
  { gPerL: 10 },
  [compound('glycerol'), compound('ethanol')],
  'carbon',
);

// glycerol  10.224 g/L   8.11 mL/L   117% of the electrons of glucose
// ethanol    7.672 g/L   9.72 mL/L   150% of the electrons of glucose
```

`node scripts/demo.ts` designs a full experiment with four carbon sources, from the recipe to the
plate layout.

## More on three of them

**[Lookup](web/lookup.html)** lifts the ceiling of 124 compounds.
Molar mass, anhydrous molar mass, carbon content, degree of reduction and
osmotic particles are computed for any compound at all, because they follow
from the formula by arithmetic; the result is cross-checked against PubChem,
and everything a formula does not determine is reported as missing rather
than guessed. It is the only page that talks to the internet, and it says so
where you can see it. PubChem writes a hydrate with its water condensed, so
its formula is never adopted: the hydrated mass is the same either way and
the anhydrous one is 66% out, which is the error that reaches the balance.

**The loop closes on the design page.** Paste the plate reader file back
into it and the file is joined to the map that made the plate. Nothing
fits a curve: what the join gives you is the three things that need the
map and that no analysis package can therefore do. Whether the plate
read is the plate designed, which is otherwise unknowable. The
coefficient of variation between your replicates, **measured**, which is
the one number the replicate planner has to ask for and cannot know.
And whether the wells with nothing in them held still, which is the only
direct evidence of the edge effect the design had to reason about in the
abstract. It then emits the merged long table, one row per well per
reading with the treatment attached, which is what gcplyr wants and what
a reader never produces.

**Media from MediaDive**, on the command line:

```
npm run import-medium 382
```

reads a medium from the DSMZ database, resolves every ingredient it can
(by name against this library, and otherwise by reading the ingredient's
own name as a chemical formula, which is how MediaDive writes most of
them), and builds the elemental budget of what it recognized, naming
what it did not. It is a command rather than a page because MediaDive
sends no `access-control-allow-origin` header, so a browser refuses to
hand its answer to a page: measured in a real browser, not assumed.
Node applies no such rule. The Lookup page keeps a paste box for the
same reason and says so.

**[Record](web/record.html)** gathers results from several calculators into
one experiment. No single calculator fills more than two of the nine
categories MIEO asks a growth experiment to report, which the checklist on
each page says plainly; together they fill more, and the record is where that
addition happens. It also does the one thing no single result can: it says
where two of your results give different values for the same quantity.

## How the numbers are checked

Everything that follows from a chemical formula is derived and never stored, so a typo surfaces as
an implausible molar mass and not as a silent error. Everything else has a record in
[`data/sources.json`](data/sources.json) with its status. At present 31 of 32 checkable sources are
verified, 1 is an open question that the literature itself does not settle, and none of the 124
compounds carries a claim without a source. One further entry is this project's own convention
rather than a figure taken from anywhere, and the audit counts it apart from the gaps instead of
among them, because calling a choice a choice is a truer claim than calling it unverified. The pages
show the status beside the number, and a convention reads **Chosen here**.
[`docs/reading-list.md`](docs/reading-list.md) is what was left to read. It ended empty on
25 December 2026 and is kept because a reading list that ends empty is the only evidence it was
worked through. It has one item again: an audit on 28 December found that this project had claimed a
gap in the buffer landscape twice over that was not there, and a published survey of twenty-one free
buffer calculators is the right way to settle what they do.

A source counts as verified by one of three routes, and its record says which.

| Route | Sources | What it means |
| :--- | :---: | :--- |
| Reading | 24 | Someone opened the cited document and checked the figure against it |
| Rederivation | 3 | A test reproduces the result from first principles, from a stated convention or by an independent route |
| External example | 4 | The code reproduces figures computed elsewhere, such as the standard three-tube MPN table |

`npm run audit-data` fails if the compiled data differ from the JSON, if a verified claim does not
say how it was verified, if a calculation module does not declare in
[`data/theory.json`](data/theory.json) what it rests on, if a unit is spelled two ways, or if
anything under `src/` imports a Node module, which would break it in a browser.

### What it refuses to compute

- **The final pH** of a medium. It depends on the buffer, the organism and the extent of growth.
- **Cells from optical density** without your calibration. A built-in factor would describe somebody
  else's spectrophotometer.
- **Energy per carbon.** The coefficients could not be confirmed against a primary source, so
  treatments are matched on electrons, which is exact stoichiometry.
- **The oxidation state of iron and copper.** Their degree of reduction is left blank and not guessed.

The reasons are in [docs/theory](docs/theory/00-overview.md).

## Repository

```
culture-budget/
├── src/
│   ├── core/          calculations, with no DOM and no Node imports
│   ├── web/           the pages, thin views over the core
│   └── generated/     data compiled from data/*.json, not edited by hand
├── web/               markup, one stylesheet, fonts, glyphs and icons
├── data/              compounds, biomass compositions and the source of each number
├── docs/
│   ├── theory/        derivations, and what is not computed
│   ├── decisions/     why it is built this way
│   ├── landscape.md   what else exists publicly
│   └── roadmap.md     what is done and what is open
├── figures/           Python scripts that draw the logo, the mark, the glyphs and the README figure
├── scripts/           data compilation, site build, development server, audit
└── test/              the test suite
```

| To read about | Go to |
| :--- | :--- |
| Matching on carbon and on electrons | [01 Carbon equivalence](docs/theory/01-carbon-equivalence.md) |
| The Sprengel&ndash;Liebig law on an elemental budget | [02 Limiting nutrients](docs/theory/02-limiting-nutrient.md) |
| Bottlenecks and effective population size | [03 Serial transfer](docs/theory/03-serial-transfer.md) |
| Steady states and washout | [04 Chemostats](docs/theory/04-chemostat.md) |
| Why osmolality is an upper bound | [05 Osmolality](docs/theory/05-osmolality.md) |
| What triplicate can and cannot detect | [06 Replicates](docs/theory/06-replicates.md) |
| Why the tabulated pKa is the wrong one | [07 Buffers](docs/theory/07-buffers.md) |
| Where this project stops and gcplyr starts | [08 Reading the plate back](docs/theory/08-reading-the-plate.md) |

### The drawings

The logo is a culture seen from above with its budget divided. The disk is cut into three bands of
equal area, the first whole, the second in halves and the third in thirds, so the same amount is spent
three ways. Every calculator asks some form of that question, whether the amount is carbon, nitrogen,
wells of a plate or generations. In a browser tab, where the gaps would close, it keeps two bands.

The glyph of each calculator is the result it exists to show. The curves are computed by the engine,
exported to [`figures/engine.json`](figures/engine.json) and drawn from there. The colonies on the
plate are the exception, placed at random. Two glyphs are not curves. Lookup shows the four properties
a formula reaches and the four it does not, and the record shows the nine categories to report, of
which three results fill five. The scripts need Python with the three packages in
[`figures/requirements.txt`](figures/requirements.txt).

## Citing

Use the metadata in [CITATION.cff](CITATION.cff), which GitHub also offers under *Cite this
repository*. A result should be cited with the data hash printed in its record.

## License

The code is under the [MIT license](LICENSE), copyright 2026
[Sebastian Correa-Gallego](https://correagallego.com).

Inter and Roboto Serif are under the SIL Open Font License and TeX Gyre Pagella under the GUST Font
License, with their texts beside the fonts.
Media imported from MediaDive are CC BY 4.0 by DSMZ, and the importer keeps the attribution with each.

## A note on tooling

Parts of this code and its documentation were written with the help of a large language model. What
should decide whether you trust a result is not who typed it: it is that every stored constant
carries a source you can read, that the derivations are written out in [docs/theory/](docs/theory/)
including the ones that refuse to answer, and that the arithmetic is checked by a test suite you can
run yourself.
