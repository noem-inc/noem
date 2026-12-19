import { describe, expect, it } from 'vitest';

import { minimalChange } from './text-diff';

const apply = (text: string, change: ReturnType<typeof minimalChange>) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to);

describe('minimalChange', () => {
  it.each([
    ['abc', 'abc', { from: 3, to: 3, insert: '' }],
    [
      'line1\nline2\n',
      "' new\nline1\nline2\n",
      { from: 0, to: 0, insert: "' new\n" },
    ],
    ['a\nb\nc', 'a\nB\nc', { from: 2, to: 3, insert: 'B' }],
    ['abc', '', { from: 0, to: 3, insert: '' }],
    ['', 'xyz', { from: 0, to: 0, insert: 'xyz' }],
    ['aaa', 'aaaa', { from: 3, to: 3, insert: 'a' }],
  ])('%j -> %j', (from, to, expected) => {
    const change = minimalChange(from, to);
    expect(change).toEqual(expected);
    expect(apply(from, change)).toBe(to);
  });

  it('round-trips random edits', () => {
    const base = 'the quick brown fox jumps over the lazy dog';
    for (let i = 0; i < 200; i++) {
      const at = Math.floor(Math.random() * base.length);
      const cut = Math.floor(Math.random() * 5);
      const next =
        base.slice(0, at) + 'XY'.slice(0, i % 3) + base.slice(at + cut);
      expect(apply(base, minimalChange(base, next))).toBe(next);
    }
  });
});
