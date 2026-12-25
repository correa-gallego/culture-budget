/**
 * Development server: build, watch, serve, reload.
 *
 * `npm run dev`, then leave it running. Edit anything under src/, web/ or
 * data/ and the browser refreshes itself.
 *
 * Four jobs, none of which needs a dependency:
 *
 *   1. `tsc --watch` recompiles src/ into dist/ on every save.
 *   2. a watcher on data/*.json regenerates src/generated/data.ts, which
 *      tsc then picks up on its own.
 *   3. a watcher on web/ copies HTML and CSS across.
 *   4. a static server on dist/ that sends no-cache headers and injects a
 *      small reload listener into every HTML response.
 *
 * The no-cache headers are not a nicety. A browser will happily hold on to
 * a cached ES module across a rebuild, so you edit a file, reload, and see
 * the old behaviour -- which looks exactly like a bug in your change. The
 * injected script is added at response time only, so the files on disk in
 * dist/ stay identical to what `npm run build` produces and nothing
 * development-only can reach a deployment.
 */

import { spawn } from 'node:child_process';
import { createServer, type ServerResponse } from 'node:http';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  watch,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { renderDataModule } from './build-data.ts';

const PORT = Number(process.env.PORT ?? 8713);
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = join(ROOT, 'dist');
const WEB = join(ROOT, 'web');
const DATA = join(ROOT, 'data');
const GENERATED = join(ROOT, 'src', 'generated', 'data.ts');

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/** Injected into HTML responses; never written to disk. */
const RELOAD_SCRIPT = `
<script>
  // Development only, injected by scripts/dev.ts.
  (() => {
    let source;
    const connect = () => {
      source = new EventSource('/__reload');
      source.onmessage = () => window.location.reload();
      source.onerror = () => {
        source.close();
        // The server is probably restarting; try again shortly.
        setTimeout(connect, 500);
      };
    };
    connect();
  })();
</script>
`;

const clients = new Set<ServerResponse>();
let reloadTimer: NodeJS.Timeout | null = null;

function scheduleReload(reason: string): void {
  if (reloadTimer !== null) clearTimeout(reloadTimer);
  // Debounced: tsc writes a dozen files per rebuild and we want one reload.
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    if (clients.size === 0) return;
    log(`reload (${reason}) \u2192 ${clients.size} tab${clients.size === 1 ? '' : 's'}`);
    for (const client of clients) client.write('data: reload\n\n');
  }, 120);
}

function log(message: string): void {
  const now = new Date().toTimeString().slice(0, 8);
  console.log(`  ${now}  ${message}`);
}

// --- Static server -------------------------------------------------------

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);

  if (url.pathname === '/__reload') {
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    response.write('retry: 500\n\n');
    clients.add(response);
    request.on('close', () => clients.delete(response));
    return;
  }

  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const target = resolve(DIST, `.${requested}`);

  // Keep the server inside dist/ even though it only listens on localhost.
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    response.writeHead(403).end('Outside the served directory.');
    return;
  }

  if (!existsSync(target) || statSync(target).isDirectory()) {
    response.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
    response.end(
      `<!DOCTYPE html><meta charset="utf-8"><title>404</title>` +
        `<pre>404  ${requested}\n\nServed from dist/. Pages available:\n` +
        readdirSync(DIST)
          .filter((name) => name.endsWith('.html'))
          .map((name) => `  /${name}`)
          .join('\n') +
        `</pre>${RELOAD_SCRIPT}`,
    );
    return;
  }

  const extension = extname(target);
  const headers: Record<string, string> = {
    'content-type': TYPES[extension] ?? 'application/octet-stream',
    // The whole point: a cached module across a rebuild looks exactly like
    // a bug in the change you just made.
    'cache-control': 'no-store, no-cache, must-revalidate',
  };

  if (extension === '.html') {
    const html = readFileSync(target, 'utf8');
    const injected = html.includes('</body>')
      ? html.replace('</body>', `${RELOAD_SCRIPT}</body>`)
      : html + RELOAD_SCRIPT;
    response.writeHead(200, headers).end(injected);
    return;
  }

  response.writeHead(200, headers).end(readFileSync(target));
});

// --- Watchers ------------------------------------------------------------

function copyWeb(): number {
  let copied = 0;
  // Recursive, because the fonts and the mark live in web/assets/.
  cpSync(WEB, DIST, {
    recursive: true,
    filter: (from) => {
      if (from.endsWith('.DS_Store')) return false;
      if (statSync(from).isFile()) copied += 1;
      return true;
    },
  });
  return copied;
}

function regenerateData(): boolean {
  const { source, hash } = renderDataModule();
  const current = existsSync(GENERATED) ? readFileSync(GENERATED, 'utf8') : '';
  if (current === source) return false;
  writeFileSync(GENERATED, source, 'utf8');
  log(`data bundle regenerated (hash ${hash})`);
  return true;
}

// --- Start ---------------------------------------------------------------
//
// Order matters here. An earlier version spawned tsc first and called
// listen() last, so a port clash killed the parent and left tsc writing
// into a dead pipe -- an EADDRINUSE stack trace immediately followed by an
// unrelated-looking EPIPE one, and an orphaned compiler still running. The
// server now claims the port before anything else is started, and nothing
// is spawned until it has.

console.log('\nculture-budget development server\n');

let tsc: ReturnType<typeof spawn> | null = null;
const watchers: { close(): void }[] = [];
let stopping = false;

function shutdown(code = 0): void {
  if (stopping) return;
  stopping = true;
  for (const client of clients) client.end();
  for (const watcher of watchers) {
    try {
      watcher.close();
    } catch {
      // Already closed; nothing to do.
    }
  }
  // Kill the compiler before this process goes away, or it is left writing
  // into a pipe with no reader and dies with EPIPE.
  tsc?.kill('SIGTERM');
  tsc = null;
  server.close(() => process.exit(code));
  setTimeout(() => process.exit(code), 500).unref();
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `\n  Port ${PORT} is already in use, so the server did not start.\n\n` +
        `  Another copy of this dev server is the usual cause. Find it:\n` +
        `      lsof -nP -iTCP:${PORT} -sTCP:LISTEN\n` +
        `  then stop it, or run on another port (the one below is only a\n` +
        `  suggestion, and may be busy too):\n` +
        `      PORT=${PORT + 1} npm run dev\n`,
    );
  } else {
    console.error(`\n  The server failed to start: ${error.message}\n`);
  }
  shutdown(1);
});

server.listen(PORT, () => {
  // The port is ours. Safe to do the work and spawn the compiler.
  try {
    regenerateData();
    log(`${copyWeb()} static files copied`);
  } catch (error) {
    console.error(
      `\n  Could not prepare dist/: ` +
        `${error instanceof Error ? error.message : String(error)}\n`,
    );
    shutdown(1);
    return;
  }

  tsc = spawn(
    process.execPath,
    [
      join(ROOT, 'node_modules', 'typescript', 'lib', 'tsc.js'),
      '--project',
      join(ROOT, 'tsconfig.build.json'),
      '--watch',
      '--preserveWatchOutput',
      '--pretty',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] },
  );

  tsc.on('error', (error) => {
    console.error(`\n  Could not start tsc: ${error.message}\n`);
    shutdown(1);
  });

  tsc.on('exit', (code) => {
    if (stopping) return;
    console.error(`\n  tsc exited unexpectedly (code ${code}).\n`);
    shutdown(1);
  });

  tsc.stdout?.setEncoding('utf8');
  tsc.stdout?.on('data', (chunk: string) => {
    const text = chunk.trim();
    if (text === '') return;
    // Writing to a closed stdout throws; during shutdown that is expected.
    if (process.stdout.writable) {
      process.stdout.write(
        text
          .split('\n')
          .map((line) => `  tsc  ${line}`)
          .join('\n') + '\n',
      );
    }
    // Only reload when a compile finished cleanly, so a type error leaves
    // the last good build on screen instead of silently serving a stale one.
    if (/Found 0 errors/.test(text)) scheduleReload('tsc');
  });

  watchers.push(
    watch(WEB, { persistent: true, recursive: true }, (_event, filename) => {
      if (filename === null || filename.endsWith('.DS_Store')) return;
      const from = join(WEB, filename);
      // The whole body is guarded. A watch callback that throws takes the
      // process down with it, and the things that throw here are ordinary:
      // an editor writing atomically leaves the source missing for an
      // instant, and `cpSync` with `recursive` refuses a destination file
      // that already exists, which is every save after the first. The
      // server used to die on an ordinary edit, mid-session, for that.
      try {
        if (!existsSync(from) || !statSync(from).isFile()) return;
        const to = join(DIST, filename);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
        log(`copied web/${filename}`);
        scheduleReload(`web/${filename}`);
      } catch (error) {
        log(
          `could not copy web/${filename}: ` +
            `${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }),
  );

  watchers.push(
    watch(DATA, { persistent: true }, (_event, filename) => {
      if (filename === null || !filename.endsWith('.json')) return;
      try {
        // tsc --watch sees the regenerated module and rebuilds, which
        // triggers the reload; nothing to do here beyond writing it.
        if (!regenerateData()) log(`data/${filename} saved, bundle unchanged`);
      } catch (error) {
        log(
          `data/${filename} is not valid JSON yet: ` +
            `${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }),
  );

  console.log(
    `\n  Serving dist/ at http://localhost:${PORT}/\n` +
      `  Watching src/, web/ and data/. Edit and the page reloads.\n` +
      `  Ctrl-C to stop.\n`,
  );
});

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
// Backstop: never leave the compiler behind, however this process ends.
process.on('exit', () => tsc?.kill('SIGTERM'));
