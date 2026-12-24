import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it, vi } from 'vitest';

// platform.ts reads navigator.platform, which plain Node may not have.
vi.mock('../lib/platform', () => ({ isMac: false, keyLabel: () => 'Ctrl' }));

import { plantumlCompletion } from './completion';
import { includeCompletion, localInclude } from './local-includes';

describe('localInclude', () => {
  it.each([
    ['!include ../shared/style.iuml', '../shared/style.iuml', 9],
    ['  !include_once a.puml', 'a.puml', 16],
    ['!include_many a.puml', 'a.puml', 14],
    ['!includesub parts.puml!BASIC', 'parts.puml', 12],
    ['!include my styles/a b.puml  ', 'my styles/a b.puml', 9],
    ["!include a.puml /' note '/", 'a.puml', 9],
  ])('%j -> %j', (line, path, start) => {
    expect(localInclude(line)).toEqual({ path, start });
  });

  it.each([
    '!include <C4/C4_Context>',
    '!include https://example.com/a.puml',
    '!include $BASE/a.puml',
    "' !include a.puml",
    '!includeurl a.puml',
    '!include ',
    'Alice -> Bob',
  ])('%j is not one', (line) => {
    expect(localInclude(line)).toBeNull();
  });
});

describe('includeCompletion', () => {
  const files = {
    paths: ['a/open.puml', 'a/near.puml', 'shared/style.iuml', 'odd!name.puml'],
    open: 'a/open.puml',
  };
  const context = (line: string) =>
    new CompletionContext(
      EditorState.create({ doc: line }),
      line.length,
      false,
    );
  const complete = (line: string) =>
    includeCompletion(() => files)(context(line));
  const labels = (line: string) =>
    complete(line)?.options.map((option) => option.label);

  it('offers other files relative to the open one', () => {
    expect(labels('!include ')).toEqual(['near.puml', '../shared/style.iuml']);
    expect(complete('!include ne')?.from).toBe(9);
  });

  it('keeps a typed "./" and stays below the folder', () => {
    expect(labels('!include ./')).toEqual(['./near.puml']);
  });

  it('stays out of libraries, selectors and other lines', () => {
    for (const line of [
      '!include <C4',
      '!includesub a.puml!B',
      'Alice',
      '!inc',
    ]) {
      expect(complete(line)).toBeNull();
    }
  });

  it('offers nothing without local files', () => {
    expect(includeCompletion(() => null)(context('!include '))).toBeNull();
  });

  it('is not mixed with keywords', async () => {
    expect(await plantumlCompletion(context('!include act'))).toBeNull();
    expect(await plantumlCompletion(context('act'))).not.toBeNull();
  });
});
