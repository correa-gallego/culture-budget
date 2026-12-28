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
and carries a power function. **RMeDPower2** does simulation-based power
for plate assays with hierarchical structure.

These are more capable than what is here, and anyone running a mixed
model should use them. What they ask of the user is a model. What this
project asks is a percentage and a coefficient of variation, and what it
answers is the question a bench scientist actually has before there is any
data to model. Both are worth having; they are not the same tool.

### Buffers: the gap that is still open

A search for an open-source buffer calculator that corrects the pKa for
ionic strength and is meant for culture media found none.

- **phbuffers.org**, by Prof. Robert J. Beynon, free and ad-free since
  1996 and now past 1.3 million visits, states that it "makes
  Debye-Huckel corrections for the effect of ionic strength on pKa" and
  corrects for temperature as well. It is a hosted web tool of
  unconfirmed license rather than open source. For a buffer on its own it
  is the better tool, and it is older than this project by thirty years.
  Its own description says it covers *monoprotic* buffers, listing
  phosphate as three separate entries by pKa, which is where this
  project's polyprotic proton balance differs; and being a biochemistry
  tool rather than a media one, it does not report what the buffer adds
  to a culture.

  **This entry had to be corrected on 28 December 2026.** It was recorded
  accurately here, and then the README compressed it into the claim that
  no free tool makes the correction. That was false, and it was published
  for three days. The research was right and the summary of it was not,
  which is the failure mode this whole document exists to catch.
- **Moldraw** and **ConductScience** offer the same corrections
  commercially; Moldraw states that it uses the Davies equation.
- **Aqion** is a water-chemistry calculator built on the solver from
  **PhreeqC**, which is open source and far more general. It models
  speciation in natural waters, not the preparation of a defined medium.

Two of these independently confirm the correction this project was
missing until a unit audit found it: a tabulated pKa is defined at zero
ionic strength, and a medium is not there. Wikipedia's own entry on
phosphate-buffered saline makes the same point about the pKa of 7.2 that
everyone quotes.

### Thermodynamics: use eQuilibrator, do not rebuild it

**eQuilibrator 3.0** ([NAR 2022](https://doi.org/10.1093/nar/gkab1106))
is open source, has a Python API and a command-line interface, and gives
Gibbs energies of compounds and reactions at a chosen pH **and ionic
strength**. It covers roughly 13,500 compounds.

It does not do Gibbs energies of combustion, degrees of reduction, or
growth energetics, which is the quantity this project's `thornton-rule`
entry records as an open question. So that question stays open, and the
answer when it is taken up is to call eQuilibrator rather than to
reimplement thermodynamics.

### The find: a published reporting standard nobody is filling in

**MIEO**, the Minimum Information Standard for Engineered Organism
Experiments (Hecht, Filliben, Munro and Salit, [Communications Biology 1:231, 2018](https://doi.org/10.1038/s42003-018-0220-6)),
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

1. **A buffer calculator with the ionic-strength correction.** Confirmed
   absent from the open-source landscape, and the correction is already
   implemented and tested in `solution.ts`.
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
give it one, and the design table is exactly the thing nobody keeps,
because until now nothing produced it.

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
