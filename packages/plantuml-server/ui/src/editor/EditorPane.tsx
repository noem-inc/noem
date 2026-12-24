import { useSignal } from '@preact/signals';

import { IconPanel, IconsButton } from '../icons/IconPanel';
import { iconsOpen } from '../icons/icons';
import { keyLabel } from '../lib/platform';
import { SAVE } from '../lib/shortcuts';
import { RenameInput } from '../shell/RenameInput';
import {
  closeRemoved,
  current,
  dirty,
  diskState,
  keepMine,
  notice,
  readOnly,
  reloadFromDisk,
  renameDocument,
  save,
  saving,
} from '../workspace';
import { CopyButton } from './CopyButton';
import { Editor } from './Editor';
import styles from './EditorPane.module.css';
import { UsedBy } from './UsedBy';

/** Editor with a header: document name, unsaved marker, Save. */
export function EditorPane() {
  const open = current.value;
  const renaming = useSignal(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc from anywhere inside
    <div
      class={styles.pane}
      onKeyDown={(event) => {
        // The editor uses Esc first, for its own popups.
        if (event.key === 'Escape' && !event.defaultPrevented) {
          iconsOpen.value = false;
        }
      }}
    >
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
            disabled={!open || readOnly.value}
            title={
              open && !readOnly.value
                ? `${open.meta.name} (double-click to rename)`
                : open?.meta.name
            }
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
        {open && <UsedBy id={open.meta.id} />}
        {open && !readOnly.value && <IconsButton class={styles.copy} />}
        <CopyButton />
        {!readOnly.value && (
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
        )}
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
      {open && diskState.value === 'changed' && (
        <div class={styles.disk} role="status">
          <span>
            Changed on disk. Your unsaved edits are kept; saving will ask before
            replacing the other version.
          </span>
          <button
            type="button"
            class={styles.diskButton}
            onClick={() => void reloadFromDisk()}
          >
            Reload
          </button>
          <button type="button" class={styles.diskButton} onClick={keepMine}>
            Keep mine
          </button>
        </div>
      )}
      {open && diskState.value === 'removed' && (
        <div class={styles.disk} role="status">
          <span>Deleted or renamed on disk.</span>
          {!readOnly.value && (
            <button
              type="button"
              class={styles.diskButton}
              onClick={() => void save()}
            >
              Save to recreate
            </button>
          )}
          <button
            type="button"
            class={styles.diskButton}
            onClick={() => void closeRemoved()}
          >
            Close
          </button>
        </div>
      )}
      <div class={styles.editor}>
        <Editor />
      </div>
      {open && !readOnly.value && iconsOpen.value && <IconPanel />}
    </div>
  );
}
