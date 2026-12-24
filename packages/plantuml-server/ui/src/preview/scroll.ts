/** Space kept around what is scrolled to. */
const MARGIN = 16;

/**
 * How far to scroll one axis so that [start, end] is inside [0, size]: as
 * little as possible. Something too large only has to be partly visible.
 */
export function scrollDelta(start: number, end: number, size: number): number {
  if (end - start + 2 * MARGIN > size) {
    return end > MARGIN && start < size - MARGIN ? 0 : start - MARGIN;
  }
  if (start < MARGIN) {
    return start - MARGIN;
  }
  return end > size - MARGIN ? end - size + MARGIN : 0;
}

/** Scrolls the canvas to show the elements, or the first if not all fit. */
export function scrollIntoCanvas(
  canvas: HTMLElement,
  elements: readonly Element[],
): void {
  const boxes = elements.map((element) => element.getBoundingClientRect());
  const [first] = boxes;
  if (!first) {
    return;
  }
  const view = canvas.getBoundingClientRect();
  const { clientWidth: width, clientHeight: height } = canvas;
  let { left, right, top, bottom } = first;
  for (const box of boxes) {
    const all = {
      left: Math.min(left, box.left),
      right: Math.max(right, box.right),
      top: Math.min(top, box.top),
      bottom: Math.max(bottom, box.bottom),
    };
    if (
      all.right - all.left + 2 * MARGIN <= width &&
      all.bottom - all.top + 2 * MARGIN <= height
    ) {
      ({ left, right, top, bottom } = all);
    }
  }
  canvas.scrollBy(
    scrollDelta(left - view.left, right - view.left, width),
    scrollDelta(top - view.top, bottom - view.top, height),
  );
}
