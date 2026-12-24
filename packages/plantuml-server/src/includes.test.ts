import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { includeGraphReader, parseIncludes } from './includes.js';

describe('parseIncludes', () => {
  const paths = (text: string) =>
    parseIncludes(text).includes.map(({ path }) => path);

  it('reads every local form, without selectors and comments', () => {
    expect(
      paths(
        [
          '!include a.puml',
          '  !include_once b/c d.iuml  ',
          '!include_many ../e.puml!1',
          "!includesub f.puml!PART /' note '/",
          '!theme corp from themes/',
        ].join('\r\n'),
      ),
    ).toEqual([
      'a.puml',
      'b/c d.iuml',
      '../e.puml',
      'f.puml',
      'themes/puml-theme-corp.puml',
    ]);
  });

  it('skips libraries, URLs, variables, comments and other directives', () => {
    expect(
      paths(
        [
          '!include <C4/C4_Context>',
          '!include https://example.com/a.puml',
          '!include $BASE/a.puml',
          '!include %getenv("X")/a.puml',
          "' !include a.puml",
          "/' start",
          '!include b.puml',
          "'/",
          '!includeurl c.puml',
          '!theme plain',
          '!theme corp from <C4>',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('marks includes that may not run, and collects names', () => {
    const parsed = parseIncludes(
      [
        '!define BASE lib',
        '!$x = "1"',
        '!name ?= "2"',
        '!function $f() !return 1',
        '!include always.puml',
        '!ifndef X',
        '!include maybe.puml',
        '!endif',
        '!include again.puml',
      ].join('\n'),
    );
    expect(parsed.names).toEqual(['BASE', '$x', 'name']);
    expect(parsed.includes.map((i) => [i.path, i.conditional])).toEqual([
      ['always.puml', false],
      ['maybe.puml', true],
      ['again.puml', false],
    ]);
  });
});

describe('includeGraphReader', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-includes-')));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function write(path: string, content: string) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }

  it('lists direct users and broken paths, relative to each file', async () => {
    await write('arch/a.puml', '!include ../shared/s.iuml\n!include no.iuml');
    await write('arch/b.puml', '!include ../shared/s.iuml\n!include b.puml');
    await write('shared/s.iuml', '!include parts/p.iuml');
    await write('shared/parts/p.iuml', '');
    await write('up.puml', '!include ../outside.iuml');
    expect(await includeGraphReader(root)()).toEqual({
      usedBy: {
        'shared/s.iuml': ['arch/a.puml', 'arch/b.puml'],
        'shared/parts/p.iuml': ['shared/s.iuml'],
      },
      broken: {
        'arch/a.puml': ['no.iuml'],
        'up.puml': ['../outside.iuml'],
      },
    });
  });

  it('accepts included files that are not listed', async () => {
    await write('a.puml', '!include notes.txt\n!include .hidden/x.iuml');
    await write('notes.txt', '');
    await write('.hidden/x.iuml', '');
    expect((await includeGraphReader(root)()).broken).toEqual({});
  });

  it('does not flag what only the preprocessor can settle', async () => {
    await write('defs.iuml', '!define LIB ../lib');
    await write('a.puml', '!include defs.iuml\n!include LIB/x.puml');
    await write('b.puml', '!if (0)\n!include gone.iuml\n!endif');
    await write('themes/puml-theme-t.puml', '!include by-user.iuml');
    expect((await includeGraphReader(root)()).broken).toEqual({});
  });

  it('follows changes between calls', async () => {
    const read = includeGraphReader(root);
    await write('a.puml', '!include s.iuml');
    expect((await read()).broken).toEqual({ 'a.puml': ['s.iuml'] });
    await write('s.iuml', '');
    expect(await read()).toEqual({
      usedBy: { 's.iuml': ['a.puml'] },
      broken: {},
    });
    await write('a.puml', 'A -> B');
    expect(await read()).toEqual({ usedBy: {}, broken: {} });
  });
});
