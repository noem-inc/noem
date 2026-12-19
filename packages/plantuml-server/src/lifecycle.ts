import { spawn } from 'node:child_process';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

// --- Output ------------------------------------------------------------------

const useColor = (stream: NodeJS.WriteStream) =>
  stream.isTTY === true && !process.env.NO_COLOR;

const paint =
  (open: number, close: number) =>
  (stream: NodeJS.WriteStream, text: string): string =>
    useColor(stream) ? `\u001b[${open}m${text}\u001b[${close}m` : text;

export const bold = paint(1, 22);
export const dim = paint(2, 22);
export const cyan = paint(36, 39);
export const yellow = paint(33, 39);

// --- Addresses ---------------------------------------------------------------

/** True when only this machine can reach the bound address. */
export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === 'localhost' || h === '::1' || (isIP(h) === 4 && h.startsWith('127.'))
  );
}

const isWildcard = (host: string) => host === '0.0.0.0' || host === '::';

function formatUrl(host: string, port: number): string {
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}/`;
}

/**
 * URLs other machines can use. For a wildcard bind: every external address
 * of this machine (IPv4; plus IPv6 when bound to `::`, minus link-local,
 * which needs a zone id). For a specific address: just that one.
 */
export function networkUrls(host: string, port: number): string[] {
  if (isLoopbackHost(host)) {
    return [];
  }
  if (!isWildcard(host)) {
    return [formatUrl(host, port)];
  }
  const urls: string[] = [];
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.internal) {
        continue;
      }
      if (address.family === 'IPv4') {
        urls.push(formatUrl(address.address, port));
      } else if (host === '::' && !address.address.startsWith('fe80')) {
        urls.push(formatUrl(address.address, port));
      }
    }
  }
  return urls;
}

/** URL to show as "Local" (and to open): loopback when it is bound. */
export function localUrl(host: string, port: number): string | null {
  if (isWildcard(host) || host === 'localhost') {
    return formatUrl('localhost', port);
  }
  return isLoopbackHost(host) ? formatUrl(host, port) : null;
}

// --- Browser -----------------------------------------------------------------

/**
 * Opens `url` in the default browser without a shell. `BROWSER` overrides
 * the command (`BROWSER=none` disables), like other dev servers.
 */
export function openBrowser(url: string): Promise<void> {
  const override = process.env.BROWSER;
  if (override === 'none') {
    return Promise.resolve();
  }
  const [command, args]: [string, string[]] = override
    ? [override, [url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? // `start` is a cmd builtin; "" is the window title argument.
          ['cmd', ['/c', 'start', '""', url]]
        : ['xdg-open', [url]];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

// --- Shutdown ----------------------------------------------------------------

/**
 * First Ctrl+C (or SIGTERM): run `close` and exit 0, forcing exit after
 * `timeoutMs`. A second Ctrl+C exits immediately.
 */
export function handleShutdown(
  close: () => Promise<void>,
  { timeoutMs = 3000 }: { timeoutMs?: number } = {},
): void {
  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    if (stopping) {
      process.stderr.write('\nForced exit.\n');
      process.exit(130);
    }
    stopping = true;
    // ^C is echoed by the terminal; start on a fresh line.
    process.stderr.write(`${signal === 'SIGINT' ? '\n' : ''}Stopping…\n`);
    const force = setTimeout(() => {
      process.stderr.write('Shutdown timed out; forcing exit.\n');
      process.exit(1);
    }, timeoutMs);
    force.unref();
    close().then(
      () => process.exit(0),
      (error: unknown) => {
        process.stderr.write(`Error while stopping: ${String(error)}\n`);
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
