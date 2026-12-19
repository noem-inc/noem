/**
 * PlantUML reports diagram errors (syntax errors, failed includes) not through
 * onError but as a normal SVG: the "error image". It has no marker attribute;
 * it is recognised by its `[From <source> (line N) ]` header text plus a red
 * (#FF0000) message text.
 */

export interface DiagramError {
  message: string;
  /** 1-based line in `file`, or in the edited source when `file` is unset. */
  line?: number;
  /** Set when the error is inside an included file, e.g. `<c4/c4_context>`. */
  file?: string;
}

// The engine names the diagram being rendered "textarea".
const MAIN_SOURCE = 'textarea';
const FROM = /^\[From (.+) \(line (\d+)\) ?\]$/;

export function parseErrorImage(svg: string): DiagramError | null {
  if (!svg.includes('(line ')) {
    return null; // cheap pre-check: normal diagrams never get parsed
  }
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const texts = [...doc.querySelectorAll('text')];
  let from: RegExpExecArray | null = null;
  for (const text of texts) {
    from = FROM.exec(text.textContent?.trim() ?? '');
    if (from) {
      break;
    }
  }
  const red = texts
    .filter((t) => t.getAttribute('fill')?.toUpperCase() === '#FF0000')
    .map((t) => t.textContent?.trim() ?? '')
    .filter(Boolean);
  if (!from || red.length === 0) {
    return null;
  }
  const file = from[1] === MAIN_SOURCE ? undefined : from[1];
  return {
    message: red.join(' '),
    line: Number(from[2]),
    ...(file ? { file } : {}),
  };
}
