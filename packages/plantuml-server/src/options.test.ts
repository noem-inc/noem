import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  normalizeHostname,
  parseCli,
  UsageError,
} from './options.js';

let dir: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-cli-')));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const serve = async (argv: string[]) => {
  const command = await parseCli(argv, dir);
  if (command.kind !== 'serve') {
    throw new Error(`expected serve, got ${command.kind}`);
  }
  return command.options;
};

describe('parseCli', () => {
  it('help and version', async () => {
    expect(await parseCli(['--help'])).toEqual({ kind: 'help' });
    expect(await parseCli(['-v'])).toEqual({ kind: 'version' });
  });

  it('defaults', async () => {
    expect(await serve(['--root-dir', '.'])).toEqual({
      rootDir: dir,
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      allowedHosts: [],
      readOnly: false,
      open: false,
    });
  });

  it('--read-only', async () => {
    const options = await serve(['--root-dir', '.', '--read-only']);
    expect(options.readOnly).toBe(true);
  });

  it('accepts --flag=value, short flags and repeated hosts', async () => {
    const options = await serve([
      `--root-dir=${dir}`,
      '-p',
      '0',
      '--host',
      '0.0.0.0',
      '--allowed-host',
      'Mac.Local:4321',
      '--allowed-host=mac.local',
      '-o',
    ]);
    expect(options).toMatchObject({
      port: 0,
      host: '0.0.0.0',
      allowedHosts: ['mac.local'],
      open: true,
    });
  });

  it('expands ~ in a quoted root dir', async () => {
    const options = await serve(['--root-dir', '~']);
    expect(options.rootDir).toBe(await realpath(homedir()));
  });

  it.each([
    [[], '--root-dir is required'],
    [['-r', 'missing-dir'], 'does not exist'],
    [['-r', '.', '--port', 'abc'], '--port must be a number'],
    [['-r', '.', '--port', '70000'], 'between 0 and 65535'],
    [['-r', '.', '--host', ' '], '--host must not be empty'],
    [['-r', '.', '--nope'], 'Unknown option'],
    [['-r', '.', 'extra'], 'positional'],
  ])('%j -> UsageError', async (argv, message) => {
    const error = await parseCli(argv, dir).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UsageError);
    expect((error as Error).message).toContain(message);
  });

  it('rejects a root dir that is a file', async () => {
    await writeFile(join(dir, 'file'), '');
    await expect(parseCli(['-r', 'file'], dir)).rejects.toThrow(
      'is not a directory',
    );
  });
});

describe('normalizeHostname', () => {
  it.each([
    ['LocalHost:4321', 'localhost'],
    ['[::1]:80', '::1'],
    ['[::1]', '::1'],
    ['::1', '::1'],
    [' mac.local ', 'mac.local'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeHostname(input)).toBe(expected);
  });
});
