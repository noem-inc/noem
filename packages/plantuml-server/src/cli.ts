#!/usr/bin/env node
import { fileURLToPath } from 'node:url';

import { HELP, parseCli, UsageError } from './options.js';
import { StartError, startServer } from './server.js';

declare const __VERSION__: string;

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
        });
        // Phase 3d: banner, non-loopback warning, graceful shutdown, --open.
        process.stdout.write(
          `noem-plantuml ${__VERSION__}\n  Diagrams: ${command.options.rootDir}\n  Open:     ${server.url}\n`,
        );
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
