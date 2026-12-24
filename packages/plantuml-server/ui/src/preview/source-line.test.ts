import { describe, expect, it } from 'vitest';

import { type DiagramElement, findSourceSpot } from './source-line';

const find = (source: string, element: DiagramElement, outdated?: boolean) =>
  findSourceSpot(source, element, outdated);

describe('findSourceSpot', () => {
  it('uses the reported line and selects the alias as a whole word', () => {
    const source = '@startuml\nclass a\na --> b\n@enduml';
    expect(find(source, { line: 1, names: ['a'] })).toEqual({
      line: 2,
      text: 'a',
      column: 6,
    });
  });

  it('selects the whole line for an arrow', () => {
    const source = '@startuml\n  a --> b : x\n@enduml';
    expect(find(source, { line: 1, names: ['a', 'b'] })).toEqual({
      line: 2,
      text: 'a --> b : x',
      column: 2,
    });
  });

  it('trusts the line for unnamed elements without includes or macros', () => {
    const source = 'state A {\n  [*] --> B\n}\nnote left\n text\nend note';
    expect(find(source, { line: 1, names: [null] })?.line).toBe(2);
    expect(find(source, { line: 3, names: [null] })?.line).toBe(4);
  });

  describe('lines of another file', () => {
    const c4 = [
      '@startuml',
      '!include <C4/C4_Container>',
      'title api and web',
      "' api is described here",
      'Container(web, "Web")',
      'Container(api, "API")',
      'Rel(web, api, "Calls")',
      'Rel(web, api, "Polls")',
      '@enduml',
    ].join('\r\n');

    it('finds the declaring call instead', () => {
      expect(find(c4, { line: 356, names: ['api'] })?.line).toBe(6);
      // Line 4 exists here too, but is about something else.
      expect(find(c4, { line: 4, names: ['api'] })?.line).toBe(6);
    });

    it('tells arrows between the same elements apart by order', () => {
      const arrow = (index: number, count = 2) =>
        find(c4, {
          line: 1629,
          names: ['web', 'api'],
          position: { index, count },
        })?.line;
      expect(arrow(0)).toBe(7);
      expect(arrow(1)).toBe(8);
      // Not one line per arrow (a loop, say): the first.
      expect(arrow(1, 3)).toBe(7);
    });

    it('finds a title, and arrows with a variable end', () => {
      expect(find(c4, { line: 2, names: [null] })?.line).toBe(3);
      const loop = '!foreach $n in ["x", "y"]\nweb --> $n\n!endfor';
      expect(find(loop, { line: 1, names: ['web', 'x'] })?.line).toBe(2);
      expect(find(loop, { line: 1, names: ['api', 'x'] })).toBeNull();
    });

    it('gives up on what is not in the source', () => {
      expect(find(c4, { line: 1, names: ['other'] })).toBeNull();
      expect(find(c4, { line: 1, names: [null] })).toBeNull();
    });
  });

  it('searches when the diagram is older than the source', () => {
    const source = '@startuml\n\n\nclass A\n@enduml';
    expect(find(source, { line: 1, names: ['A'] }, true)?.line).toBe(4);
    expect(find(source, { line: 1, names: ['Gone'] }, true)).toBeNull();
  });
});
