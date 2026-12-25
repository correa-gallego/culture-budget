/**
 * The compound, biomass and provenance libraries.
 *
 * Data lives in data/*.json so it can be edited, reviewed and cited without
 * touching code, and so a contributor adding a carbon source does not need
 * to read the engine. It is compiled to src/generated/data.ts by
 * `npm run build-data`, which is what this module imports.
 *
 * The indirection buys one thing: this module, and therefore the whole
 * engine, has no dependency on `node:fs`, so the same code runs in Node and
 * in a browser, synchronously, with no bundler. See
 * docs/decisions/0003-generated-data.md.
 */

import { buildCompound, type Compound, type CompoundSpec } from './compound.ts';
import type { BiomassComposition } from './limiting.ts';
import type { SourceRecord } from './provenance.ts';
import { BIOMASS, COMPOUNDS, DATA_HASH, SOURCES } from '../generated/data.ts';

export type { SourceRecord, SourceStatus } from './provenance.ts';
export { DATA_HASH } from '../generated/data.ts';

export interface Library {
  readonly compounds: ReadonlyMap<string, Compound>;
  readonly biomass: ReadonlyMap<string, BiomassComposition>;
  readonly sources: ReadonlyMap<string, SourceRecord>;
  /** Identifies the data the library was built from; see DATA_HASH. */
  readonly dataHash: string;
}

let cached: Library | null = null;

/** Load the libraries, parsing and validating every entry once. */
export function loadLibrary(): Library {
  if (cached !== null) return cached;

  const compounds = new Map<string, Compound>();
  for (const spec of COMPOUNDS as readonly CompoundSpec[]) {
    if (compounds.has(spec.id)) {
      throw new Error(`Duplicate compound id "${spec.id}" in compounds.json.`);
    }
    // buildCompound parses the formula, so a malformed entry fails loudly
    // at load time rather than at the point of use.
    compounds.set(spec.id, buildCompound(spec));
  }

  const biomass = new Map<string, BiomassComposition>();
  for (const composition of BIOMASS) {
    if (biomass.has(composition.id)) {
      throw new Error(
        `Duplicate biomass id "${composition.id}" in biomass.json.`,
      );
    }
    biomass.set(composition.id, composition);
  }

  const sources = new Map<string, SourceRecord>();
  for (const source of SOURCES) {
    if (sources.has(source.id)) {
      throw new Error(`Duplicate source id "${source.id}" in sources.json.`);
    }
    sources.set(source.id, source);
  }

  cached = Object.freeze({
    compounds,
    biomass,
    sources,
    dataHash: DATA_HASH,
  });
  return cached;
}

/** Look up a compound, throwing a helpful error when the id is unknown. */
export function compound(id: string): Compound {
  const found = loadLibrary().compounds.get(id);
  if (found === undefined) {
    throw new Error(
      `Unknown compound "${id}". Available ids: ` +
        [...loadLibrary().compounds.keys()].join(', '),
    );
  }
  return found;
}

/** Look up a biomass composition by id. */
export function biomass(id: string): BiomassComposition {
  const found = loadLibrary().biomass.get(id);
  if (found === undefined) {
    throw new Error(
      `Unknown biomass composition "${id}". Available ids: ` +
        [...loadLibrary().biomass.keys()].join(', '),
    );
  }
  return found;
}

/** Look up a provenance record by id. */
export function source(id: string): SourceRecord {
  const found = loadLibrary().sources.get(id);
  if (found === undefined) {
    throw new Error(`Unknown source "${id}".`);
  }
  return found;
}

/** Every compound carrying the given tag. */
export function byTag(tag: string): readonly Compound[] {
  return [...loadLibrary().compounds.values()].filter((c) =>
    (c.spec.tags ?? []).includes(tag),
  );
}
