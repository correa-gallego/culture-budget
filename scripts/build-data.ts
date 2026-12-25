/**
 * Compiles data/*.json into src/generated/data.ts.
 *
 * Why this exists: the calculation core has to run unchanged in Node and in
 * a browser. Reading JSON with `node:fs` works only in Node; `fetch` works
 * in both but forces every caller to become async, which would push
 * asynchrony through functions that are pure arithmetic. Import attributes
 * (`with { type: 'json' }`) are the eventual answer but are not yet
 * supported widely enough to rely on in a tool that must open anywhere.
 *
 * So the JSON is compiled to a TypeScript module of plain literals. The
 * JSON files stay the editable, reviewable, citable source of truth; the
 * generated module is what the engine imports, synchronously, everywhere.
 *
 * `npm run audit-data` fails if the generated module is out of date, so the
 * two cannot silently drift.
 *
 * Run: npm run build-data
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DATA_DIR = new URL('../data/', import.meta.url);
const OUTPUT = new URL('../src/generated/data.ts', import.meta.url);

/** The files compiled into the bundle, in a fixed order so the hash is stable. */
const FILES = ['compounds.json', 'biomass.json', 'sources.json'] as const;

/**
 * Drops `$comment` keys. They are notes to whoever edits the JSON and are
 * not part of any interface, so they do not belong in the runtime bundle.
 */
function stripComments(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripComments);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      if (key === '$comment') continue;
      out[key] = stripComments(inner);
    }
    return out;
  }
  return value;
}

/** A TypeScript literal for a JSON value, indented for readability. */
function literal(value: unknown, indent: string): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const scalar = value.every(
      (v) => typeof v === 'number' || typeof v === 'string',
    );
    if (scalar) {
      const oneLine = `[${value.map((v) => literal(v, '')).join(', ')}]`;
      if (oneLine.length + indent.length <= 76) return oneLine;
    }
    const items = value.map((v) => `${inner}${literal(v, inner)}`);
    return `[\n${items.join(',\n')},\n${indent}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  const items = entries.map(
    ([key, inner_]) =>
      `${inner}${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key)}: ` +
      literal(inner_, inner),
  );
  return `{\n${items.join(',\n')},\n${indent}}`;
}

export interface Bundle {
  readonly source: string;
  readonly hash: string;
}

/** Render the generated module without writing it. */
export function renderDataModule(): Bundle {
  const raw = new Map<string, string>();
  for (const name of FILES) {
    raw.set(name, readFileSync(fileURLToPath(new URL(name, DATA_DIR)), 'utf8'));
  }

  const hash = createHash('sha256');
  for (const name of FILES) hash.update(raw.get(name)!);
  const digest = hash.digest('hex').slice(0, 16);

  const compounds = stripComments(
    JSON.parse(raw.get('compounds.json')!),
  ) as { compounds: unknown[] };
  const biomass = stripComments(JSON.parse(raw.get('biomass.json')!)) as {
    compositions: unknown[];
  };
  const sources = stripComments(JSON.parse(raw.get('sources.json')!)) as {
    sources: unknown[];
  };

  const source = `/**
 * GENERATED FILE — do not edit.
 *
 * Compiled from data/*.json by scripts/build-data.ts. Edit the JSON and run
 * \`npm run build-data\`; \`npm run audit-data\` fails if this file is stale.
 *
 * It exists so the engine can load its data synchronously in both Node and
 * a browser without \`node:fs\`, \`fetch\` or a bundler.
 */

import type { CompoundSpec } from '../core/compound.ts';
import type { BiomassComposition } from '../core/limiting.ts';
import type { SourceRecord } from '../core/provenance.ts';

/**
 * SHA-256 of the source JSON files, first 16 hex digits. Recorded in every
 * exported recipe so a result can be tied to the data that produced it.
 */
export const DATA_HASH = ${JSON.stringify(digest)};

export const COMPOUNDS: readonly CompoundSpec[] = ${literal(compounds.compounds, '')};

export const BIOMASS: readonly BiomassComposition[] = ${literal(biomass.compositions, '')};

export const SOURCES: readonly SourceRecord[] = ${literal(sources.sources, '')};
`;

  return { source, hash: digest };
}

function main(): void {
  const { source, hash } = renderDataModule();
  mkdirSync(fileURLToPath(new URL('.', OUTPUT)), { recursive: true });
  writeFileSync(fileURLToPath(OUTPUT), source, 'utf8');
  const lines = source.split('\n').length;
  console.log(
    `Wrote src/generated/data.ts (${lines} lines, data hash ${hash}).`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
