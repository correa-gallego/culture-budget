# 08 — Reading the plate back

This document exists to state a boundary, because the module it
describes sits right on one.

## What this is not

It is not growth-curve analysis. `gcplyr`, `QurvE` and `AMiGA` fit
growth curves, they are published, and they are better at it than
anything this project would write. The decision not to compete with
them is recorded in [`docs/landscape.md`](../landscape.md) and has not
changed.

Nothing in `src/core/plates.ts` fits, smooths, or differentiates
anything. There is no growth rate in it, no lag time, no carrying
capacity.

## What it is

The **join**, which is the piece that was missing and which no analysis
package can supply.

A plate reader emits a grid of well names and numbers. Which well held
which treatment is in somebody's notebook. gcplyr will merge a design
table if you hand it one, and it can also generate one: `make_design()`
and its companions are a documented part of the package. An earlier
version of this paragraph said the design table was the artifact nobody
keeps “because until now nothing produced it”, which was wrong about
gcplyr specifically and is corrected in
[`docs/landscape.md`](../landscape.md).

What is true, and is narrower, is that a design table produced *here*
carries things gcplyr's does not: the randomization seed, the edge
policy, and the treatments as chemistry rather than as labels. The
design page produced one. So the file can come back to it.

### Three things that need the map

**Whether the plate that was read is the plate that was designed.** A
reader file and a plate map agree on nothing but well names, so a
disagreement between them is the only evidence available that the two
describe one experiment. A well in the file that the design never
assigned means a different plate format or a different run. A treatment
whose well never arrived means that treatment has no data, and every
analysis downstream will proceed without it and say nothing.

**The coefficient of variation, measured rather than guessed.** The
replicate planner in
[`06-replicates.md`](06-replicates.md) rests entirely on a spread it has
to be told, and it says so in every result it returns. That spread is
measurable from exactly this file. The page reports both figures side by
side, and the comparison is usually the point: *your own plate scattered
by 5.7%, against the 10% you entered, so this design needs 3 replicates
rather than 6.*

It is taken at the last reading rather than over the whole curve,
deliberately. A growth curve's variance is not constant in time, and the
spread at the end is the spread of the quantity most people compare.

Pooling across treatments is done on the within-treatment variances,
each divided by its own treatment mean, weighted by degrees of freedom.
That is the right pooling for a coefficient of variation and it is not
the same as averaging the per-treatment figures.

**Whether the empty wells held still.** A blank that drifts cannot be
subtracted as a constant, and subtracting a drifting one puts the drift
into every treatment. A rising blank is usually evaporation, which is
the mechanism the edge policy on the design page has to reason about
with no evidence at all. This is the only direct evidence of it the
project can ever have, and it costs nothing: it comes from wells that
were going to be empty anyway.

That is also the argument for filling the ring rather than leaving it
out of the file.

## Reading the file at all

Two shapes, because readers emit both. Wide is a time column and a
column per well. Long is a column of well names, a column of values and
usually a column of times.

Neither the delimiter nor the header row can be assumed:

- A reader writes a block of instrument settings above the data, and
  people paste the whole thing, so the header is often not line one.
- That settings block has its own commas, so sniffing the delimiter on
  line one gets it wrong.

Both are therefore chosen by one test: the combination of delimiter and
line that produces the most well-shaped column names. A data row is
excluded from being a header by a simple rule that turns out to be
sufficient: **a header is names and a data row is numbers.** Without it,
the first data row of a long file wins, because `A1,0,0.051` contains a
well-shaped cell and the real header, `Well,Time,OD600`, does not.

`A1` and `A01` are the same well. A comma decimal mark is a decimal
mark. `OVRFLW` and an empty cell are absent readings and not zeros,
which matters: a zero would be averaged in and would drag a mean down
silently.

**Times are not converted.** A reader that counts in minutes and an
analysis that expects hours is a real problem, and guessing which one
this is would be worse than carrying the column's own label through and
putting it in front of the reader.

## What comes out

One row per well per reading: well, treatment, time, value, and whether
the well is on the edge. That is the long shape an analysis package
reads, with the design already attached.

The boundary, restated: **this project plans the experiment and hands
over the merged data. Somebody else fits the curves.**
