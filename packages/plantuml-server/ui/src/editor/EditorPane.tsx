import { useSignal } from '@preact/signals';

import { keyLabel } from '../lib/platform';
import { SAVE } from '../lib/shortcuts';
import { RenameInput } from '../shell/RenameInput';
import {
  current,
  dirty,
  notice,
  renameDocument,
  save,
  saving,
} from '../workspace';
import { Editor } from './Editor';
import styles from './EditorPane.module.css';

/** Editor with a header: document name, unsaved marker, Save. */
export function EditorPane() {
  const open = current.value;
  const renaming = useSignal(false);
  return (
    <div class={styles.pane}>
      <div class={styles.header}>
        {open && renaming.value ? (
          <RenameInput
            name={open.meta.name}
            class={styles.renameInput}
            wrapperClass={styles.renameWrapper}
            onRename={(name) => renameDocument(open.meta.id, name)}
            onDone={() => {
              renaming.value = false;
            }}
          />
        ) : (
          <button
            type="button"
            class={styles.name}
            disabled={!open}
            title={open ? `${open.meta.name} (double-click to rename)` : ''}
            onDblClick={() => {
              renaming.value = true;
            }}
            onKeyDown={(event) => {
              // Keyboard equivalent of the double-click.
              if (event.key === 'Enter' || event.key === 'F2') {
                event.preventDefault();
                renaming.value = true;
              }
            }}
          >
            {open?.meta.name ?? ''}
          </button>
        )}
        {dirty.value && (
          <span class={styles.dirty} role="status">
            Unsaved changes
          </span>
        )}
        <span class={styles.spacer} />
        <button
          type="button"
          class={styles.save}
          disabled={!open || !dirty.value || saving.value}
          title={`Save (${keyLabel(SAVE.keys[0] ?? [])})`}
          aria-keyshortcuts="Meta+S Control+S"
          onClick={() => void save()}
        >
          {saving.value ? 'Saving…' : 'Save'}
        </button>
      </div>
      {notice.value && (
        <div class={styles.notice} role="alert">
          <span>{notice.value}</span>
          <button
            type="button"
            class={styles.dismiss}
            aria-label="Dismiss"
            onClick={() => {
              notice.value = null;
            }}
          >
            ×
          </button>
        </div>
      )}
      <div class={styles.editor}>
        <Editor />
      </div>
    </div>
  );
}
