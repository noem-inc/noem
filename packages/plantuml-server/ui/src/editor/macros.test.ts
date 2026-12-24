import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';

import { macroCompletion } from './macro-help';
import {
  callSnippet,
  currentParameter,
  findMacros,
  type MacroSources,
  openCalls,
} from './macros';

const nothing: MacroSources = {
  library: () => undefined,
  local: () => undefined,
};

/** `name(a, [b])`, with optional parameters in brackets. */
function signatures(text: string, sources = nothing): string[] {
  return [...findMacros(text.split('\n'), sources).values()].map(
    ({ name, parameters }) =>
      parameters
        ? `${name}(${parameters.map((p) => (p.optional ? `[${p.name}]` : p.name)).join(', ')})`
        : name,
  );
}

describe('findMacros', () => {
  it('reads the parameters of every kind of definition', () => {
    expect(
      signatures(
        [
          '!unquoted procedure Container($alias, $label, $techn="", $x=%f(1, "a,b"))',
          '  !function $twice($n) !return $n + $n',
          '!define Box(e_alias, e_label) rectangle "e_label" as e_alias',
          '!definelong SKETCH',
          '!procedure LEGEND()',
          '!define COLOR #fff',
          "' !procedure hidden()",
        ].join('\n'),
      ),
    ).toEqual([
      'Container(alias, label, [techn], [x])',
      '$twice(n)',
      'Box(alias, label)',
      'SKETCH',
      'LEGEND()',
    ]);
  });

  it('merges definitions that differ in the number of arguments', () => {
    const three = '!define Lambda(e_alias, e_label, e_techn) A';
    const four = '!define Lambda(e_alias, e_label, e_techn, e_descr) A';
    const merged = ['Lambda(alias, label, techn, [descr])'];
    expect(signatures(`${three}\n${four}`)).toEqual(merged);
    expect(signatures(`${four}\n${three}`)).toEqual(merged);
  });

  it('keeps names that would clash when shortened', () => {
    expect(signatures('!define M(a_id, b_id) x')).toEqual(['M(a_id, b_id)']);
  });

  it('follows library includes and leaves out helpers', () => {
    const library: Record<string, string[]> = {
      'c4/c4_container': [
        '!include <C4/C4>',
        '!include ./sub/More.puml',
        '!procedure Container($alias)',
        '!procedure $helper($x)',
        '!procedure Thing__part($x)',
      ],
      'c4/c4': ['!include <C4/C4_Container>', '!procedure Rel($from, $to)'],
      'c4/sub/more': ['!procedure $only($x)'],
    };
    expect(
      signatures('!include <C4/C4_Container.puml>\n!include <no/such>', {
        ...nothing,
        library: (path) => library[path],
      }).sort(),
    ).toEqual(['$only(x)', 'Container(alias)', 'Rel(from, to)']);
  });

  it('keeps $ names in a library that mostly has those', () => {
    const lines = [
      '!function $mix($a)',
      '!procedure $purpose($label)',
      '!procedure $people($label)',
      '!procedure process($label)',
    ];
    const names = signatures('!include <edgy/edgy>', {
      ...nothing,
      library: () => lines,
    });
    expect(names).toEqual([
      'process(label)',
      '$purpose(label)',
      '$people(label)',
    ]);
  });

  it('follows local includes from the file that has them', () => {
    const asked: unknown[] = [];
    const found = signatures('!include parts/a.iuml!web', {
      ...nothing,
      local: (path, from) => {
        asked.push([path, from]);
        return from === null
          ? { id: 'A', lines: ['!include b.iuml', '!procedure $a($x)'] }
          : { id: 'B', lines: ['!include a.iuml', '!procedure $b()'] };
      },
    });
    expect(found).toEqual(['$b()', '$a(x)']);
    expect(asked.slice(0, 2)).toEqual([
      ['parts/a.iuml', null],
      ['b.iuml', 'A'],
    ]);
  });
});

describe('callSnippet', () => {
  const snippetOf = (definition: string) => {
    const [macro] = findMacros([definition], nothing).values();
    return macro && callSnippet(macro);
  };

  it('has the required arguments as fields, texts in quotes', () => {
    expect(snippetOf('!procedure Container($alias, $label, $techn="")')).toBe(
      `Container(\${alias}, "\${label}")\${}`,
    );
    expect(snippetOf('!procedure LEGEND($x="")')).toBe('LEGEND()');
    expect(snippetOf('!definelong SKETCH')).toBe('SKETCH');
  });

  it('opens a block for a boundary', () => {
    expect(snippetOf('!procedure System_Boundary($alias, $label)')).toBe(
      `System_Boundary(\${alias}, "\${label}") {\n\t\${}\n}`,
    );
  });
});

describe('openCalls', () => {
  it('finds the call and argument at the end of the text', () => {
    expect(openCalls('  Rel(web, api, "a, (b')).toEqual([
      { name: 'Rel', start: 2, index: 2, argument: ' "a, (b' },
    ]);
    expect(openCalls('A(b, $c(d, ').map((c) => [c.name, c.index])).toEqual([
      ['$c', 1],
      ['A', 1],
    ]);
    expect(openCalls('Rel(web, api)')).toEqual([]);
    expect(openCalls('(use case')).toEqual([]);
  });

  it('matches arguments to parameters, by name if given', () => {
    const parameters = ['alias', 'label', 'tags'].map((name) => ({
      name,
      optional: false,
    }));
    const at = (index: number, argument = '') =>
      currentParameter(parameters, { index, argument });
    expect([at(0), at(1), at(3)]).toEqual([0, 1, -1]);
    expect(at(1, ' $tags="x')).toBe(2);
    expect(at(1, ' $other="x')).toBe(-1);
  });
});

describe('macroCompletion', () => {
  const complete = (text: string, explicit = false) => {
    const doc = `!procedure Service($alias, $label, $x="")\n!endprocedure\n${text}`;
    return macroCompletion(nothing)(
      new CompletionContext(EditorState.create({ doc }), doc.length, explicit),
    );
  };

  it('offers macros at the start of a line only', () => {
    expect(complete('  Ser')?.options).toMatchObject([
      { label: 'Service', detail: '(alias, label, …)' },
    ]);
    expect(complete('a --> Ser')).toBeNull();
    expect(complete('')).toBeNull();
    expect(complete('', true)).not.toBeNull();
  });
});
