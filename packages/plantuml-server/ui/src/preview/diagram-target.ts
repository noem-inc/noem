import { type DiagramElement, findSourceSpot } from './source-line';

/** Finding diagram elements under the pointer, and what the engine's SVG
 * says about them (`data-source-line` and friends). */

const ELEMENT = '[data-source-line]';
/** Pixels around the pointer that still hit a thin line. */
const REACH = 4;
const DIRECTIONS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-0.7, -0.7],
  [0.7, 0.7],
  [-0.7, 0.7],
  [0.7, -0.7],
] as const;

/**
 * The element at a point of the page. Arrows and borders are thin, so one
 * close by counts too. An element at the point itself wins, except a package
 * around an arrow.
 */
export function elementAt(
  paper: Element,
  x: number,
  y: number,
): Element | null {
  const at = (px: number, py: number) => {
    const hit = document.elementFromPoint(px, py)?.closest(ELEMENT);
    return hit && paper.contains(hit) ? hit : null;
  };
  const exact = at(x, y);
  if (exact && !exact.classList.contains('cluster')) {
    return exact;
  }
  let nearest = exact;
  for (let distance = 1; distance <= REACH; distance++) {
    for (const [dx, dy] of DIRECTIONS) {
      const near = at(x + dx * distance, y + dy * distance);
      if (near?.hasAttribute('data-entity-1')) {
        return near;
      }
      nearest ??= near;
    }
  }
  return nearest;
}

/** Alias in the source, or null for elements the engine named itself. */
function aliasOf(element: Element | null): string | null {
  const name = element?.getAttribute('data-qualified-name') ?? '';
  // Notes are GMN<n>; start and end states contain ".start." / ".end.".
  if (/^GMN\d+$|\.(?:start|end)\./.test(name)) {
    return null;
  }
  // "package.inner.Alias"
  return name.slice(name.lastIndexOf('.') + 1) || null;
}

export function describeElement(
  paper: Element,
  element: Element,
): DiagramElement {
  const line = Number(element.getAttribute('data-source-line'));
  const ends = endsOf(element);
  if (!ends) {
    return { line, names: [aliasOf(element)] };
  }
  const named = (id: string) =>
    aliasOf(
      paper.querySelector(
        `[data-qualified-name]:is([id="${CSS.escape(id)}"], [data-entity-uid="${CSS.escape(id)}"])`,
      ),
    );
  // Arrows between the same two, in either direction. By id: sequence
  // messages are in the SVG twice.
  const key = [...ends].sort().join();
  const ids = new Set(
    [...paper.querySelectorAll('[data-entity-1]')]
      .filter((other) => endsOf(other)?.sort().join() === key)
      .map((other) => other.id),
  );
  const order = [...ids].sort((a, b) => idNumber(a) - idNumber(b));
  return {
    line,
    names: ends.map(named),
    position: { index: order.indexOf(element.id), count: order.length },
  };
}

/** The elements each source line (from 1) leads to: a click, backwards. */
export function elementsByLine(
  paper: Element,
  source: string,
): Map<number, Element[]> {
  const lines = new Map<number, Element[]>();
  for (const element of paper.querySelectorAll(ELEMENT)) {
    // Sequence messages also have an empty copy.
    const spot =
      element.childElementCount > 0 &&
      findSourceSpot(source, describeElement(paper, element));
    if (spot) {
      const elements = lines.get(spot.line);
      if (elements) {
        elements.push(element);
      } else {
        lines.set(spot.line, [element]);
      }
    }
  }
  return lines;
}

function endsOf(element: Element): [string, string] | null {
  const from = element.getAttribute('data-entity-1');
  const to = element.getAttribute('data-entity-2');
  return from && to ? [from, to] : null;
}

/** lnk12 -> 12: numbered in source order. */
const idNumber = (id: string) => Number(/\d+$/.exec(id)?.[0] ?? 0);
