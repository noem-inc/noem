import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PathError, resolveInRoot, toRootRelative } from './paths.js';

let base: string;
let root: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-paths-')));
  root = join(base, 'root');
  await mkdir(join(root, 'sub'), { recursive: true });
  await mkdir(join(base, 'outside'));
  await writeFile(join(root, 'sub', 'a.puml'), 'a');
  await writeFile(join(base, 'outside', 'secret.puml'), 's');
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

async function reason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    if (error instanceof PathError) {
      return error.reason;
    }
    throw error;
  }
}

describe('resolveInRoot', () => {
  it('resolves existing files to their real path', async () => {
    expect(await resolveInRoot(root, 'sub/a.puml')).toBe(
      join(root, 'sub', 'a.puml'),
    );
  });

  it.each([
    ['../outside/secret.puml'],
    ['sub/../../outside/secret.puml'],
    ['..'],
    ['/etc/passwd'],
    ['C:/Windows'],
    ['c:x'],
    ['sub\\a.puml'],
    ['a\0.puml'],
  ])('rejects %j as invalid', async (path) => {
    expect(await reason(resolveInRoot(root, path))).toBe('invalid');
  });

  it('reports missing files (and paths through a file) as not-found', async () => {
    expect(await reason(resolveInRoot(root, 'nope.puml'))).toBe('not-found');
    expect(await reason(resolveInRoot(root, 'sub/a.puml/x'))).toBe('not-found');
  });

  it('allows paths about to be created when mustExist is false', async () => {
    expect(
      await resolveInRoot(root, 'new/deeper/x.puml', { mustExist: false }),
    ).toBe(join(root, 'new', 'deeper', 'x.puml'));
  });

  it('rejects symlinks whose real path leaves the root', async () => {
    await symlink(join(base, 'outside'), join(root, 'out'));
    await symlink(join(base, 'outside', 'secret.puml'), join(root, 'f.puml'));
    expect(await reason(resolveInRoot(root, 'out/secret.puml'))).toBe(
      'outside',
    );
    expect(await reason(resolveInRoot(root, 'f.puml'))).toBe('outside');
    // Not-yet-existing file under a link that leaves the root.
    expect(
      await reason(resolveInRoot(root, 'out/new.puml', { mustExist: false })),
    ).toBe('outside');
  });

  it('accepts symlinks that stay inside', async () => {
    await symlink(join(root, 'sub'), join(root, 'alias'));
    expect(await resolveInRoot(root, 'alias/a.puml')).toBe(
      join(root, 'sub', 'a.puml'),
    );
  });
});

describe('toRootRelative', () => {
  it('uses "/" separators', () => {
    expect(toRootRelative(root, join(root, 'a', 'b.puml'))).toBe('a/b.puml');
    expect(toRootRelative(root, root)).toBe('');
  });
});
