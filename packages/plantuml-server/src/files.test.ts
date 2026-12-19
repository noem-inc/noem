import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_FILE_BYTES, readRegularFile } from './files.js';

const posix = process.platform !== 'win32';

let dir: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'noem-files-')));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('readRegularFile', () => {
  it('reads a file with its stats from one handle', async () => {
    await writeFile(join(dir, 'a.puml'), 'hello');
    const opened = await readRegularFile(join(dir, 'a.puml'));
    expect(opened.kind).toBe('file');
    if (opened.kind === 'file') {
      expect(opened.bytes.toString()).toBe('hello');
      expect(opened.info.size).toBe(5);
    }
  });

  it('reports a file over the limit without reading it', async () => {
    await writeFile(join(dir, 'big.puml'), Buffer.alloc(MAX_FILE_BYTES + 1));
    expect((await readRegularFile(join(dir, 'big.puml'))).kind).toBe(
      'too-large',
    );
  });

  it.skipIf(!posix)('reports a directory as not a file', async () => {
    expect((await readRegularFile(dir)).kind).toBe('not-file');
  });

  it.skipIf(!posix)('does not hang on a named pipe', async () => {
    const fifo = join(dir, 'pipe.puml');
    execFileSync('mkfifo', [fifo]);
    expect((await readRegularFile(fifo)).kind).toBe('not-file');
  });

  it.skipIf(!posix)('refuses a symlink as the last path segment', async () => {
    await writeFile(join(dir, 'real.puml'), 'x');
    await symlink(join(dir, 'real.puml'), join(dir, 'link.puml'));
    await expect(readRegularFile(join(dir, 'link.puml'))).rejects.toMatchObject(
      { code: 'ELOOP' },
    );
  });
});
