import { describe, expect, it } from 'vitest';

import { expandIncludes } from './expand-includes';
import type { FileLoader } from './file-loader';
import { resolveIncludePath } from './includes';

const FILES: Record<string, string> = {
  'style.iuml': 'skinparam shadowing false\n',
  'sub/nested.iuml': '!include leaf.iuml\nN -> N',
  'sub/leaf.iuml': 'L -> L',
  'multi.puml':
    '@startuml\nA -> B : one\n@enduml\n@startuml(id=two)\nA -> B : two\n@enduml\n',
  'parts.iuml':
    'no\n!startsub P\np1\n!endsub\n!startsub Q\nq\n!endsub\n!startsub P\np2\n!endsub',
  'cycle.iuml': 'C -> C\n!include cycle.iuml',
  'forever.iuml': '!include_many forever.iuml',
  'themes/puml-theme-mine.puml':
    '---\nname: mine\n---\nskinparam roundCorner 8\n!include style.iuml',
  'windows.iuml': '\uFEFFA -> B\r\nB -> A\r\n',
  'vars.iuml': '!$dir = "sub"',
};

const load: FileLoader = async (path, from) => {
  const base = from?.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '';
  const id = resolveIncludePath(base, path);
  const text = FILES[id];
  if (text === undefined) {
    throw new Error('not found');
  }
  return { id, text };
};

const expand = (...lines: string[]) => expandIncludes(lines.join('\n'), load);

describe('expandIncludes', () => {
  it.each<[string, string[], string[]]>([
    [
      'a fragment',
      ['a', '!include style.iuml', 'b'],
      ['a', 'skinparam shadowing false', 'b'],
    ],
    [
      'nested, relative to the including file',
      ['!include sub/nested.iuml'],
      ['L -> L', 'N -> N'],
    ],
    ['the first diagram of a file', ['!include multi.puml'], ['A -> B : one']],
    ['a diagram by index', ['!include multi.puml!1'], ['A -> B : two']],
    ['a diagram by id', ['!include multi.puml!two'], ['A -> B : two']],
    ['sub sections', ['!includesub parts.iuml!P'], ['p1', 'p2']],
    [
      'a repeated include once',
      ['!include sub/leaf.iuml', '!include ./sub/leaf.iuml'],
      ['L -> L'],
    ],
    [
      'include_many every time',
      ['!include sub/leaf.iuml', '!include_many sub/leaf.iuml'],
      ['L -> L', 'L -> L'],
    ],
    [
      'again in the next diagram',
      [
        '@startuml',
        '!include sub/leaf.iuml',
        '@enduml',
        '@startuml',
        '!include sub/leaf.iuml',
        '@enduml',
      ],
      ['@startuml', 'L -> L', '@enduml', '@startuml', 'L -> L', '@enduml'],
    ],
    ['a file including itself', ['!include cycle.iuml'], ['C -> C']],
    [
      'both branches of a condition',
      [
        '!if ($x)',
        '!include sub/leaf.iuml',
        '!else',
        '!include sub/leaf.iuml',
        '!endif',
      ],
      ['!if ($x)', 'L -> L', '!else', 'L -> L', '!endif'],
    ],
    [
      'a local theme',
      ['!theme mine from themes'],
      ['skinparam roundCorner 8', 'skinparam shadowing false'],
    ],
    ['BOM and CRLF', ['!include windows.iuml'], ['A -> B', 'B -> A']],
    [
      'a variable path',
      ['!$d = "sub"', '!$f = $d + "/leaf"', '!include $f.iuml'],
      ['!$d = "sub"', '!$f = $d + "/leaf"', 'L -> L'],
    ],
    [
      'a !define path',
      ['!define DIR sub', '!include DIR/leaf.iuml'],
      ['!define DIR sub', 'L -> L'],
    ],
    [
      'a variable set by an include',
      ['!include vars.iuml', '!include $dir/leaf.iuml'],
      ['!$dir = "sub"', 'L -> L'],
    ],
    [
      'a trailing block comment',
      ["!include sub/leaf.iuml /' x '/"],
      ['L -> L'],
    ],
  ])('inlines %s', async (_name, input, output) => {
    expect(await expand(...input)).toEqual({
      text: output.join('\n'),
      unresolved: [],
    });
  });

  it.each([
    ['standard library', ['!include <C4/C4_Context>']],
    ['URLs', ['!include https://example.com/a.iuml']],
    [
      'URLs in a !define',
      ['!define X https://example.com', '!include X/a.iuml'],
    ],
    ['bundled themes', ['!theme plain']],
    ['line comments', ["' !include style.iuml"]],
    ['block comments', ["/'", '!include style.iuml', "'/"]],
    ['a final newline', ['A -> B', '']],
  ])('keeps %s', async (_name, input) => {
    expect(await expand(...input)).toEqual({
      text: input.join('\n'),
      unresolved: [],
    });
  });

  it.each([
    ['missing files', ['!include nope.iuml']],
    ['unknown diagrams', ['!include multi.puml!nope']],
    ['unknown sections', ['!includesub parts.iuml!nope']],
    ['computed paths', ['!$d = %dirpath()', '!include $d/style.iuml']],
    [
      'paths set conditionally',
      ['!if ($x)', '!$d = "sub"', '!endif', '!include $d/leaf.iuml'],
    ],
    ['procedures', ['!procedure $p()', '!include style.iuml', '!endprocedure']],
    ['endless recursion', ['!include_many forever.iuml']],
  ])('leaves and reports %s', async (_name, input) => {
    const result = await expand(...input);
    expect(result.text).toBe(input.join('\n'));
    expect(result.unresolved).toHaveLength(1);
  });
});
