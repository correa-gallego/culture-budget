# Theoretical basis

This document is the map. Each section states what the tool computes, what
it refuses to compute, and why. The four topic documents carry the
derivations.

- [01 — Carbon equivalence](01-carbon-equivalence.md)
- [02 — Limiting nutrients](02-limiting-nutrient.md)
- [03 — Serial transfer](03-serial-transfer.md)
- [04 — Chemostats](04-chemostat.md)
- [05 — Osmolality](05-osmolality.md)
- [06 — Replicates, and what a design can see](06-replicates.md)
- [07 — Buffers, and the pKa that is not in the table](07-buffers.md)
- [08 — Reading the plate back](08-reading-the-plate.md)

## The single idea

A growth experiment compares organisms, or treatments, under conditions the
experimenter believes are matched except in one respect. Almost every
quantity that makes two media "matched" is a stoichiometric consequence of
the recipe rather than something written on the jar. The recipe says
`10 g/L`; the experiment responds to moles of carbon, moles of electrons,
moles of nitrogen, osmolality, pH and counterion load, each of which moves
differently when the carbon source is swapped.

The purpose of this codebase is to make those consequences explicit before
the medium is made, not after the data look strange.

## What is computed exactly

Everything in this group follows from a chemical formula by arithmetic. It
can be checked by hand and has no free parameters.

| Quantity | Basis |
|---|---|
| Molar mass, as weighed | Atomic masses, hydration included |
| Carbon per litre | Carbon atoms per formula unit |
| Degree of reduction, γ | Electron bookkeeping to CO₂ / H₂O / NH₃ |
| Electron equivalents per litre | γ × carbon |
| Elemental supply of N, P, S, K, Mg | Atom counts |
| Ionic strength | ½ Σ cᵢzᵢ², ions by electroneutrality |
| Buffer ratio and capacity at a given pH | Henderson–Hasselbalch |
| Generations per transfer | log₂ of the dilution factor |
| Chemostat steady state | Monod kinetics at μ = D |
| Poisson interval for a plate count | Inverted Poisson tails |
| Most probable number | Maximum likelihood on the dilution series |

## What is computed with an assumption

These need a parameter the user supplies. The code refuses a default where
the default would be doing the thinking.

| Quantity | Assumption it rests on |
|---|---|
| Maximum biomass | Biomass yield on carbon, 0.4–0.6 aerobically |
| Limiting nutrient | Biomass elemental composition, which is organism- and growth-rate-dependent |
| Osmolality | Complete dissociation; an upper bound, ignoring activity coefficients |
| Activity coefficient | The Davies equation, empirical above I ≈ 0.01 and unreliable above 0.5 mol/L |
| Effective population size | Which of three incompatible definitions is meant |
| Cells from optical density | A calibration the user supplies; there is no universal factor |
| MPN confidence interval | An asymptotic approximation, optimistic at three tubes per level |

## What is deliberately not computed

Refusing to produce a number is a design position, not a gap to be filled
by the first plausible formula.

**Energy content per carbon.** Normalizing treatments on Gibbs energy of
combustion would be the most biologically meaningful basis of all, and the
Heijnen correlation relating it to γ is the standard route. The
coefficients could not be confirmed against a primary source while this was
being written; the lead is Heijnen and van Dijken, *Biotechnol. Bioeng.*,
1992. Until someone reads it, the tool normalizes on electrons, which is
exact stoichiometry and, by Thornton's rule, very nearly proportional to
energy anyway. Shipping an unverified correlation would cost more
credibility than the feature is worth.

**pH after addition.** A weak-acid carbon source at 150 mmol/L will move the
pH of any ordinary buffer, and growth itself produces acid. The tool warns
that this will happen and declines to predict the final pH, which depends on
the buffer, the organism and the extent of growth.

**Oxidation states of iron and copper.** A formula containing them returns a
degree of reduction of `null`, not a guess. Carbon content is still exact.

**CAS numbers.** Absent rather than recalled. A wrong CAS number sends
someone the wrong chemical.

**Solubilities, except where sourced.** Two compounds carry a numeric,
temperature-stated solubility read from a named handbook. The rest carry
none, and the tools say "not checked" rather than implying that a stock will
dissolve.

**A conversion from optical density to cell number.** OD600 is turbidity,
and the relationship depends on the instrument's geometry and the organism's
shape. A built-in factor would be a statement about somebody else's
spectrophotometer.

**A formula adopted from PubChem.** PubChem collapses water of hydration
into a condensed formula: sodium acetate trihydrate comes back as C2H9NaO5,
with the right mass and no hydration state. It is used as a cross-check and
an identifier, never as a source of formulae.

## How the claims are checked

Three layers, in increasing strength.

1. **Internal consistency.** γ must be invariant to hydration state, because
   water contributes zero electron equivalents. Acetate must give γ = 4
   whether written as the acid, the anion or the sodium salt. These are
   assertions in `test/formula.test.ts`; they catch sign errors in the
   valence table that a single spot-check would not.

2. **Independent rederivation.** The optimal dilution factor for a fixed
   cycle length is obtained here by maximising (ln F)² / (F − 1), which
   gives ln F = 2 − 2/F and a root at F = 4.92. That reproduces the
   published recommendation of a survival probability near 0.2 without
   copying it.

3. **External worked examples.** A published protocol states that 0.5 g/L
   glucose is 16.67 mmol C/L and that sodium DL-malate matches it at
   0.742 g/L, with a molar mass of 178.05 g/mol. The code reproduces all
   three from the formula alone. That single test exercises the atomic mass
   table, the parser and the solver together, against numbers nobody here
   computed. The MPN solver reproduces the standard three-tube table to
   better than 1% across eight patterns, and the Poisson intervals
   reproduce the published exact limits to three decimals — both from the
   underlying equations, with no table in the repository.

4. **Structural audit.** `npm run audit-data` fails if the generated data
   bundle has drifted from the JSON it is compiled from, if anything under
   `src/` imports a `node:` module (which would break the browser without
   failing a test), if a claim marked verified has nothing to verify it
   against, or if a unit suffix is spelled two ways in two modules.

## Provenance

`data/sources.json` records every number that is not derived from a formula,
each with a status: `verified`; `needs-verification`; `open-question` with
the discrepancy described; or `convention`, which is a choice made here
rather than a figure taken from anywhere, and which states its reasoning
and what would displace it. The fourth exists because the other three
could not say what was true of the pipetting floor, a number no reading
will ever verify, and leaving it marked unverified implied for years that
somebody should go and settle it. `npm run audit-data` reports the counts
and fails on a verified claim with nothing to verify it against. At the
time of writing, 30 of 31 checkable sources are verified, one entry is a
convention, and no compound carries a claim with no source at all; the
audit prints the rest as work to be done rather than leaving the gap
invisible.

A verified source also records *how* it was verified, because the three
routes are not interchangeable. `source` means the primary literature was
read. `derivation` means the quantity was computed again by an independent
route and the two agree, which is the right standard for something that is
not a measurement: a distribution function, or the table of reduction
valences, which follows from the reference states by arithmetic once those
are chosen. `example` means the implementation reproduces a published
worked example or table. The audit requires a link only for the first,
since the other two have nothing to link to.

The proportion fell when sources were added, because adding provenance for
previously unsourced claims adds unverified records. The figure that
improved is the one that matters: compounds carrying a pKa, purity,
solubility, density or CAS value with nothing behind it went from 11 to
zero.
