import { batch, computed, signal } from '@preact/signals';

import { Renderer } from './render/client';
import { type DiagramError, parseErrorImage } from './render/error-image';
import { beginIncludeTracking } from './render/file-loader';

// The text being edited and its render state. Which document it belongs to
// (and saving it) is workspace.ts's job.

const RENDER_DELAY_MS = 300;

export type RenderStatus =
  | { kind: 'idle' }
  | { kind: 'ok'; ms: number }
  | { kind: 'error'; ms: number; error: DiagramError };

const renderer = new Renderer();

/** Renders apart from the open diagram, which always goes first. */
export const renderInBackground = (text: string) =>
  renderer.renderInBackground(text);

export const source = signal('');
/** Last successfully rendered diagram (kept while the source has errors). */
export const svg = signal('');
/** PlantUML's error image, shown only while there is no good diagram yet. */
export const errorSvg = signal('');
/** Outcome of the latest finished render. */
export const status = signal<RenderStatus>({ kind: 'idle' });
/** A render is queued or running (status still shows the previous one). */
export const rendering = signal(false);

/** Error line in the edited source, for the editor highlight. */
export const errorLine = computed(() => {
  const s = status.value;
  return s.kind === 'error' && !s.error.file ? s.error.line : undefined;
});

/**
 * Ask the editor to move the cursor to a line, selecting `text` if the line
 * contains it, at `column` or else the first one (new object = new request).
 */
export const revealLine = signal<{
  line: number;
  text?: string;
  column?: number;
} | null>(null);

/**
 * Line of the editor's cursor (from 1); a new object each time the cursor is
 * placed. `typing`: it is there because the text changed.
 */
export const cursor = signal<{ line: number; typing: boolean }>({
  line: 1,
  typing: false,
});

let timer: ReturnType<typeof setTimeout> | undefined;

function withNotes(error: DiagramError, notes: string[]): DiagramError {
  return notes.length
    ? { ...error, message: `${error.message} ${notes.join(' ')}` }
    : error;
}

async function update(text: string): Promise<void> {
  rendering.value = true;
  // Always light: the engine's `dark` option only flips PlantUML defaults, so
  // libraries / skinparams with explicit colors (AWS, C4, themes) end up with
  // white text on white boxes. Dark UI shows the diagram on a light card.
  const tracked = beginIncludeTracking();
  const result = await renderer.render(text);
  if (!result) {
    return; // superseded by a newer edit
  }
  tracked();
  rendering.value = false;
  if (!result.ok) {
    status.value = {
      kind: 'error',
      ms: result.ms,
      error: withNotes({ message: result.error }, result.notes),
    };
    return;
  }
  const error = parseErrorImage(result.svg);
  if (error) {
    errorSvg.value = result.svg;
    status.value = {
      kind: 'error',
      ms: result.ms,
      error: withNotes(error, result.notes),
    };
  } else {
    svg.value = result.svg;
    errorSvg.value = '';
    status.value = { kind: 'ok', ms: result.ms };
  }
}

export function setSource(text: string): void {
  source.value = text;
  rendering.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => void update(text), RENDER_DELAY_MS);
}

/**
 * Renders the same text again (an included file changed on disk). The
 * current diagram stays up until the new one is ready; bursts coalesce.
 */
export function rerender(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void update(source.peek()), 100);
}

/**
 * Set by reloadSource: the editor should apply the next text change as a
 * minimal edit, keeping cursor and scroll (read once by the editor).
 */
let keepView = false;
export function takeKeepView(): boolean {
  const value = keepView;
  keepView = false;
  return value;
}

/**
 * The same document changed on disk: swap in the new text, keeping the
 * editor's cursor / scroll and the current diagram until the new render.
 */
export function reloadSource(text: string): void {
  if (text === source.peek()) {
    return;
  }
  clearTimeout(timer);
  keepView = true;
  source.value = text;
  void update(text);
}

/**
 * Replaces the text without the edit debounce (opening a document): clears
 * the previous document's diagram and renders right away.
 */
export function loadSource(text: string): void {
  clearTimeout(timer);
  batch(() => {
    source.value = text;
    svg.value = '';
    errorSvg.value = '';
    status.value = { kind: 'idle' };
  });
  void update(text);
}
