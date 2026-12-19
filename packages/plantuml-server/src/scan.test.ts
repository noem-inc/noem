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

import { isDiagramPath, scanRoot } from './scan.js';

let base: string;
let root: string;

async function touch(path: string, content = 'x'): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, content);
}

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-scan-')));
  root = join(base, 'root');
  await mkdir(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const paths = async (options?: Parameters<typeof scanRoot>[1]) =>
  (await scanRoot(root, options)).diagrams.map((d) => d.path).sort();

describe('isDiagramPath', () => {
  it('knows the PlantUML extensions, case-insensitively', () => {
    for (const path of [
      'a.puml',
      'a.PUML',
      'a.plantuml',
      'a.pu',
      'a.iuml',
      'a.wsd',
    ]) {
      expect(isDiagramPath(path)).toBe(true);
    }
    for (const path of ['a.txt', 'a.puml.bak', 'puml', 'a.md']) {
      expect(isDiagramPath(path)).toBe(false);
    }
  });
});

describe('scanRoot', () => {
  it('lists diagrams recursively with name, dir, ext and kind', async () => {
    await touch(join(root, 'seq.puml'));
    await touch(join(root, 'a', 'b', 'deep.plantuml'));
    await touch(join(root, 'shared', 'style.iuml'));
    await touch(join(root, 'notes.txt'));
    const result = await scanRoot(root);
    expect(result.truncated).toBe(false);
    expect(result.folders.sort()).toEqual(['', 'a', 'a/b', 'shared']);
    const byPath = Object.fromEntries(result.diagrams.map((d) => [d.path, d]));
    expect(Object.keys(byPath).sort()).toEqual([
      'a/b/deep.plantuml',
      'seq.puml',
      'shared/style.iuml',
    ]);
    expect(byPath['a/b/deep.plantuml']).toMatchObject({
      name: 'deep',
      dir: 'a/b',
      ext: '.plantuml',
      kind: 'diagram',
    });
    expect(byPath['shared/style.iuml']?.kind).toBe('include');
  });

  it('skips dot entries and node_modules', async () => {
    await touch(join(root, '.hidden.puml'));
    await touch(join(root, '.git', 'x.puml'));
    await touch(join(root, 'node_modules', 'pkg', 'y.puml'));
    await touch(join(root, 'ok.puml'));
    expect(await paths()).toEqual(['ok.puml']);
  });

  it('follows symlinks inside the root once, under the real name', async () => {
    await touch(join(root, 'real', 'a.puml'));
    await symlink(join(root, 'real'), join(root, 'alias'));
    await symlink(join(root, 'real', 'a.puml'), join(root, 'link.puml'));
    expect(await paths()).toEqual(['link.puml', 'real/a.puml']);
  });

  it('ignores symlinks that leave the root and survives loops', async () => {
    await touch(join(base, 'outside', 'secret.puml'));
    await symlink(join(base, 'outside'), join(root, 'out'));
    await mkdir(join(root, 'loop'));
    await symlink(root, join(root, 'loop', 'back'));
    await symlink(join(root, 'nowhere'), join(root, 'broken.puml'));
    await touch(join(root, 'ok.puml'));
    expect(await paths()).toEqual(['ok.puml']);
  });

  it('stops at maxFiles and maxDepth, reporting truncation', async () => {
    for (let i = 0; i < 5; i++) {
      await touch(join(root, `f${i}.puml`));
    }
    const capped = await scanRoot(root, { maxFiles: 3 });
    expect(capped.diagrams).toHaveLength(3);
    expect(capped.truncated).toBe(true);

    await touch(join(root, 'a', 'b', 'c', 'deep.puml'));
    expect(await paths({ maxDepth: 2 })).not.toContain('a/b/c/deep.puml');
    expect(await paths({ maxDepth: 3 })).toContain('a/b/c/deep.puml');
  });
});
