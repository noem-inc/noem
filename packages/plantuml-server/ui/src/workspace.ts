import { batch, computed, signal } from '@preact/signals';

import { loadSource, source } from './document';
import { LocalDraftSource } from './documents/local-drafts';
import { detectServer, type ServerInfo } from './documents/mode';
import {
  ConflictError,
  type DocumentMeta,
  type DocumentSource,
} from './documents/types';
import { persistedSignal } from './lib/persisted';

/**
 * The open document and the store it comes from: listing, opening (with the
 * URL hash `#/<id>` as the address), dirty tracking, save / create / rename /
 * delete. Standalone mode uses browser drafts; server mode arrives in Phase 5.
 */

export const STARTER = `@startuml
Alice -> Bob : Hello
Bob --> Alice : Hi!
@enduml
`;

interface OpenDocument {
  meta: DocumentMeta;
  /** Content as last loaded / saved: the baseline for `dirty`. */
  savedContent: string;
  version: string;
}

export const ready = signal(false);
export const server = signal<ServerInfo | null>(null);
export const documents = signal<DocumentMeta[]>([]);
export const current = signal<OpenDocument | null>(null);
export const saving = signal(false);
/** Last failed action, shown until dismissed or the next success. */
export const notice = signal<string | null>(null);
/** Description of the active store, e.g. "Saved in this browser". */
export const storeDescription = signal('');

export const dirty = computed(
  () => !!current.value && source.value !== current.value.savedContent,
);

/** Export file name: `@startuml <name>`, else the document name. */
export const diagramName = computed(() => {
  const fromSource = /^\s*@start\w+[ \t]+([^\s(]+)/m.exec(source.value)?.[1];
  const name = fromSource ?? current.value?.meta.name ?? 'diagram';
  return name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'diagram';
});

const lastOpened = persistedSignal<string | null>(
  'last-document',
  null,
  (v): v is string | null => v === null || typeof v === 'string',
);

let store: DocumentSource = new LocalDraftSource();

export const hrefFor = (id: string) => `#/${encodeURIComponent(id)}`;

function idFromHash(): string | null {
  const hash = location.hash;
  return hash.startsWith('#/') && hash.length > 2
    ? decodeURIComponent(hash.slice(2))
    : null;
}

function report(error: unknown): void {
  notice.value = error instanceof Error ? error.message : String(error);
}

export async function refreshList(): Promise<void> {
  documents.value = await store.list();
}

/**
 * Opens a document. Asks before discarding unsaved changes unless `force`.
 * Returns false when cancelled or failed.
 */
export async function openDocument(
  id: string,
  { force = false } = {},
): Promise<boolean> {
  const open = current.value;
  if (open?.meta.id === id && !force) {
    return true;
  }
  if (
    !force &&
    dirty.value &&
    !confirm(`Discard unsaved changes to "${open?.meta.name}"?`)
  ) {
    return false;
  }
  try {
    const doc = await store.read(id);
    batch(() => {
      current.value = {
        meta: doc.meta,
        savedContent: doc.content,
        version: doc.version,
      };
      loadSource(doc.content);
      notice.value = null;
    });
    lastOpened.value = id;
    if (idFromHash() !== id) {
      history.replaceState(null, '', hrefFor(id));
    }
    return true;
  } catch (error) {
    report(error);
    return false;
  }
}

export async function save({ overwrite = false } = {}): Promise<void> {
  const open = current.value;
  if (!open || saving.value) {
    return;
  }
  const content = source.value;
  saving.value = true;
  try {
    const result = await store.save(
      open.meta.id,
      content,
      overwrite ? undefined : open.version,
    );
    current.value = {
      meta: result.meta,
      savedContent: content,
      version: result.version,
    };
    notice.value = null;
    await refreshList();
  } catch (error) {
    if (
      error instanceof ConflictError &&
      confirm(`${error.message}\n\nOverwrite it with your version?`)
    ) {
      saving.value = false;
      await save({ overwrite: true });
      return;
    }
    report(error);
  } finally {
    saving.value = false;
  }
}

/** Document whose name is being edited inline (new drafts start there). */
export const renamingId = signal<string | null>(null);

/** Creates a document, opens it (new history entry) and starts renaming. */
async function createAndOpen(name: string, content: string): Promise<void> {
  const meta = await store.create({ name, content });
  await refreshList();
  history.pushState(null, '', hrefFor(meta.id));
  await openDocument(meta.id, { force: true });
  renamingId.value = meta.id;
}

/**
 * "+ New" / Ctrl+Alt+N. Asks about unsaved changes *before* creating, so a
 * cancelled prompt leaves no empty draft behind.
 */
export async function newDocument(): Promise<void> {
  const open = current.value;
  if (
    dirty.value &&
    !confirm(`Discard unsaved changes to "${open?.meta.name}"?`)
  ) {
    return;
  }
  try {
    await createAndOpen('Untitled', STARTER);
  } catch (error) {
    report(error);
  }
}

export async function renameDocument(id: string, name: string): Promise<void> {
  try {
    const meta = await store.rename(id, name);
    const open = current.value;
    if (open?.meta.id === id) {
      current.value = { ...open, meta: { ...open.meta, name: meta.name } };
    }
    await refreshList();
  } catch (error) {
    report(error);
  }
}

export async function deleteDocument(id: string): Promise<void> {
  try {
    await store.delete(id);
    await refreshList();
    if (current.value?.meta.id === id) {
      const next = documents.value[0];
      if (next) {
        await openDocument(next.id, { force: true });
      } else {
        current.value = null;
        await createAndOpen('Untitled', STARTER);
      }
    }
  } catch (error) {
    report(error);
  }
}

async function onHashChange(): Promise<void> {
  const id = idFromHash();
  const open = current.value;
  if (!id || id === open?.meta.id) {
    return;
  }
  if (!(await openDocument(id)) && open) {
    // Cancelled or failed: put the address back to what is shown.
    history.replaceState(null, '', hrefFor(open.meta.id));
  }
}

export async function initWorkspace(): Promise<void> {
  server.value = await detectServer();
  // Phase 5: use the server's file store when server.value is set.
  store = new LocalDraftSource();
  storeDescription.value = store.description;
  store.subscribe(() => void refreshList());

  await refreshList();
  if (documents.value.length === 0) {
    await store.create({ name: 'Untitled', content: STARTER });
    await refreshList();
  }

  window.addEventListener('hashchange', () => void onHashChange());
  // Page-wide shortcuts (capture phase: run first, wherever focus is).
  // Cmd/Ctrl+S saves and never opens the browser's "Save page" dialog.
  window.addEventListener(
    'keydown',
    (event) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      } else if (
        // Ctrl+Alt+N (Ctrl+Option+N on Mac): Cmd/Ctrl+N never reaches pages.
        // `code`, not `key`: Option changes the typed character on Mac.
        event.ctrlKey &&
        event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        event.code === 'KeyN'
      ) {
        event.preventDefault();
        void newDocument();
      }
    },
    { capture: true },
  );
  window.addEventListener('beforeunload', (event) => {
    if (dirty.value) {
      event.preventDefault();
    }
  });

  const exists = (id: string | null): id is string =>
    !!id && documents.value.some((d) => d.id === id);
  const hashId = idFromHash();
  const target = exists(hashId)
    ? hashId
    : exists(lastOpened.value)
      ? lastOpened.value
      : documents.value[0]?.id;
  if (target) {
    await openDocument(target, { force: true });
  }
  ready.value = true;
}
