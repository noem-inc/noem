import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import { copyCode, current, server } from '../workspace';
import styles from './EditorPane.module.css';

const COPIED_MS = 2000;

/** Copies the editor's text, with local includes inlined in server mode. */
export function CopyButton() {
  /** Time of the last copy while "Copied" is shown, else 0. */
  const copiedAt = useSignal(0);
  useEffect(() => {
    if (!copiedAt.value) {
      return;
    }
    const timer = setTimeout(() => {
      copiedAt.value = 0;
    }, COPIED_MS);
    return () => clearTimeout(timer);
  }, [copiedAt.value]);

  return (
    <button
      type="button"
      class={styles.copy}
      disabled={!current.value}
      title={
        server.value
          ? 'Copy the code with local includes inlined, ready for any PlantUML editor'
          : 'Copy the code'
      }
      onClick={async () => {
        if (await copyCode()) {
          copiedAt.value = Date.now();
        }
      }}
    >
      <span aria-live="polite">{copiedAt.value ? 'Copied' : 'Copy code'}</span>
    </button>
  );
}
