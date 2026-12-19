import { computed, signal } from '@preact/signals';

import { Renderer } from './render/client';
import { type DiagramError, parseErrorImage } from './render/error-image';

// Temporary single-document state (Phase 1 PoC). 2d replaces the single
// document with drafts / server files.

const SAMPLE = `@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi!
@enduml`;

const RENDER_DELAY_MS = 300;

export type RenderStatus =
  | { kind: 'idle' }
  | { kind: 'ok'; ms: number }
  | { kind: 'error'; ms: number; error: DiagramError };

const renderer = new Renderer();

export const source = signal(SAMPLE);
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

/** Ask the editor to move the cursor to a line (new object = new request). */
export const revealLine = signal<{ line: number } | null>(null);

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
  const result = await renderer.render(text);
  if (!result) {
    return; // superseded by a newer edit
  }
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

/** `@startuml <name>` -> file-name-safe name, else "diagram". */
export const diagramName = computed(() => {
  const match = /^\s*@start\w+[ \t]+([^\s(]+)/m.exec(source.value);
  const name = match?.[1]?.replace(/[^\w.-]+/g, '-');
  return name || 'diagram';
});

void update(source.value);
