import { batch, computed, signal } from '@preact/signals';

import { loadSource, source } from './document';
import { LocalDraftSource } from './documents/local-drafts';
import { detectServer, type ServerInfo } from './documents/mode';
import { ServerFileSource } from './documents/server-files';
import {
  ConflictError,
  type DocumentMeta,
  type DocumentSource,
} from './documents/types';
import { choose } from './lib/choice';
import { persistedSignal } from './lib/persisted';
import { setFileLoader } from './render/file-loader';
import { serverIncludeLoader } from './render/includes';

/**
 * The open document and the store it comes from: listing, opening (with the
 * URL hash `#/<id>` as the address), dirty tracking, save / create / rename /
 * delete. Standalone mode uses browser drafts; server mode uses the files
 * under the server's root (ids are paths, so a rename changes the id).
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
/** Folders new documents can go in ("" = root); server mode only. */
export const folders = signal<string[]>(['']);
/** "New diagram" dialog (server mode). */
export const newDialogOpen = signal(false);
export const current = signal<OpenDocument | null>(null);
export const saving = signal(false);
/** Last failed action, shown until dismissed or the next success. */
export const notice = signal<string | null>(null);
/** Sidebar heading of the active store ("Drafts" / root folder name). */
export const storeTitle = signal('');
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

/** `#/<id>`, each path segment encoded (server ids keep readable slashes). */
export const hrefFor = (id: string) =>
  `#/${id.split('/').map(encodeURIComponent).join('/')}`;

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
  if (store.folders) {
    folders.value = await store.folders();
  }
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
    if (error instanceof ConflictError) {
      saving.value = false;
      await resolveConflict(error.message);
      return;
    }
    report(error);
  } finally {
    saving.value = false;
  }
}

/**
 * Save hit a newer version (other tab / changed on disk): reload theirs,
 * overwrite with ours, or keep editing (nothing saved, notice shown).
 */
async function resolveConflict(message: string): Promise<void> {
  const answer = await choose({
    title: 'Changed since you opened it',
    message: `${message}\n\nReloading discards your unsaved changes. Overwriting replaces the other version with yours.`,
    options: [
      { id: 'keep', label: 'Keep editing' },
      { id: 'reload', label: 'Reload', variant: 'danger' },
      { id: 'overwrite', label: 'Overwrite', variant: 'primary' },
    ],
  });
  if (answer === 'overwrite') {
    await save({ overwrite: true });
  } else if (answer === 'reload') {
    const open = current.value;
    if (open) {
      await openDocument(open.meta.id, { force: true });
    }
  } else {
    notice.value = `${message} Not saved: reload or overwrite when ready.`;
  }
}

/** Document whose name is being edited inline (new drafts start there). */
export const renamingId = signal<string | null>(null);

/** Creates a document, opens it (new history entry) and starts renaming. */
async function createAndOpen(
  name: string,
  content: string,
  folder?: string,
): Promise<void> {
  const meta = await store.create({ name, content, folder });
  await refreshList();
  history.pushState(null, '', hrefFor(meta.id));
  await openDocument(meta.id, { force: true });
  renamingId.value = meta.id;
}

/**
 * "+ New" / Ctrl+Alt+N. Server mode opens the "New diagram" dialog. Drafts
 * are created right away; unsaved changes are asked about *before*
 * creating, so a cancelled prompt leaves no empty draft behind.
 */
export async function newDocument(): Promise<void> {
  if (store.kind === 'server') {
    newDialogOpen.value = true;
    return;
  }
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

/** "Untitled", "Untitled 2", ... not yet taken in `folder`. */
export function unusedName(base: string, folder = ''): string {
  const taken = new Set(
    documents.value
      .filter((d) => (d.folder ?? '') === folder)
      .map((d) => d.name.toLowerCase()),
  );
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) {
    name = `${base} ${n}`;
  }
  return name;
}

/**
 * "New diagram" dialog: creates the file and opens it. Resolves with an
 * error message to show in the dialog, "" when the user cancelled the
 * discard prompt, or null on success.
 */
export async function createDiagram(input: {
  name: string;
  folder: string;
  content: string;
}): Promise<string | null> {
  const open = current.value;
  if (
    dirty.value &&
    !confirm(`Discard unsaved changes to "${open?.meta.name}"?`)
  ) {
    return '';
  }
  try {
    const meta = await store.create(input);
    await refreshList();
    history.pushState(null, '', hrefFor(meta.id));
    await openDocument(meta.id, { force: true });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Resolves with the error message to show next to the name, or null. */
export async function renameDocument(
  id: string,
  name: string,
): Promise<string | null> {
  try {
    const meta = await store.rename(id, name);
    const open = current.value;
    if (open?.meta.id === id) {
      // Content is unchanged, so the version (ETag) still holds.
      current.value = { ...open, meta: { ...open.meta, ...meta } };
      if (meta.id !== id) {
        lastOpened.value = meta.id;
        history.replaceState(null, '', hrefFor(meta.id));
      }
    }
    await refreshList();
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export async function deleteDocument(id: string): Promise<void> {
  try {
    const open = current.value;
    // The open document: only if unchanged since loaded (server: If-Match).
    await store.delete(id, open?.meta.id === id ? open.version : undefined);
    await refreshList();
    if (open?.meta.id === id) {
      const next = documents.value[0];
      if (next) {
        await openDocument(next.id, { force: true });
      } else if (store.kind === 'server') {
        closeDocument();
      } else {
        current.value = null;
        await createAndOpen('Untitled', STARTER);
      }
    }
  } catch (error) {
    report(error);
  }
}

/** Nothing open (server mode with no files, or the file disappeared). */
function closeDocument(): void {
  batch(() => {
    current.value = null;
    loadSource('');
  });
  history.replaceState(null, '', location.pathname + location.search);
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
  // Server mode shows only the root's files; drafts stay a standalone thing.
  store = server.value
    ? new ServerFileSource(server.value.root)
    : new LocalDraftSource();
  if (server.value) {
    // Includes resolve against the open file's folder.
    setFileLoader(serverIncludeLoader(() => current.value?.meta.folder ?? ''));
  }
  storeTitle.value = store.title;
  storeDescription.value = store.description;
  store.subscribe(() => void refreshList());

  try {
    await refreshList();
  } catch (error) {
    report(error);
  }
  // Drafts: never start empty. Server: an empty root stays empty (no file
  // is written until the user asks).
  if (store.kind === 'drafts' && documents.value.length === 0) {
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
