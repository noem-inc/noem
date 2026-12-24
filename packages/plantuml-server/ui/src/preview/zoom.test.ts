import { describe, expect, it } from 'vitest';

import { fitZoom } from './zoom';

describe('fitZoom', () => {
  const pane = { width: 1000, height: 500 };

  it('shrinks to fit the tighter side', () => {
    expect(fitZoom({ width: 2000, height: 500 }, pane)).toBe(0.5);
    expect(fitZoom({ width: 1000, height: 2000 }, pane)).toBe(0.25);
  });

  it('enlarges only up to the given limit', () => {
    const small = { width: 100, height: 100 };
    expect(fitZoom(small, pane)).toBe(1);
    expect(fitZoom(small, pane, 3)).toBe(3);
    expect(fitZoom({ width: 500, height: 100 }, pane, 3)).toBe(2);
  });
});
