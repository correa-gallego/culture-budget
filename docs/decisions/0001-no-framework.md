# 0001 — No framework, no build step

**Status:** accepted
**Date:** 2026-12-23

## Context

The project is a set of scientific calculators intended to be citable and
to keep working for years. Two properties matter more than developer
convenience: a reviewer must be able to audit the arithmetic line by line,
and the thing must still build in 2031.

## Decision

Plain TypeScript, executed directly by Node 24+ with no transpilation step.
No runtime dependencies. No framework. Tests with `node:test`.

The calculation core is pure functions with no DOM references, so the same
code backs the web pages, the tests, and any future command-line or
notebook use.

## Consequences

Good:

- Nothing to break. A dependency tree of zero cannot rot.
- The whole engine is readable without knowing a framework.
- `npm test` needs nothing installed.
- The core can be published as a package, or imported by a notebook,
  without being extracted from a web app first.

Costs:

- The interface will be hand-written DOM. For a handful of forms with
  numeric output this is acceptable; if the UI grows to need routing or
  shared state, revisit.
- TypeScript is a dev dependency for `npm run typecheck`. It is not needed
  to run the code or the tests.

## Alternatives considered

A React or Svelte app would make the interface faster to build and would add
a build step, a lockfile and a dependency tree to the thing a reviewer must
trust. Rejected for a project whose main claim is that the arithmetic is
checkable.
