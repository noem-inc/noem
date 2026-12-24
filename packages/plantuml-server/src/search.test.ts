import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { searchFiles } from './search.js';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-search-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function write(path: string, content: string | Uint8Array) {
  await mkdir(join(root, path, '..'), { recursive: true });
  await writeFile(join(root, path), content);
}

describe('searchFiles', () => {
  it('finds text in any case, with line numbers and positions', async () => {
    await write('a.puml', '@startuml\r\n  Shop -> PaymentService : pay\r\n');
    await write('sub/b.iuml', 'nothing here');
    expect(await searchFiles(root, ' paymentservice ')).toEqual({
      files: [
        {
          path: 'a.puml',
          total: 1,
          matches: [
            {
              line: 2,
              text: 'Shop -> PaymentService : pay',
              start: 8,
              length: 14,
            },
          ],
        },
      ],
      truncated: false,
    });
  });

  it('takes the query literally', async () => {
    await write('a.puml', 'call(x) [a-z] $v / {b}\ncallx a-z');
    for (const query of ['call(x)', '[a-z]', '$v / {b}']) {
      const { files } = await searchFiles(root, query);
      expect(files[0]?.matches.map((m) => m.line)).toEqual([1]);
    }
    expect((await searchFiles(root, 'c.ll')).files).toEqual([]);
  });

  it('cuts long lines around the match', async () => {
    await write('a.puml', `${'x'.repeat(500)}needle${'y'.repeat(500)}`);
    const match = (await searchFiles(root, 'needle')).files[0]?.matches[0];
    expect(match?.text.length).toBeLessThan(200);
    expect(match?.text.slice(match.start, match.start + match.length)).toBe(
      'needle',
    );
  });

  it('limits matches per file and files', async () => {
    for (const name of ['a', 'b', 'c']) {
      await write(`${name}.puml`, 'hit\nhit\nhit\n');
    }
    const limited = await searchFiles(root, 'hit', {
      maxFiles: 2,
      maxPerFile: 1,
    });
    expect(limited.truncated).toBe(true);
    expect(
      limited.files.map((f) => [f.path, f.matches.length, f.total]),
    ).toEqual([
      ['a.puml', 1, 3],
      ['b.puml', 1, 3],
    ]);
    expect((await searchFiles(root, 'hit', { maxFiles: 3 })).truncated).toBe(
      false,
    );
  });

  it('skips unreadable files, unlisted files and too short queries', async () => {
    await write('bad.puml', new Uint8Array([0xff, 0xfe, 0x68, 0x69, 0x74]));
    await write('.hidden/a.puml', 'hit');
    await write('a.txt', 'hit');
    await write('ok.puml', 'hit');
    const { files } = await searchFiles(root, 'hit');
    expect(files.map((f) => f.path)).toEqual(['ok.puml']);
    expect((await searchFiles(root, 'h')).files).toEqual([]);
  });

  it('stops when aborted', async () => {
    await write('a.puml', 'hit');
    const signal = AbortSignal.abort();
    expect((await searchFiles(root, 'hit', { signal })).files).toEqual([]);
  });
});
