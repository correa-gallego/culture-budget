# 0003 — Compile the data to a TypeScript module

## Status

Accepted.

## Context

The engine has to run in two places: under Node, where the tests and the
audit live, and in a browser, where the calculators live. ADR 0001 rules
out a framework and a bundler, so whatever loads the data has to work in
both with nothing in between.

The original loader used `readFileSync`. That works in Node and fails in a
browser, and it fails at import time with a module resolution error — a
blank page, not a stack trace in a test.

Three ways out were considered.

**`fetch` with an async loader.** Works in both. But `loadLibrary` is called
by `compound()`, which is called by every calculation, so making it async
pushes `await` into functions that are pure arithmetic and into every test.
The asynchrony buys nothing: the data is a few kilobytes that ship with the
page.

**Import attributes**, `import data from './compounds.json' with { type: 'json' }`.
The eventual right answer. Node supports it; browser support is still
uneven enough that a lab machine on a conservative browser would get a blank
page. Revisit when that changes.

**Compile the JSON to a TypeScript module.** Chosen.

## Decision

`scripts/build-data.ts` reads `data/*.json` and writes
`src/generated/data.ts`: plain exported literals, typed against the
interfaces in `src/core/`. The engine imports that module statically.

The JSON files remain the source of truth. They are what a contributor
edits, what a reviewer reads, and what `data/sources.json` cites. The
generated module is a build product that happens to be committed, for the
same reason a lockfile is: so that cloning and opening a page works without
running anything first.

Two guards in `npm run audit-data` keep this from rotting:

1. It re-renders the module in memory and fails if the file on disk
   differs, so the JSON and the bundle cannot silently drift.
2. It walks every `.ts` file under `src/` and fails on any `node:` import,
   so the browser-neutrality this ADR exists to protect is checked rather
   than remembered.

## Consequences

The engine is synchronous and environment-neutral. `npm run build` is
`tsc` with an output directory — one compiler, already a dev dependency,
no bundler, no plugins. `tsconfig.json` already had
`rewriteRelativeImportExtensions`, so `./formula.ts` in the source becomes
`./formula.js` in the emit and browsers load it directly.

The cost is a generation step, and a generated file in the tree that must
not be edited by hand. The header says so and the audit enforces it.

A real benefit surfaced immediately. The old loader cast the parsed JSON
with `as { compositions: BiomassComposition[] }`, an unchecked assertion.
Compiling the data to typed literals turned that assertion into a real
check, which failed: `data/biomass.json` carried `nameEs` and `notes` on
every composition and the interface declared neither. The cast had been
hiding a mismatch between the data and its type for as long as both
existed.
