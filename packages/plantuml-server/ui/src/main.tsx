import './styles/global.css';
import './theme';

import { render } from 'preact';

import { App } from './App';
import { initWorkspace } from './workspace';

// The PlantUML engine treats any global error raised during a render as a
// fatal crash of its own (and resets). The browser's "ResizeObserver loop"
// notice is never one: keep it from reaching the engine's listener. Capture
// listeners on window run before the engine's (non-capture) one.
window.addEventListener(
  'error',
  (event) => {
    if (event.message?.startsWith('ResizeObserver loop')) {
      event.stopImmediatePropagation();
    }
  },
  { capture: true },
);

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app element missing');
}

render(<App />, root);
void initWorkspace();
