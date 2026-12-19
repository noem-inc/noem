import './styles/global.css';
import './theme';

import { render } from 'preact';

import { App } from './App';
import { initWorkspace } from './workspace';

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app element missing');
}

render(<App />, root);
void initWorkspace();
