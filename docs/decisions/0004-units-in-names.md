# 0004 — Units live in field names, not in a type

## Status

Accepted, reversing an earlier recommendation made in review.

## Context

A unit error is the characteristic failure of a spreadsheet, and avoiding
it is a large part of why this project exists. The obvious defence is a
dimension-carrying numeric type — `Quantity<Mass>`, `Quantity<Volume>` —
so that adding grams to millilitres fails to compile.

That was recommended during review of this codebase, as "the highest-leverage
thing, cheap now and expensive to retrofit later". On closer inspection of
the code, it is the wrong call, and the reasoning that produced it was
inverted.

The codebase already has a unit discipline: every numeric field names its
unit. `gPerL`, `mmolCarbonPerL`, `mOsmPerL`, `growthRatePerHour`,
`ceilingCmmolPerL`. There are 140 such fields across `src/core/` and the
convention holds across all of them. It is not a weaker version of a type
system; it is a different one, enforced by review rather than by the
compiler, and it has in fact held.

Introducing `Quantity` now would mean one of two things:

**Retrofit everything.** A multi-day change across every module and all 151
tests, touching code that is correct, to protect against a class of error
that has not occurred. The risk of introducing a real error during the
refactor exceeds the risk it removes.

**Use it only in new modules.** Two conventions in one codebase, conversion
ceremony at every boundary between them, and a reader who has to know which
half of the engine they are in. Strictly worse than either convention alone.

There is also a substantive objection. Three modules deliberately work in
*caller-supplied* units: `chemostat.ts` takes `feed` and `halfSaturation` in
whatever units agree with each other, and `design.ts` plans a dilution series
in abstract concentration. That genericity is correct — Monod kinetics does
not care whether substrate is in mg/L or mmol/L — and a dimension-typed
`Quantity` would have to be made generic over dimension to express it,
arriving back at an unconstrained number by a longer road.

## Decision

Keep units in field names. Make the convention explicit rather than tacit:

- Every field carrying a dimension names it, as a suffix, in the spelling
  this document fixes.
- Fields that are genuinely dimensionless (`fold`, `carbons`, `purity`,
  `survival`, `baseOverAcid`, `carbonRelative`) carry no suffix, and their
  being dimensionless is the reason.
- Fields in caller-supplied units say so in their doc comment and name the
  field they must agree with.

Canonical suffix spellings, enforced by `npm run audit-data`:

| Suffix | Unit |
|---|---|
| `GPerL`, `GPerMl`, `GPerLitre` | g/L, g/mL |
| `MmolPerL`, `MolPerL`, `CmmolPerL`, `MOsmPerL` | mmol/L, mol/L, C-mmol/L, mOsm/L |
| `Ml`, `PerMl` | mL, per mL |
| `PerHour`, `Hours`, `Days` | 1/h, h, d |
| `PerCmol`, `Cmol` | per C-mol |
| `Celsius` | °C |
| `Cells`, `Wells` | counts of things |

The audit flags a suffix that differs from one of these only by case —
`volumeML`, `gPerl`, `mMolPerL`. That is the error the convention is
actually exposed to: not adding grams to litres, which the field names make
visibly absurd, but spelling the same unit two ways in two modules and
leaving a reader to wonder whether they mean the same thing.

## Consequences

No ceremony, no second convention, no refactor. The compiler does not catch
dimension errors, and that is an accepted cost: the names make them visible
at the call site, which is where they would be made.

Revisit if the engine ever acquires a module where the same quantity is
genuinely handled in several units at once — unit conversion for user input,
for instance. At that point a `Quantity` type earns its cost in that module,
and this ADR should be superseded rather than stretched.
