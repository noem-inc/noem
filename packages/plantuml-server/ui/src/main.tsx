import { signal } from '@preact/signals';
import { render } from 'preact';

import { Renderer } from './render/client';

// Phase 1b proof of concept: textarea -> SVG. Replaced in Phase 2.

const SAMPLE = `@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi!
@enduml`;

const renderer = new Renderer();

const source = signal(SAMPLE);
const svg = signal('');
const status = signal<
  | { kind: 'rendering' }
  | { kind: 'ok'; ms: number }
  | { kind: 'error'; ms: number; message: string }
>({ kind: 'rendering' });

let timer: ReturnType<typeof setTimeout> | undefined;

async function update(text: string): Promise<void> {
  status.value = { kind: 'rendering' };
  const result = await renderer.render(text);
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

function onInput(text: string): void {
  source.value = text;
  clearTimeout(timer);
  timer = setTimeout(() => void update(text), 300);
}

function Status() {
  const s = status.value;
  if (s.kind === 'rendering') {
    return <p>Rendering…</p>;
  }
  if (s.kind === 'ok') {
    return <p>Rendered in {Math.round(s.ms)} ms</p>;
  }
  return (
    <p style={{ color: 'crimson' }}>
      Out of date ({Math.round(s.ms)} ms): {s.message}
    </p>
  );
}

function App() {
  return (
    <main
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: '1rem',
        height: '100vh',
        padding: '1rem',
        boxSizing: 'border-box',
      }}
    >
      <textarea
        style={{ fontFamily: 'monospace', fontSize: '14px' }}
        value={source.value}
        onInput={(event) => onInput(event.currentTarget.value)}
      />
      <section style={{ overflow: 'auto' }}>
        <Status />
        {/* Engine SVG; sanitizing / isolation decided in Phase 2. */}
        <div
          style={{ opacity: status.value.kind === 'error' ? 0.5 : 1 }}
          dangerouslySetInnerHTML={{ __html: svg.value }}
        />
      </section>
    </main>
  );
}

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app element missing');
}

render(<App />, root);
void update(source.value);
