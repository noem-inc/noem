import { effect, signal } from '@preact/signals';

import { Renderer } from './render/client';
import { theme } from './theme';

// Temporary single-document state (Phase 1 PoC). 2c reworks render status,
// 2d replaces the single document with drafts / server files.

const SAMPLE = `@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi!
@enduml`;

export type RenderStatus =
  | { kind: 'rendering' }
  | { kind: 'ok'; ms: number }
  | { kind: 'error'; ms: number; message: string };

const renderer = new Renderer();

export const source = signal(SAMPLE);
export const svg = signal('');
export const status = signal<RenderStatus>({ kind: 'rendering' });

let timer: ReturnType<typeof setTimeout> | undefined;

async function update(text: string): Promise<void> {
  status.value = { kind: 'rendering' };
  const result = await renderer.render(text, { dark: theme.peek() === 'dark' });
  if (!result) {
    return; // superseded by a newer edit
  }
  if (result.ok) {
    svg.value = result.svg;
    status.value = { kind: 'ok', ms: result.ms };
  } else {
    status.value = { kind: 'error', ms: result.ms, message: result.error };
  }
}

export function setSource(text: string): void {
  source.value = text;
  clearTimeout(timer);
  timer = setTimeout(() => void update(text), 300);
}

// Initial render, and an immediate re-render whenever the theme flips.
effect(() => {
  theme.value;
  clearTimeout(timer);
  void update(source.peek());
});
