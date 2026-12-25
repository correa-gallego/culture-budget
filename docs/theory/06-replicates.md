# 06 — Replicates, and what a design can see

This document exists because `replicatesNeeded` in
[`src/core/design.ts`](../../src/core/design.ts) answers a question people
usually answer by habit, and because the honest answer is more
discouraging than the habit.

## The question

Two groups, a treatment and its control, *n* replicates each. The
treatment really does differ from the control by Δ. What is the
probability that a two-sided *t* test at level α will say so?

That probability is the **power**. Its complement is the chance of running
the whole experiment and concluding nothing, having been right all along.

## What is computed

The test statistic under the alternative does not follow Student's *t*. It
follows the **non-central** *t*, on 2(*n* − 1) degrees of freedom with
non-centrality parameter

    δ = d √(n/2),      d = Δ / σ

where σ is the standard deviation between replicates of the same
treatment. The power is then

    power = P(T′ > t₁₋α/₂) + P(T′ < −t₁₋α/₂)

with T′ non-central. `twoSamplePower` computes exactly this; the
distribution function is Lenth's AS 243, in
[`src/core/stats.ts`](../../src/core/stats.ts).

`replicatesNeeded` steps *n* up from two and returns the first value that
clears the target power. It does not invert a formula, because power is a
step function of an integer: there is nothing to round, and rounding is
where the usual formulas lose their guarantee.

## Why the effect is given as a percentage

Nobody knows their σ in absolute units, and almost everybody knows roughly
how much their replicates scatter. So the page asks for two numbers as
fractions of the control mean: the difference worth detecting, and the
coefficient of variation. Their ratio is *d*, and the mean cancels
exactly:

    d = (Δ/μ) / (σ/μ) = Δ/σ

This is an identity, not an approximation. It holds whenever the
difference and the spread are measured on the same scale as each other.

## Why the exact distribution rather than the usual formula

The formula in most textbooks and most online calculators is

    n ≈ 2(z₁₋α/₂ + z₁₋β)² / d²

which replaces *t* by *z*, that is, pretends σ is known rather than
estimated. At the replicate counts medicine uses — tens to hundreds — the
difference is negligible. At the replicate counts biology uses it is not,
and it errs in the dangerous direction: the approximation says the
experiment is powered when it is not.

Lehr's rule, *n* = 16/*d*², is the same approximation rounded for mental
arithmetic. It is reported beside the exact answer rather than hidden,
because it is what a reviewer will check against, and because the gap
between them is itself the point.

## The numbers that make the case

At 80% power and α = 0.05, the smallest difference detectable between two
groups, as a percentage of the control:

| CV between replicates | n = 3 | n = 4 | n = 6 | n = 8 | n = 12 |
|---|---|---|---|---|---|
| 5%  | 15% | 12% |  9% |  8% |  6% |
| 10% | 31% | 24% | 18% | 15% | 12% |
| 15% | 46% | 36% | 27% | 23% | 18% |
| 20% | 61% | 48% | 36% | 30% | 24% |

Read the second row. Triplicate with a 10% coefficient of variation — an
unremarkable, even good, assay — cannot see a 20% difference. Detecting
that 10% difference everyone wants to claim would take **17 replicates per
group**.

The table is not stored anywhere. It is computed by the engine, and
`test/design.test.ts` pins the cases it rests on.

## What this does not cover

- **One factor, two groups.** A crossed design with several factors, or a
  blocked one, needs a different calculation. `factorialSize` counts the
  wells such a design would need and stops there, deliberately.
- **Several treatments against one control.** Handled only by splitting α
  between the comparisons, which is Bonferroni and is conservative.
  Dunnett's test is the right one for exactly this design and would need
  slightly fewer replicates. It is not implemented, and the page says so
  rather than letting the reader assume otherwise.
- **The normality and equal-variance assumptions.** Stated in every
  result. For a quantity that is naturally multiplicative — a growth rate,
  a yield, a cell count — they are usually better met after taking
  logarithms, and the coefficient of variation is then the standard
  deviation of the logarithm.
- **Whether σ is right.** This is the weak joint and no arithmetic can
  strengthen it. The replicate count moves as the square of σ, so an
  estimate that is half again too small asks for about half the replicates
  actually needed. Where the estimate came from belongs in the methods
  section, and the tool says so in every result it returns.

## Verification

`src/core/stats.ts` is the load-bearing part, and it is checked rather
than trusted:

- The non-central *t* was computed a second time straight from its
  definition, as an expectation over the chi-square denominator, by
  composite Simpson with 200 000 panels. The two agree to about 1e-13
  everywhere the quadrature is sound.
- At one and two degrees of freedom that quadrature fails, because the
  chi-square density is singular at the origin. Those were checked against
  2 × 10⁷ Monte Carlo draws instead, and agree within sampling error.
- With δ = 0 the non-central *t* must be the central one exactly, and is.
- The normal quantile is Wichura's AS 241, checked against the standard
  values and, in the far tail where no printed table reaches, against an
  independent transcription of the same algorithm in the Python standard
  library. They agree digit for digit at 1e-10, 1e-100 and 1e-300.
