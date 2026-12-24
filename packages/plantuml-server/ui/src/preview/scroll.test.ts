import { describe, expect, it } from 'vitest';

import { scrollDelta } from './scroll';

describe('scrollDelta', () => {
  it.each([
    ['already visible', 100, 200, 0],
    ['before the start', -50, 50, -66],
    ['after the end', 450, 550, 66],
    ['touching the edge', 5, 50, -11],
    ['too large, partly visible', -300, 900, 0],
    ['too large, out of view', 600, 1400, 584],
  ])('%s: %d..%d in 0..500 -> %d', (_, start, end, expected) => {
    expect(scrollDelta(start, end, 500)).toBe(expected);
  });
});
