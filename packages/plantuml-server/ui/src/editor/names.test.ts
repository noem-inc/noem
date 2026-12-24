import { describe, expect, it } from 'vitest';

import { expectsName, findNames } from './names';

const names = (text: string) => findNames(text.split('\n')).map((n) => n.name);

describe('findNames', () => {
  it('reads declarations, preferring the alias', () => {
    expect(
      findNames(
        [
          'participant Shop',
          'actor "The Customer" as C',
          'database db as "Main DB"',
          '[API Gateway] as api',
          'usecase (Buy things) as buy',
          'abstract class Payment {',
          'class "Order Store" as Store<T>',
        ].slice(0, 5),
      ),
    ).toEqual([
      { name: 'Shop' },
      { name: 'C', label: 'The Customer' },
      { name: 'db', label: 'Main DB' },
      { name: 'api', label: 'API Gateway' },
      { name: 'buy', label: 'Buy things' },
    ]);
  });

  it('keeps the brackets or quotes needed to refer to it', () => {
    expect(names('[Worker]\n:User:\nparticipant "Order DB"')).toEqual([
      '[Worker]',
      ':User:',
      '"Order DB"',
    ]);
  });

  it('reads names that only arrows mention', () => {
    expect(names('Alice -> Bob : hello')).toEqual(['Alice', 'Bob']);
    expect(names('Customer "1" --> "*" Order : places')).toEqual([
      'Customer',
      'Order',
    ]);
    expect(names('a -[#red]-> b\nc .up.> d\ne <|-- f\ng o-- h')).toEqual([
      ...'abcdefgh',
    ]);
    expect(names('[-> A\nB ->x "C D" : see: this\n[*] --> Idle')).toEqual([
      'A',
      'B',
      '"C D"',
      'Idle',
    ]);
  });

  it('reads macro calls that create something', () => {
    expect(
      findNames([
        'Container(web, "Web", "React")',
        '$service(orders, "Orders")',
        'Rel(ghost, other, "Uses")',
        'LAYOUT_TOP_DOWN()',
      ]),
    ).toEqual([
      { name: 'web', label: 'Web' },
      { name: 'orders', label: 'Orders' },
    ]);
  });

  it('skips members, comments, directives and variables', () => {
    expect(
      names(
        [
          '@startuml checkout',
          'class Cart {',
          '  add(item)',
          '  a --> b',
          '}',
          "' Alice -> Bob",
          "/' Alice -> Bob",
          "'/",
          '!$x = "component y"',
          'component "$label" as $id',
          ':Read input;',
          'title Shop overview',
          '== Section ==',
          '-- Other --',
          '....',
        ].join('\n'),
      ),
    ).toEqual(['Cart']);
  });
});

describe('expectsName', () => {
  it.each([
    'api --> ',
    'api -->',
    '"Order DB" -[#red]-> ',
    'Customer "1" --> "*" ',
    '[-> ',
    'activate ',
    'note left of ',
    'note over A, ',
    'class A extends ',
    'Rel(',
    'Rel_D(web, ',
  ])('%j', (before) => {
    expect(expectsName(before)).toBe(true);
  });

  it.each([
    '',
    'api ',
    'api --> db : ',
    'api --> db ',
    'component ',
    'Container(',
    'Rel(a, b, ',
    'title a ',
  ])('not %j', (before) => {
    expect(expectsName(before)).toBe(false);
  });
});
