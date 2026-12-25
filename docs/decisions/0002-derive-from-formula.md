# 0002 — Derive everything derivable from the chemical formula

**Status:** accepted
**Date:** 2026-12-23

## Context

A compound library can store molar masses, carbon contents and degrees of
reduction as data, or compute them from a formula. Stored values are faster
to produce and silently wrong when mistyped: 180.6 instead of 180.16 looks
entirely plausible and propagates into every recipe.

## Decision

The chemical formula is the only authoritative field. Molar mass, carbon
count, carbon mass fraction, degree of reduction, particle count and
elemental supply are all computed from it at load time.

Fields that cannot be derived — purity, solubility, pKa, CAS number — each
carry provenance in `data/sources.json` with a status of `verified`,
`needs-verification` or `open-question`.

Where a value is neither derivable nor sourced, it is **absent**. CAS
numbers and solubilities are not included rather than recalled from memory,
and the Heijnen correlation for Gibbs energy of combustion is not
implemented because its coefficients could not be confirmed.

## Consequences

- A typo in a formula surfaces as an implausible molar mass or a failed
  parse, not as a plausible wrong answer.
- Adding a carbon source means adding one line, and every derived quantity
  follows.
- `scripts/audit-data.ts` can report what fraction of the non-derived data
  is verified, which makes the gap measurable instead of invisible.
- Hydration state is handled by the parser rather than by a flag, so a
  hydrate is simply a different compound with a different formula. The
  invariance of γ to hydration then becomes a property worth asserting, and
  it is.

## The test this buys

Disodium malate's molar mass computes to 178.05 g/mol, matching a figure
published in a protocol written by someone else. That single agreement
validates the atomic mass table, the formula parser and the equalization
solver at once — which a stored molar mass could not have done, because it
would have been copied from the same source.
