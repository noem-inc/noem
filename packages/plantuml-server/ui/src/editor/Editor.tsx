import { setSource, source } from '../document';
import styles from './Editor.module.css';

/** Placeholder textarea; CodeMirror replaces it in 2b. */
export function Editor() {
  return (
    <textarea
      class={styles.editor}
      aria-label="PlantUML source"
      spellcheck={false}
      value={source.value}
      onInput={(event) => setSource(event.currentTarget.value)}
    />
  );
}
