#!/usr/bin/env node
import { fileURLToPath } from 'node:url';

import {
  bold,
  cyan,
  dim,
  handleShutdown,
  localUrl,
  networkUrls,
  openBrowser,
  yellow,
} from './lifecycle.js';
import { HELP, parseCli, type ServerOptions, UsageError } from './options.js';
import { type RunningServer, StartError, startServer } from './server.js';

declare const __VERSION__: string;

function printBanner(options: ServerOptions, server: RunningServer): void {
  const out = process.stdout;
  const local = localUrl(options.host, server.port);
  const network = networkUrls(options.host, server.port);
  const row = (label: string, value: string) =>
    `  ${dim(out, label.padEnd(9))} ${value}\n`;

  let text = `\n  ${bold(out, 'noem-plantuml')} ${dim(out, __VERSION__)}\n\n`;
  text += row('Diagrams', options.rootDir);
  if (options.readOnly) {
    text += row('Mode', 'read-only');
  }
  if (local) {
    text += row('Local', cyan(out, local));
  }
  for (const [i, url] of network.entries()) {
    text += row(i === 0 ? 'Network' : '', cyan(out, url));
  }
  if (!local && network.length === 0) {
    text += row('Open', cyan(out, server.url));
  }
  out.write(`${text}\n  ${dim(out, 'Press Ctrl+C to stop.')}\n\n`);

  if (network.length > 0) {
    const err = process.stderr;
    err.write(
      `${yellow(err, `  Warning: listening on ${options.host}.`)} Anyone who can reach this machine\n` +
        `  on the network can ${options.readOnly ? 'read' : 'read and change'} the files in ${options.rootDir}\n` +
        `  (there is no authentication). Omit --host to stay on 127.0.0.1.\n\n`,
    );
  }
}

async function main(): Promise<number> {
  let command: Awaited<ReturnType<typeof parseCli>>;
  try {
    command = await parseCli(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(
        `noem-plantuml: ${error.message}\nRun "noem-plantuml --help" for usage.\n`,
      );
      return 2;
    }
    throw error;
  }

  switch (command.kind) {
    case 'help':
      process.stdout.write(HELP);
      return 0;
    case 'version':
      process.stdout.write(`${__VERSION__}\n`);
      return 0;
    case 'serve': {
      // dist/cli.js -> dist/ui (the Vite build sits next to the CLI bundle).
      const uiDir = fileURLToPath(new URL('./ui/', import.meta.url));
      try {
        const server = await startServer({
          ...command.options,
          uiDir,
          version: __VERSION__,
          onWarning: (message) => {
            const err = process.stderr;
            err.write(`${yellow(err, '  Warning:')} ${message}\n`);
          },
        });
        handleShutdown(server.close);
        printBanner(command.options, server);
        if (command.options.open) {
          const url = localUrl(command.options.host, server.port) ?? server.url;
          await openBrowser(url).catch(() => {
            process.stderr.write(
              `Could not open a browser; open ${url} manually.\n`,
            );
          });
        }
      } catch (error) {
        if (error instanceof StartError) {
          process.stderr.write(`noem-plantuml: ${error.message}\n`);
          return 1;
        }
        throw error;
      }
      return 0;
    }
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(
      `noem-plantuml: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  },
);
