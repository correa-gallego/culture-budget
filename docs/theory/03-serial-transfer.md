# Serial transfer

## A convention trap, first

The literature writes `D` for two reciprocal quantities:

- the **dilution factor**, 250 for a 1:250 transfer;
- the **per-cell survival probability**, 0.004 for the same transfer.

Wahl's much-cited "optimal dilution ratio of 0.1–0.2" is the *survival*
probability: a 1:5 to 1:10 transfer, far milder than the 1:100 or 1:1000
most protocols use. Read as a dilution factor it would mean something
between 1:0.1 and 1:0.2, which inverts the advice entirely.

This codebase takes `dilutionFactor` ≥ 1 everywhere, derives survival
internally, and names nothing a bare `D`.

## Generations

With full regrowth between transfers, the culture must replace exactly the
cells it lost:

```
generations per cycle = log₂(dilution factor)
```

| Transfer | Generations |
|---|---|
| 1:2 | 1.00 |
| 1:8 | 3.00 |
| 1:100 | 6.64 |
| 1:250 | 7.97 |
| 1:1000 | 9.97 |

The 1:100 daily transfer of the long-term *E. coli* experiment gives 6.64
generations a day and an implied mean doubling time of 3.6 h.

## Effective population size: three answers

There is no single effective population size, and the tool returns all
three estimators rather than choosing. On a 1:250 protocol with a 5 × 10⁶
bottleneck they differ by more than two-fold, because they answer different
questions.

**Bottleneck × generations.** `N₀ · log₂(F)`. Widely quoted, with no
derivation behind it. An order-of-magnitude figure.

**Harmonic mean of census size.** Time-averaging 1/N over the growth cycle
with N(t) = N₀e^{rt} gives

```
Ne = N₀ · ln(F) / (1 − 1/F)
```

Appropriate for neutral diversity and drift. It says nothing about the fate
of beneficial mutations. Averaging over generations rather than over time
gives a noticeably smaller number for the same protocol.

**Adaptation effective size.** The size of an ideal Wright–Fisher population
that would adapt at the same rate. From Delaney et al. 2023, eq. 7, with
their D as survival:

```
Ne ≈ N · r · ln(F) / (2(F − 1))
```

This carries a growth rate, so it is a rate-like quantity, not a coalescent
Ne. It is the right notion when the question is about adaptation.

### A discrepancy, recorded rather than smoothed over

Equation 7 as published tends to `N·r/2` as the bottleneck vanishes, while
the surrounding text states the limit is `N`. Either the text or the
equation carries an extra factor of two. Ratios between protocols are
unaffected; absolute values are suspect. The estimator ships with that
caveat attached to it in the output, and the issue is logged in
`data/sources.json` as `delaney-2023-factor-two`.

## How severe should the bottleneck be?

Two published answers, which differ because they optimise different things.

**Per transfer** (Wahl, Gerrish & Saika-Voivod 2002): a survival of 0.1–0.2,
i.e. a 1:5 to 1:10 transfer, minimises the chance that rare beneficial
mutations are lost. The paper notes that more severe ratios are commonly
used.

**Per unit time** (Delaney, Letten & Engelstädter 2023): revising three
assumptions — binomial rather than Poisson sampling at the bottleneck,
stochastic rather than deterministic growth, and optimisation per unit of
calendar time rather than per transfer — moves the optimum to vanishing,
frequent bottlenecks, i.e. continuous culture. Only the combination of
binomial sampling and time optimisation produces this; neither alone
suffices.

The two regimes are implemented separately because they give opposite
advice:

```
stable population (cycle length follows the dilution):
    rate ∝ ln(F) / (F − 1)              monotonically falling in F

fixed cycle length (the working day):
    rate ∝ (ln F)² / (F − 1) / τ        interior optimum
```

Maximising the second gives `ln F = 2 − 2/F`, whose root is **F = 4.92**: a
1:5 transfer, survival 0.203. That reproduces the paper's recommendation of
D ≈ 0.2 for a 24 h cycle, and it is rederived here rather than copied, which
makes it a genuine check on the implementation.

Against that optimum, a 1:1000 transfer at fixed cycle length is predicted
to adapt at **7%** of the achievable rate, a 1:100 transfer at 33%, and a
1:10 transfer at 91%.
This document said a tenth until 26 December 2026, which was a rounding of
a figure nobody had recomputed; the page has shown 7% throughout.

## What this means for a protocol

The tool reviews a protocol against both recommendations and quantifies the
cost, rather than simply disapproving. The honest summary:

- If the constraint is **calendar time** and transfers can be automated,
  milder and more frequent is better, with the chemostat as the limit.
- If the constraint is **the experimenter's hands**, one transfer a day is
  the thing being conserved, and the per-transfer optimum is the relevant
  one. Delaney et al. say so explicitly: if a human performs every transfer,
  their result is "an irrelevant curiosity".
- A 1:100 or harsher daily transfer is a logistical choice, not a
  theoretically motivated one. That is worth knowing even when it is the
  right choice anyway.

Empirical support is thin. The only direct test found compares 1:10 against
1:10⁶ over 380 generations and favours the milder bottleneck —
directionally consistent, far from decisive.

## Sources

- Wahl LM, Gerrish PJ. *Evolution* 55(12):2606–2610, 2001.
  [10.1111/j.0014-3820.2001.tb00772.x](https://doi.org/10.1111/j.0014-3820.2001.tb00772.x)
- Wahl LM, Gerrish PJ, Saika-Voivod I. *Genetics* 162(2):961–971, 2002.
  [10.1093/genetics/162.2.961](https://doi.org/10.1093/genetics/162.2.961)
- Delaney C, Letten AD, Engelstädter J. *Genetics*, 2023.
  [10.1093/genetics/iyad185](https://doi.org/10.1093/genetics/iyad185)
