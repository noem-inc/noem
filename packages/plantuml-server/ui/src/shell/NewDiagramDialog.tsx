import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { TEMPLATES } from '../documents/templates';
import {
  createDiagram,
  current,
  folders,
  newDialogOpen,
  unusedName,
} from '../workspace';
import styles from './Dialog.module.css';

const DIAGRAM_EXT = /\.(puml|plantuml|pu|iuml|wsd)$/i;

/** The file name the server will use (it adds .puml the same way). */
const fileNameFor = (name: string) =>
  DIAGRAM_EXT.test(name.trim()) ? name.trim() : `${name.trim()}.puml`;

const cleanFolder = (folder: string) =>
  folder
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');

/**
 * Server mode "New diagram": name, folder (existing ones suggested; a new
 * path is created), starter template. Server errors are shown inline.
 */
export function NewDiagramDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const name = useSignal('');
  const folder = useSignal('');
  const template = useSignal(TEMPLATES[0]?.id ?? 'blank');
  const error = useSignal<string | null>(null);
  const busy = useSignal(false);
  const open = newDialogOpen.value;

  useEffect(() => {
    const el = dialog.current;
    if (!el) {
      return;
    }
    if (open && !el.open) {
      // Fresh form: next to the open file, with an unused name.
      const start = current.value?.meta.folder ?? '';
      folder.value = start;
      name.value = unusedName('Untitled', start);
      error.value = null;
      el.showModal();
      nameInput.current?.focus();
      nameInput.current?.select();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const target = cleanFolder(folder.value);
  const isNewFolder = target !== '' && !folders.value.includes(target);
  const path = name.value.trim()
    ? `${target ? `${target}/` : ''}${fileNameFor(name.value)}`
    : '';

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!name.value.trim() || busy.value) {
      return;
    }
    busy.value = true;
    const chosen =
      TEMPLATES.find((t) => t.id === template.value) ?? TEMPLATES[0];
    const message = await createDiagram({
      name: name.value.trim(),
      folder: target,
      content: chosen ? chosen.content(name.value) : '',
    });
    busy.value = false;
    if (message === null) {
      newDialogOpen.value = false;
    } else if (message) {
      error.value = message;
    }
  };

  return (
    <dialog
      ref={dialog}
      class={styles.dialog}
      aria-labelledby="new-diagram-title"
      onClose={() => {
        newDialogOpen.value = false;
      }}
    >
      <form class={styles.body} onSubmit={submit}>
        <h2 id="new-diagram-title" class={styles.title}>
          New diagram
        </h2>

        <label class={styles.field}>
          <span class={styles.label}>Name</span>
          <input
            ref={nameInput}
            class={styles.input}
            value={name.value}
            aria-invalid={error.value ? true : undefined}
            onInput={(event) => {
              name.value = event.currentTarget.value;
              error.value = null;
            }}
          />
        </label>

        <label class={styles.field}>
          <span class={styles.label}>Folder</span>
          <input
            class={styles.input}
            list="new-diagram-folders"
            placeholder="(root folder)"
            value={folder.value}
            onInput={(event) => {
              folder.value = event.currentTarget.value;
              error.value = null;
            }}
          />
          <datalist id="new-diagram-folders">
            {folders.value
              .filter((f) => f !== '')
              .map((f) => (
                <option key={f} value={f} />
              ))}
          </datalist>
          <span class={styles.help}>
            {isNewFolder
              ? `New folder "${target}" will be created.`
              : 'Pick a folder or type a new path, e.g. aws/etl.'}
          </span>
        </label>

        <label class={styles.field}>
          <span class={styles.label}>Template</span>
          <select
            class={styles.input}
            value={template.value}
            onChange={(event) => {
              template.value = event.currentTarget.value;
            }}
          >
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        {error.value ? (
          <p class={styles.error} role="alert">
            {error.value}
          </p>
        ) : (
          <p class={styles.help}>{path ? `Creates ${path}` : ' '}</p>
        )}

        <div class={styles.actions}>
          <button
            type="button"
            class={styles.button}
            onClick={() => {
              newDialogOpen.value = false;
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            class={styles.button}
            data-variant="primary"
            disabled={!name.value.trim() || busy.value}
          >
            {busy.value ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
