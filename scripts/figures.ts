/**
 * Runs figures/build.py with a Python that can actually draw.
 *
 * Why this exists: the npm script used to call `python3` directly, and on
 * the machine this project was written on that interpreter has no
 * matplotlib. The drawings only ever built because the author happened to
 * know which other interpreter to reach for. Anyone cloning the repository
 * and following the README got a traceback instead of a figure, and the
 * README was wrong without saying anything false, which is the worst kind
 * of wrong.
 *
 * So the interpreter is resolved rather than assumed. Four candidates in
 * order of how deliberate they are: an explicit PYTHON, a virtual
 * environment in the project, then the two usual names on PATH. Each is
 * tried by importing what the drawings actually need, because an
 * interpreter that exists and an interpreter that can draw are different
 * questions and only the second one matters here.
 *
 * If none can, the failure says what to run. A build tool that knows
 * exactly what is wrong should not make you search for it.
 */

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** What figures/build.py imports, directly or through its modules. */
const NEEDED = ['matplotlib', 'numpy', 'PIL'];

function canDraw(interpreter: string): boolean {
  const probe = spawnSync(interpreter, ['-c', `import ${NEEDED.join(', ')}`], {
    stdio: 'ignore',
  });
  return probe.status === 0;
}

const candidates = [
  process.env.PYTHON,
  `${root}.venv/bin/python`,
  'python3',
  'python',
].filter((name): name is string => name !== undefined && name !== '');

const interpreter = candidates.find(canDraw);

if (interpreter === undefined) {
  console.error(
    `No Python on this machine can draw the figures. They need ` +
      `${NEEDED.join(', ')}, and none of the interpreters tried has all ` +
      `three:\n` +
      candidates.map((name) => `  ${name}`).join('\n') +
      `\n\nThe shortest way to one that can, from the project root:\n\n` +
      `  python3 -m venv .venv\n` +
      `  .venv/bin/pip install -r figures/requirements.txt\n` +
      `  npm run figures\n\n` +
      `The virtual environment is ignored by git and will be found ` +
      `automatically next time. To use an interpreter you already have ` +
      `instead, set PYTHON to it.`,
  );
  process.exit(1);
}

const build = spawnSync(interpreter, [`${root}figures/build.py`], {
  stdio: 'inherit',
  cwd: `${root}figures`,
});

process.exit(build.status ?? 1);
