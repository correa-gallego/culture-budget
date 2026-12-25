/**
 * Builds the static site into dist/.
 *
 * Three steps, no bundler:
 *   1. regenerate src/generated/data.ts from data/*.json
 *   2. tsc, which emits dist/core/*.js and dist/web/*.js as plain ES
 *      modules that a browser loads directly
 *   3. copy web/ alongside them: pages, stylesheet, fonts and mark
 *
 * tsconfig.json already carried `rewriteRelativeImportExtensions`, so the
 * source imports `./formula.ts` and the emit says `./formula.js` with no
 * change to the source. See docs/decisions/0003-generated-data.md.
 *
 * Run: npm run build
 */

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderDataModule } from './build-data.ts';

const ROOT = new URL('../', import.meta.url);
const DIST = new URL('dist/', ROOT);
const path = (url: URL) => fileURLToPath(url);

function step(message: string): void {
  console.log(`  ${message}`);
}

console.log('\nBuilding the site into dist/');

// 1. Data bundle. Written unconditionally so a stale bundle cannot ship.
const { source, hash } = renderDataModule();
writeFileSync(path(new URL('src/generated/data.ts', ROOT)), source, 'utf8');
step(`data bundle regenerated (hash ${hash})`);

// 2. Compile. A clean dist each time, so a renamed module cannot leave its
//    old output behind for a page to keep importing.
rmSync(path(DIST), { recursive: true, force: true });
mkdirSync(path(DIST), { recursive: true });
try {
  execFileSync(
    process.execPath,
    [
      path(new URL('node_modules/typescript/lib/tsc.js', ROOT)),
      '--project',
      path(new URL('tsconfig.build.json', ROOT)),
    ],
    { stdio: 'inherit' },
  );
} catch {
  console.error('\n  tsc failed; the site was not built.\n');
  process.exit(1);
}
step('TypeScript compiled to ES modules');

// 3. Static files, with the fonts and the mark in web/assets/.
let copied = 0;
cpSync(path(new URL('web/', ROOT)), path(DIST), {
  recursive: true,
  filter: (from) => {
    if (from.endsWith('.DS_Store')) return false;
    if (statSync(from).isFile()) copied += 1;
    return true;
  },
});
step(`${copied} static files copied`);

console.log(
  `\nBuilt into dist/. For iterating, \`npm run dev\` watches, rebuilds and ` +
    `reloads;\nthis one-off build is what a static host should serve.\n`,
);
