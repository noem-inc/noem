// Dev loop: the CLI server (rebuilt and restarted on change, API only) plus
// the Vite dev server (UI with HMR, proxying /api to the CLI server).
//
//   pnpm dev                          # diagrams from ./examples
//   pnpm dev -- --root-dir ~/diagrams # any folder
//
// Extra arguments are passed to the CLI (e.g. --port; the Vite proxy follows
// NOEM_PLANTUML_API, default http://127.0.0.1:4321).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const pkg = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2).filter((arg) => arg !== '--');
if (!args.some((arg) => arg === '-r' || arg.startsWith('--root-dir'))) {
  args.push('--root-dir', 'examples');
}
// tsup runs --onSuccess through a shell: quote every argument.
const quoted = args.map((arg) => `'${arg.replaceAll("'", `'\\''`)}'`).join(' ');

// Each child gets its own process group (detached) so stopping kills the
// whole tree: pnpm/tsup wrappers do not forward signals to their children
// (Vite, the restarted CLI server).
const run = (command: string, commandArgs: string[], env = process.env) =>
  spawn(command, commandArgs, {
    cwd: pkg,
    stdio: 'inherit',
    env,
    detached: true,
  });

const children = [
  run(
    'pnpm',
    [
      'exec',
      'tsup',
      '--watch',
      'src',
      '--onSuccess',
      `node dist/cli.js ${quoted}`,
    ],
    { ...process.env, NOEM_PLANTUML_DEV: '1' },
  ),
  run('pnpm', ['run', 'dev:ui']),
];

let exiting = false;
const stop = (code: number) => {
  if (exiting) {
    return;
  }
  exiting = true;
  for (const child of children) {
    if (child.pid !== undefined) {
      try {
        process.kill(-child.pid, 'SIGTERM'); // the whole group
      } catch {
        // Already gone.
      }
    }
  }
  process.exitCode = code;
};
for (const child of children) {
  child.on('exit', (code) => stop(code ?? 0));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
process.on('exit', () => stop(0));
