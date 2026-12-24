/**
 * Finds the source line a diagram element comes from. The engine writes a
 * line on most elements, but for one drawn by a macro or an included file it
 * is a line of *that* file, without saying so (`Person(user, ...)` reports a
 * line of the C4 library). So the line counts only if it mentions the
 * element; otherwise the source is searched for it.
 */
export interface DiagramElement {
  /** Line reported by the engine, from 0. */
  line: number;
  /**
   * Alias of the element, or of both ends of an arrow. null = one that is not
   * written in the source (a note, a title, a start or
   * end state).
   */
  names: readonly (string | null)[];
  /** Arrows: which of the arrows between the same two elements, and of how
   * many. */
  position?: { index: number; count: number };
}

export interface SourceSpot {
  /** From 1. */
  line: number;
  /** Text to select, and where it starts in the line. */
  text: string;
  column: number;
}

const COMMENT = /^\s*'/;
/** Lines that may mention a name but never declare it. */
const NOT_CODE =
  /^\s*(?:!(?:include|theme|import)|(?:title|header|footer|caption)\b)/i;
/** Directives that bring in lines from elsewhere or repeat some. */
const FOREIGN_LINES =
  /^\s*!(?:include|theme|import|define|foreach|while|(?:\w+\s+)*(?:procedure|function)\b)/m;
/** What a name of `null` looks like in the source. */
const UNNAMED =
  /\[\*\]|\[H\*?\]|^\s*(?:floating\s+)?[hr]?note\b|^\s*(?:title|header|footer|caption|legend)\b/i;

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Position of `name` as a whole word, or -1. */
function indexOfName(line: string, name: string): number {
  return line.search(
    new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(name)}(?![\\p{L}\\p{N}_])`, 'u'),
  );
}

export function findSourceSpot(
  source: string,
  { line, names, position }: DiagramElement,
  /** The diagram may be older than the source: do not trust its lines. */
  outdated = false,
): SourceSpot | null {
  const lines = source.split(/\r\n?|\n/);
  const isArrow = names.length > 1;

  const spot = (index: number): SourceSpot => {
    const text = lines[index] ?? '';
    const name = names[0];
    const column = !isArrow && name ? indexOfName(text, name) : -1;
    return name && column !== -1
      ? { line: index + 1, text: name, column }
      : {
          line: index + 1,
          text: text.trim(),
          column: text.length - text.trimStart().length,
        };
  };
  const mentions = (text: string) =>
    !COMMENT.test(text) &&
    names.every((name) =>
      name === null ? UNNAMED.test(text) : indexOfName(text, name) !== -1,
    );

  const reported = lines[line] ?? '';
  if (mentions(reported)) {
    return spot(line);
  }
  // An arrow in a loop or macro of this file: `web --> $name`.
  if (
    isArrow &&
    /\$\w/.test(reported) &&
    !COMMENT.test(reported) &&
    names.some((name) => name && indexOfName(reported, name) !== -1)
  ) {
    return spot(line);
  }
  if (!outdated && line < lines.length && !FOREIGN_LINES.test(source)) {
    return spot(line);
  }
  if (names.includes(null)) {
    return null; // nothing to search for
  }
  const found = lines.flatMap((text, index) =>
    mentions(text) && !NOT_CODE.test(text) ? [index] : [],
  );
  let best = found[0];
  if (isArrow) {
    if (position && position.count === found.length) {
      best = found[position.index];
    }
  } else {
    // `Person(user, ...)`: the call that declares it.
    const call = new RegExp(`\\(\\s*${escaped(names[0] ?? '')}\\s*[,)]`);
    best = found.find((index) => call.test(lines[index] ?? '')) ?? best;
  }
  return best === undefined ? null : spot(best);
}
