import { useCopied } from '../lib/use-copied';
import { copyCode, current, server } from '../workspace';
import styles from './EditorPane.module.css';

/** Copies the editor's text, with local includes inlined in server mode. */
export function CopyButton() {
  const { copied, show } = useCopied();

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
          show();
        }
      }}
    >
      <span aria-live="polite">{copied ? 'Copied' : 'Copy code'}</span>
    </button>
  );
}
