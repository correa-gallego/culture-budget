# Chemostats

## Position in this project

Continuous culture is not a separate tool here but the limit of serial
transfer as the bottleneck becomes vanishing and continuous. That framing
comes out of the adaptation-rate analysis in
[03 — Serial transfer](03-serial-transfer.md), where the optimum for
maximising adaptation per unit time is a bottleneck approaching zero
severity applied continuously. A chemostat is what that looks like at the
bench.

## Steady state

The experimenter sets the dilution rate `D = flow / volume`, in units of
1/h. At steady state the population must replace exactly what is washed out,
so

```
μ = D
```

**The dilution rate selects the physiology.** This is the defining property
of the apparatus and the reason it exists: in batch culture the growth rate
is whatever the organism does, while in a chemostat it is an experimental
variable.

Inverting the Monod function μ = μmax·S / (Ks + S) at μ = D gives the
residual substrate, and a mass balance gives the biomass:

```
S̄ = Ks·D / (μmax − D)
X̄ = Y·(S₀ − S̄)
```

## The property most often got wrong

`S̄` contains no feed term. **The steady-state substrate concentration does
not depend on how much substrate you feed.** Doubling the feed doubles the
biomass and leaves the residual substrate exactly where it was; only the
dilution rate moves it.

This is counter-intuitive enough that the tool states it in the output of
every non-washout calculation, and asserts it as a property test: two feeds
differing ten-fold must give identical residuals.

The mechanism is worth holding onto. The residual substrate is whatever
concentration supports a growth rate equal to D. Feed more, and the extra
is converted to cells until the substrate returns to that same
concentration.

## Washout

The culture persists only while the feed can support a growth rate of at
least D. The critical dilution rate is the growth rate attainable on the
feed itself:

```
D_crit = μmax·S₀ / (Ks + S₀)
```

which approaches but never reaches μmax. Above it, cells leave faster than
they divide and the vessel clears. Near it, the steady state becomes very
sensitive to small changes in flow, so the tool warns when residual
substrate exceeds 10% of the feed — a more useful early warning than the
washout threshold itself, because it fires before the experiment is lost.

## Two different optima

Maximum **standing biomass** comes from as low a dilution rate as patience
allows: `X̄ → Y·S₀` as D → 0.

Maximum **productivity**, the biomass harvested per unit time `D·X̄`, peaks
at an interior point:

```
D* = μmax·(1 − √(Ks / (Ks + S₀)))
```

These are different settings and the right one depends on whether the
experiment wants a large population or a large output. The tool reports
both; the test suite verifies that `D*` beats its neighbours by direct
evaluation rather than trusting the closed form.

## Matching a batch protocol

To build a continuous arm comparable with an existing serial-transfer
regime, match generations per unit time:

```
D = generations per cycle · ln2 / cycle hours
```

A 1:100 daily transfer, 6.64 generations a day, corresponds to
D = 0.192 /h. That conversion makes a batch and a continuous arm
commensurable, which is what a comparison between the two regimes needs.

## Caveats

The Monod form assumes a single growth-limiting resource, no maintenance
metabolism, no death, no wall growth and no evolution. Every one of those is
violated eventually, and the last is the point of the experiment: a
long-running chemostat selects for mutants with lower Ks or higher μmax, so
the steady state drifts. Wall growth in particular breaks the mass balance
by maintaining a population that is not subject to dilution.

Treat these outputs as the setting to start from, not as a prediction of
where the vessel will sit in week six.
