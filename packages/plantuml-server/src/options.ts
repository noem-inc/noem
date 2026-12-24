import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const DEFAULT_PORT = 4321;
export const DEFAULT_HOST = '127.0.0.1';

export interface ServerOptions {
  /** Absolute, symlink-resolved diagrams directory. */
  rootDir: string;
  /** 0 = pick a random free port. */
  port: number;
  /** Interface to bind (`127.0.0.1`, `::1`, `0.0.0.0`, a LAN address...). */
  host: string;
  /** Extra Host header values to accept (besides localhost names). */
  allowedHosts: string[];
  /** Refuse every change to the files. */
  readOnly: boolean;
  /** Open the UI in the default browser once listening. */
  open: boolean;
}

export type CliCommand =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'serve'; options: ServerOptions };

/** Bad command line: message is shown with a hint to run --help. */
export class UsageError extends Error {
  override name = 'UsageError';
}

export const HELP = `Usage: noem-plantuml --root-dir <dir> [options]

Serve a local PlantUML workbench for every diagram under <dir>.

Options:
  -r, --root-dir <dir>       Diagrams directory (required; searched recursively)
  -p, --port <n>             Port to listen on (default: ${DEFAULT_PORT}; 0 = random free port)
      --host <addr>          Interface to bind (default: ${DEFAULT_HOST}).
                             Use 0.0.0.0 to listen on all interfaces (see below)
      --allowed-host <name>  Extra hostname the server answers to, e.g. a LAN
                             name or IP (repeatable)
      --read-only            View only: no saving, creating, renaming or deleting
  -o, --open                 Open the UI in your browser
  -h, --help                 Show this help
  -v, --version              Show the version

Security: by default only this machine can connect. Listening on another
interface exposes your diagrams (read and write, or only read with
--read-only) to that network; requests are still only answered for localhost
names and --allowed-host values.

Example:
  noem-plantuml --root-dir "$HOME/diagrams" --open
`;

/** `~` / `~/x` (unexpanded by the shell when quoted) -> home directory. */
function expandHome(path: string): string {
  if (path === '~') {
    return homedir();
  }
  if (path.startsWith('~/')) {
    return resolve(homedir(), path.slice(2));
  }
  return path;
}

function parsePort(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new UsageError(`--port must be a number, got "${value}".`);
  }
  const port = Number(value);
  if (port > 65535) {
    throw new UsageError(`--port must be between 0 and 65535, got ${port}.`);
  }
  return port;
}

/** Hostname as it appears in a Host header: lowercase, no port, IPv6 bare. */
export function normalizeHostname(value: string): string {
  let host = value.trim().toLowerCase();
  if (host.startsWith('[')) {
    host = host.slice(1, host.indexOf(']'));
  } else if (host.split(':').length === 2) {
    host = host.slice(0, host.indexOf(':'));
  }
  return host;
}

async function resolveRootDir(value: string, cwd: string): Promise<string> {
  const path = resolve(cwd, expandHome(value));
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    throw new UsageError(`--root-dir "${path}" does not exist.`);
  }
  if (!(await stat(real)).isDirectory()) {
    throw new UsageError(`--root-dir "${path}" is not a directory.`);
  }
  return real;
}

/**
 * Parses `process.argv.slice(2)`. Accepts `--flag value` and `--flag=value`.
 * Throws UsageError for anything invalid; never exits the process.
 */
export async function parseCli(
  argv: readonly string[],
  cwd = process.cwd(),
): Promise<CliCommand> {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    // parseArgs messages are already user-facing ("Unknown option '--x'...").
    throw new UsageError((error as Error).message);
  }
  const { values } = parsed;

  if (values.help) {
    return { kind: 'help' };
  }
  if (values.version) {
    return { kind: 'version' };
  }
  if (!values['root-dir']) {
    throw new UsageError('--root-dir is required.');
  }
  const host = values.host.trim();
  if (!host) {
    throw new UsageError('--host must not be empty.');
  }

  return {
    kind: 'serve',
    options: {
      rootDir: await resolveRootDir(values['root-dir'], cwd),
      port: parsePort(values.port),
      host,
      allowedHosts: [
        ...new Set((values['allowed-host'] ?? []).map(normalizeHostname)),
      ].filter(Boolean),
      readOnly: values['read-only'],
      open: values.open,
    },
  };
}

function parse(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      'root-dir': { type: 'string', short: 'r' },
      port: { type: 'string', short: 'p', default: String(DEFAULT_PORT) },
      host: { type: 'string', default: DEFAULT_HOST },
      'allowed-host': { type: 'string', multiple: true },
      'read-only': { type: 'boolean', default: false },
      open: { type: 'boolean', short: 'o', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });
}
