import { render } from 'preact';

function App() {
  return (
    <main>
      <h1>PlantUML</h1>
    </main>
  );
}

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app element missing');
}

render(<App />, root);
