#!/usr/bin/env node
import { HELP, parseCli, UsageError } from './options.js';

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
    case 'serve':
      // Phase 3b: start the Hono server.
      process.stdout.write(
        `${JSON.stringify(command.options, null, 2)}\n(server not implemented yet)\n`,
      );
      return 0;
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
