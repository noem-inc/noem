import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { createAdaptorServer } from '@hono/node-server';

import { createApp } from './app.js';
import { createEventHub } from './events.js';
import type { ServerOptions } from './options.js';
import { createRootWatcher } from './watch.js';

export interface RunningServer {
  /** Base URL the UI is reachable at (loopback name when bound to all). */
  url: string;
  port: number;
  close(): Promise<void>;
}

export interface StartOptions extends ServerOptions {
  uiDir: string;
  version: string;
  /** Non-fatal problems after start-up (e.g. file watching failed). */
  onWarning?: (message: string) => void;
}

/** Thrown for start-up problems worth a one-line message (no stack). */
export class StartError extends Error {
  override name = 'StartError';
}

function urlHost(host: string): string {
  if (host === '0.0.0.0' || host === '::') {
    return 'localhost';
  }
  return host.includes(':') ? `[${host}]` : host;
}

/** Creates the app and listens; resolves once the port is bound. */
export async function startServer(
  options: StartOptions,
): Promise<RunningServer> {
  // `pnpm dev` serves the UI from Vite (which proxies /api here), so a
  // missing build is fine there.
  const devMode = process.env.NOEM_PLANTUML_DEV === '1';
  if (!devMode && !existsSync(join(options.uiDir, 'index.html'))) {
    throw new StartError(
      `UI build not found in ${options.uiDir}. Run "pnpm build" in packages/plantuml-server first.`,
    );
  }
  const watcher = createRootWatcher(options.rootDir, {
    onWarning: options.onWarning,
  });
  const events = createEventHub(watcher);
  const app = createApp({
    ...options,
    uiDir: devMode ? null : options.uiDir,
    events,
  });
  const server = createAdaptorServer({ fetch: app.fetch });

  await new Promise<void>((resolve, reject) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (error.code === 'EADDRINUSE') {
        reject(
          new StartError(
            `Port ${options.port} is already in use. Pick another with --port, or --port 0 for a random free port.`,
          ),
        );
      } else if (error.code === 'EADDRNOTAVAIL' || error.code === 'ENOTFOUND') {
        reject(
          new StartError(
            `Cannot listen on --host ${options.host}: ${error.code}.`,
          ),
        );
      } else {
        reject(error);
      }
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(options.port, options.host);
  });

  const { port } = server.address() as AddressInfo;
  return {
    url: `http://${urlHost(options.host)}:${port}/`,
    port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        // Open event streams would otherwise keep close() waiting.
        events.close();
        watcher.close();
        server.close((error) => (error ? reject(error) : resolve()));
        // Keep-alive sockets would otherwise hold close() open.
        if ('closeAllConnections' in server) {
          server.closeAllConnections();
        }
      }),
  };
}
