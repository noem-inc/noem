import { status, svg } from '../document';
import styles from './Preview.module.css';

function StatusBar() {
  const s = status.value;
  if (s.kind === 'rendering') {
    return <div class={styles.status}>Rendering…</div>;
  }
  if (s.kind === 'ok') {
    return <div class={styles.status}>Rendered in {Math.round(s.ms)} ms</div>;
  }
  return (
    <div class={styles.status} data-kind="error" role="alert">
      Out of date: {s.message}
    </div>
  );
}

/** Rendered diagram. Error handling, zoom and export land in 2c. */
export function Preview() {
  return (
    <section class={styles.preview} aria-label="Diagram preview">
      <StatusBar />
      <div class={styles.canvas}>
        {svg.value && (
          <div
            class={styles.paper}
            data-stale={status.value.kind === 'error'}
            dangerouslySetInnerHTML={{ __html: svg.value }}
          />
        )}
      </div>
    </section>
  );
}
