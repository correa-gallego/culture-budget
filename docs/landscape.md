# What else exists

A map of the public tools a microbiologist could already use, and where
this project sits among them. Written so that no calculator gets built here
that someone has already built better, and so the claim that a gap exists
can be checked rather than asserted.

Searched December 2026. Every entry below was found in a search; entries
marked *not examined* were identified but not read, and should be before
anything is built against them.

## The shape of the landscape

The striking finding is not which tools exist but **when** they act.

Almost everything public operates *after* the experiment: plate-reader
output goes in, growth parameters come out. The tools are good, actively
maintained and properly published. What is nearly absent is anything that
acts *before* the medium is made — the arithmetic that decides whether the
treatments were comparable in the first place.

That asymmetry is the opportunity. A growth curve analyzed to three decimal
places is still a comparison between two media that differed in four ways
at once, and no amount of downstream fitting recovers that.

## Growth-curve analysis: well served, leave alone

**gcplyr** — R package, [mikeblazanin/gcplyr](https://github.com/mikeblazanin/gcplyr),
on CRAN, published in *BMC Bioinformatics* 2024
([doi:10.1186/s12859-024-05817-3](https://doi.org/10.1186/s12859-024-05817-3)).
Imports and reshapes plate-reader data, merges it with a design table, and
extracts growth rate, carrying capacity, lag time and area under the curve
without assuming a growth model. The most complete tool in this space.

**AMiGA** — Python, command-line. Growth-curve fitting and analysis.
*Not examined.*

**Position:** this project should not fit growth curves, and the roadmap
already says so. gcplyr covers it, is published, and is better at it than a
browser page could be. The natural relationship is the other direction: the
design table gcplyr wants as input is a thing this project could emit.

## Media and solution chemistry: partial, scattered

**KopfLab/mediatools** — R package. Culture-media toolkit with open-system
carbonate chemistry: pH, alkalinity and dissolved inorganic carbon for the
aqueous systems culturing runs into. The nearest neighbour to this
project's `solution.ts`, and stronger than it on carbonate equilibria,
which this project does not attempt at all. *Not examined in depth.*

**Cell culture media preparation calculator** (BioExplorer) — powder mass,
dissolution volume and predicted pH across 29 commercial media catalogues.
Oriented to buying a named medium rather than designing one.

**MediaDive** (DSMZ) — over 3000 published media under CC BY 4.0, with an
API. Already an import source here. Holds recipes; computes no
stoichiometry.

**CultureMech** / CultureBotAI — a knowledge graph of culture media
recipes, over 10 000 of them. Another potential import source. *Not
examined.*

**Position:** nothing found computes carbon equivalence across sources,
elemental budgets with a limiting-nutrient verdict, or what a basis leaves
unmatched. That is this project's centre and it appears to be unoccupied.
Carbonate chemistry, by contrast, is occupied and done well; if this
project ever needs it, mediatools is the thing to read rather than
reimplement.

## Experimental design: the gap

Searches for plate-layout randomization, replicate planning and
design-of-experiments tooling aimed at microbiology returned **nothing**.
The closest hit was gcplyr's ability to *merge* a design table that the
user has already made by hand.

This is the clearest finding of the map, and it is worth stating carefully:
absence of search results is weak evidence. Generic DOE packages exist in
abundance for R and Python, and a microbiologist can certainly use them.
What appears to be missing is anything that connects a design to the
*chemistry* of the treatments — that knows a 1:100 transfer is 6.64
generations, that the outer ring of a plate evaporates, and that two
treatments at 10 g/L are not the same dose.

This project already has `design.ts`: seeded, reproducible plate layouts
with an explicit policy for the edge wells. Nothing found does that.

## Thermodynamics and flux: adjacent, not overlapping

**OpenMebius** — open-source INST-¹³C metabolic flux analysis
([PMC4071984](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4071984/)).
Isotope-tracer flux work, a different question entirely.

**COBRA / cobrapy** — constraint-based genome-scale modelling. *Not
examined.* Adjacent in that both reason about elemental and energetic
balance, distant in that COBRA models a network and this models a flask.

## What this means for what gets built next

1. **Do not build growth-curve fitting.** Covered, published, better.
2. **Do not build carbonate equilibria.** mediatools has it; read it first
   if the need arises.
3. **The design-side gap is real and is where the remaining effort should
   go.** Replicate planning, randomization, and the arithmetic connecting a
   design to the chemistry of its treatments.
4. **Interoperability is worth more than another calculator.** A design
   table this project emits, in the shape gcplyr expects as input, would
   join the two halves of the workflow that nothing currently joins.

## What was done about it, 24 December 2026

Points 3 and 4 are now partly answered, and the answer is a seventh
calculator rather than a library function, because the gap was never that
the arithmetic was hard: it was that nobody runs it.

- **Replicate planning.** Exact power for a two-sample comparison from the
  non-central t (Lenth's AS 243), both directions: the replicates a
  difference needs, and the difference a given number of replicates can
  see. The second is the one that matters, because almost nobody is
  choosing n. Triplicate against a 10% coefficient of variation detects a
  31% difference and nothing smaller, and that sentence is on the page.
- **Randomization**, which `design.ts` already had, is now reachable: a
  plate map, drawn, with its seed recorded in every export.
- **The design table.** The well map exports one row per well with a
  column per design variable, which is the shape a growth-curve package
  merges against a plate reader file. This is the only output in the
  project shaped for another program rather than for a person.

What remains unjoined is the other direction: nothing here reads a plate
reader file back, and it should not. That is gcplyr's job and gcplyr does
it well.

Still missing from the public landscape, and still worth considering: a
design that crosses more than one factor, and blocking across plates when
an experiment does not fit on one. `factorialSize` counts the wells such a
design would need and stops there.

## Second pass, 24 December 2026

Run again after the design calculator was built, because the first pass
had claimed more emptiness than it had earned.

### A correction to the first pass

The first pass said of seeded, reproducible plate layouts that **nothing
found does that**. That was wrong, and the error was in the searching
rather than in the reasoning. Three R packages do plate randomization:

- **PlateLayout** (CRUK bioinformatics) takes a design table and produces
  a pseudo-block-randomized layout, choosing among many randomizations the
  one where replicates clump least.
- **platerandomizer** allocates samples across 24- and 96-well plates with
  explicit attention to which variable would otherwise be confounded, and
  draws the result.
- **easyplater** (arXiv 2512.17988) weights clinical variables across
  96-well designs.

What none of them does is connect the layout to the chemistry of the
treatments, or tell the planner what difference the design can detect.
That is still the gap, but it is a narrower gap than was claimed, and the
claim has been narrowed.

### Power and design, which also exist

**pwr4exp** (CRAN) does power for linear mixed models, F-tests and
contrasts, with Satterthwaite degrees of freedom, and includes layout
generators. **dae** does randomized layouts for many classical designs
and carries a power function; its `detect.diff` answers the same question
as this project's `detectableEffect`, but asks for sigma in absolute units
and for the degrees of freedom of the F test. **RMeDPower2** does
simulation-based power, via `simr`, for repeated-measures experiments
with hierarchical or crossed designs; its own description does not
mention plate assays, and an earlier version of this line said it did.

These are more capable than what is here, and anyone running a mixed
model should use them. What they ask of the user is a model. What this
project asks is a percentage and a coefficient of variation, and what it
answers is the question a bench scientist actually has before there is any
data to model. Both are worth having; they are not the same tool.

### Buffers: a narrower gap than was claimed

Re-read on 28 December 2026, and the claim narrowed twice. What was
written here was that a search for an open-source buffer calculator
correcting the pKa for ionic strength and meant for culture media found
none. The second half of that sentence was carrying all the weight, and
the first half was reading as though the correction itself were unserved.
It is not. **The correction is well served, and the polyprotic treatment
is served too.** What is left is narrower and is stated at the end.

- **phbuffers.org**, by Professor Robert J Beynon, free and ad-free and
  dated *est. 1996* on its own masthead, states that it “Makes
  Debye-Hückel corrections for the effect of ionic strength on pKa” and
  that it “Makes corrections for the temperature at which the buffer will
  be used”, which this project does not do at all. Its donation note
  says “At well over 1.3 million visits”. It is a hosted web tool with no
  license or source stated anywhere on it, so it is not open source as
  far as can be told. For a buffer on its own it is the better tool, and
  it is older than this project by thirty years. Its own description says
  it “Provides a recipe for a range of monoprotic buffers”, and the
  selector lists phosphate as three entries by pKa, which is where this
  project's polyprotic proton balance differs; and being a biochemistry
  tool rather than a media one, it does not report what the buffer adds
  to a culture.

  **This entry had to be corrected on 28 December 2026.** It was recorded
  accurately here, and then the README compressed it into the claim that
  no free tool makes the correction. That was false, and it was published
  for three days. The research was right and the summary of it was not,
  which is the failure mode this whole document exists to catch.
- **CurTiPot** (Gutz, University of São Paulo), an Excel workbook, free,
  and copyright 1992–2026, is the find of this pass and the reason the
  claim narrows a second time. It computes pH “with an accurate general
  equation (instead of the aproximate Henderson-Hasselbalch equation)
  combined with activity coefficients estimation by the Davies
  equation”, and it provides “buffer capacity (buffer index, buffer
  strength), ionic strength, fractional distribution … activities and
  apparent dissociation constants of all species at equilibrium”, for
  “any mono or multiprotic acid or base”.

  Read that against what this project says is distinctive about its own
  buffer page. The Davies correction: CurTiPot has it. Apparent
  dissociation constants: it has them. Buffer capacity: it has it.
  Treating a polyprotic acid as one equilibrium rather than as a stack of
  monoprotic ones: it does that too, and by solving the general equation
  rather than by a proton balance. It is freeware rather than open
  source, it is an Excel workbook rather than a page, and it is a
  general analytical-chemistry tool with no notion of a growth medium.
  But the two things this project had been calling its own — the
  correction and the polyprotic treatment — are both in a free tool that
  predates it by thirty-four years.
- **A published survey exists**, which is better evidence than any search
  run here: Lucy, *J. Chem. Educ.* 100:2418–2422, 2023,
  [doi:10.1021/acs.jchemed.2c01203](https://doi.org/10.1021/acs.jchemed.2c01203),
  “Is Your Henderson–Hasselbalch Calculation of Buffer pH Correct?”,
  surveys 21 free buffer calculators and apps. It has not been read here.
  **It should be read before any further claim is made about what free
  buffer calculators do**, and it is on
  [`docs/reading-list.md`](reading-list.md) for that reason.
- **ConductScience** offers a buffer calculator commercially. A claim
  stood here that **Moldraw** does the same and “states that it uses the
  Davies equation”. A search on 28 December 2026 surfaced no such tool
  and no such statement, so **the Moldraw claim is withdrawn** rather
  than left standing unverified. If it exists, it was not found.
- **Aqion** is a water-chemistry program. Its own page says it uses the
  numerical solver of the USGS program **PhreeqC**, which is open source
  and far more general. Aqion itself is described there as free, not as
  open source. It models speciation in natural waters, not the
  preparation of a defined medium.

**What is actually left of the gap.** Not the correction, and not the
polyprotic treatment. What no tool found here does is cost the buffer as
a *medium component* — the carbon, the ionic strength and the osmolality
it adds to the culture, reported alongside the recipe — and that is a
much smaller claim than the one this section used to make. It is the only
one worth defending, and it is the one the page should make.

A tabulated pKa is defined at zero ionic strength and a medium is not
there: on that, phbuffers.org, CurTiPot and the commercial tools agree,
and so does Wikipedia's own entry on phosphate-buffered saline about the
pKa of 7.2 that everyone quotes. The correction this project was missing
until a unit audit found it is not a discovery; it is standard practice
that this project was late to.

### Thermodynamics: use eQuilibrator, do not rebuild it

**eQuilibrator** ([NAR 2022](https://doi.org/10.1093/nar/gkab1106),
describing version 3.0; the hosted site is now at 4.0) is open source,
has the `equilibrator-api` Python package, and gives Gibbs energies of
compounds and reactions at a chosen pH **and ionic strength**, and now a
chosen temperature as well.

**Three claims made here before 28 December 2026 were wrong, and all
three were wrong in the direction of making this project look less
covered than it is.**

- It was said to cover *roughly 13,500 compounds*. That figure is in
  none of its documentation. The paper says the MetaNetX namespaces took
  it "from ∼10 000 to ∼1 000 000 compounds"; the site's older About page
  gives about 4500 for KEGG. Where 13,500 came from is unknown, so it is
  withdrawn rather than adjusted.
- It was said not to do **Gibbs energies of combustion**. It does. The
  release notes for 3.1 read: "Combustion: the page of any compound that
  burns links to its complete oxidation by O2, with the energy it
  releases." This was the nearest thing in the public landscape to the
  quantity this project spent a long time calling an open question, and
  the map said it was absent.
- It was said to have a **command-line interface**. Its own
  documentation describes `equilibrator-api` as a Python package and
  names no separate command-line tool, so that is withdrawn too.

What it still does not appear to do is degrees of reduction or growth
energetics, and nothing was found in its documentation that contradicts
that. The standing advice is unchanged and now rests on better footing:
call eQuilibrator rather than reimplement thermodynamics.

### The find: a published reporting standard nobody is filling in

**MIEO**, the Minimum Information Standard for Engineered Organism
Experiments (Hecht, Filliben, Munro and Salit, [Communications Biology 1:219, 2018](https://doi.org/10.1038/s42003-018-0220-6)),
is a modular checklist in nine categories, each marked required or
optional, built from factorial experiments on what actually moves growth
and productivity:

| Category | | What it asks for |
|---|---|---|
| Media components | required | every component with its concentration, its supplier and lot, and the water |
| Media properties | optional | pH, buffer capacity, osmolality |
| Container geometry | required | vessel type, well shape and bottom, well volume, fill volume, cover |
| Container shaking | required | speed, orbit diameter, mode |
| Time | required | growth time |
| Environment | required | temperature, relative humidity |
| Selective agents | optional | antibiotic and concentration |
| Inoculum | required | concentration and age at inoculation |
| Inducers | optional | what and how much |

Three of those entries are quantities this project already computes and
nobody else computes for you: **buffer capacity**, **osmolality**, and the
**media components with their concentrations**. Two more it knows when the
relevant calculator has been used: fill volume and plate format from the
design page, inoculum concentration from the counting page.

Related standards exist for neighboring fields, none of them for this one:
**CIMR** for in vitro metabolomics, **MIABiE** for biofilms.

### What this means for what gets built next

1. **A buffer calculator that costs the buffer as a medium component.**
   The ionic-strength correction was the original reason given here, and
   that reason did not survive the 28 December 2026 re-read: it is in
   phbuffers.org, in CurTiPot and in the commercial tools, and CurTiPot
   has the polyprotic treatment too. The correction is implemented and
   tested in `solution.ts` and should stay, because the figure has to be
   right; it is just not a gap anyone was leaving.
2. **MIEO coverage in the exports.** Each result says which categories of
   the standard it fills and which the standard still wants. That is the
   integrative thread the suite has been missing: not another calculator,
   but a reason for the calculators to add up to something.
3. **Still do not build growth-curve fitting**, and now also: do not build
   thermodynamics, and do not claim that plate randomization is unserved.

## Third pass, 25 December 2026: the loop closed

The first pass said: do not build growth-curve fitting, it is covered.
That still holds and nothing here fits a curve. What it missed is that
the gap was never the fitting. It was the **join**.

A plate reader emits a grid of well names. Which well held which
treatment lives in a notebook. gcplyr can merge a design table if you
give it one.

**This passage said, until 28 December 2026, that the design table was
“exactly the thing nobody keeps, because until now nothing produced
it”. That is false, and gcplyr itself is the counter-example.** Its
reference index has a “Creating designs” section: `make_design()`
(“Make design data.frame(s)”), `make_designpattern()` and
`write_blocks()`, with a vignette on using them, and its CRAN
description reads “importing experimental designs from files or
generating them in R”. So the program this project proposed to hand a
design table to can already make one. The claim was not merely
generous-to-nobody: it was wrong about the very tool the paragraph
names, and it survived two earlier passes of this document.

What gcplyr's design functions do not do, as far as its index shows, is
randomize a layout under a recorded seed, apply a policy to the edge
wells, or know anything about the chemistry of the treatments. Those are
the parts worth claiming, and they are what the next paragraphs are
about. The join itself is still worth having, because a reader file and
a map have to be reconciled by something; but “nothing produced it” was
never the reason.

The design page now takes the reader file back and does three things
that no analysis package can, because each needs the map:

1. **Whether the plate read is the plate designed.** A well in the file
   that is not on the map, or a mapped well missing from the file, is
   the only available evidence that the two are the same experiment.
   Downstream, a missing treatment is silently just absent.
2. **The coefficient of variation, measured.** The replicate planner has
   to be told this and says so in every result. It is measurable from
   the file. The page now reports both: *your own plate scattered by
   5.7%, against the 10% you entered, so this design needs 3 replicates
   rather than 6.*
3. **Whether the empty wells held still.** A blank that drifts cannot be
   subtracted as a constant, and a rising one is the evaporation the
   edge policy was reasoning about without evidence. This is the only
   direct evidence of it the project can ever have.

Then it emits the merged long table, one row per well per reading with
the treatment attached, which is what a growth-curve package wants and
what a reader never produces.

The boundary is unchanged and is now load-bearing rather than
aspirational: **this project plans the experiment and hands over the
merged data; gcplyr, QurvE and AMiGA fit the curves.** The merge was the
missing piece, not the fit.

## How to keep this honest

Re-run this map before adding a calculator, and add the date. A tool that
did not exist in December 2026 may exist now, and the fastest way to waste
a month is to build something that was published last spring.
