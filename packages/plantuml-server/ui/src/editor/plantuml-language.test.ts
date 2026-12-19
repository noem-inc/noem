import { StringStream } from '@codemirror/language';
import { describe, expect, it } from 'vitest';

import { parser } from './plantuml-language';

/** [text, token] pairs for each line (null tokens and spaces dropped). */
function tokenize(source: string): [string, string][][] {
  const state = parser.startState();
  return source.split('\n').map((line) => {
    const stream = new StringStream(line, 2, 2);
    const out: [string, string][] = [];
    while (!stream.eol()) {
      const token = parser.token(stream, state);
      const text = line.slice(stream.start, stream.pos);
      if (token) {
        out.push([text, token]);
      }
      stream.start = stream.pos;
    }
    return out;
  });
}

const line = (text: string) => tokenize(text)[0];

describe('plantuml tokenizer', () => {
  it('directives, includes and stdlib paths', () => {
    expect(line('@startuml context')).toEqual([['@startuml', 'meta']]);
    expect(line('!include <C4/C4_Context>')).toEqual([
      ['!include', 'meta'],
      ['<C4/C4_Context>', 'string'],
    ]);
    expect(line('@enduml')).toEqual([['@enduml', 'meta']]);
  });

  it("comments: ' at line start only; block comments across lines", () => {
    expect(line("' a comment")).toEqual([["' a comment", 'comment']]);
    expect(line("Bob's car")).toEqual([]);
    expect(tokenize("/' start\nstill comment\nend '/ actor A")).toEqual([
      [["/' start", 'comment']],
      [['still comment', 'comment']],
      [
        ["end '/", 'comment'],
        ['actor', 'keyword'],
      ],
    ]);
  });

  it('arrows, strings, stereotypes, colors, links, numbers, variables', () => {
    expect(line('A -[#red]-> B : "hi" <<async>>')).toEqual([
      ['-[#red]->', 'operator'],
      ['"hi"', 'string'],
      ['<<async>>', 'stereotype'],
    ]);
    expect(line('A <|-- B')).toEqual([['<|--', 'operator']]);
    expect(line('A ..> B')).toEqual([['..>', 'operator']]);
    expect(line('A -up-> B')).toEqual([['-up->', 'operator']]);
    expect(line('class X #AABBCC [[http://x]]')).toEqual([
      ['class', 'keyword'],
      ['#AABBCC', 'color'],
      ['[[http://x]]', 'link'],
    ]);
    // `!$x = 1` assigns a variable; `!` alone is not a directive.
    expect(line('!$size = 12')).toEqual([
      ['$size', 'variable'],
      ['12', 'number'],
    ]);
    expect(line('$name')).toEqual([['$name', 'variable']]);
  });

  it('macro calls win over keywords', () => {
    expect(line('Person(user, "Customer")')).toEqual([
      ['Person', 'function'],
      ['"Customer"', 'string'],
    ]);
  });

  it('skinparam names, inline and in blocks', () => {
    expect(line('skinparam roundCorner 8')).toEqual([
      ['skinparam', 'keyword'],
      ['roundCorner', 'property'],
      ['8', 'number'],
    ]);
    expect(tokenize('skinparam class {\n  BackgroundColor #fff\n}')).toEqual([
      [
        ['skinparam', 'keyword'],
        ['class', 'property'],
        ['{', 'bracket'],
      ],
      [
        ['BackgroundColor', 'property'],
        ['#fff', 'color'],
      ],
      [['}', 'bracket']],
    ]);
  });
});
