import { batch, computed, signal } from '@preact/signals';

import {
  loadSource,
  reloadSource,
  rerender,
  revealLine,
  source,
  svg,
} from './document';
import { LocalDraftSource } from './documents/local-drafts';
import { detectServer, type ServerInfo } from './documents/mode';
import { ServerFileSource } from './documents/server-files';
import {
  ConflictError,
  type DocumentMeta,
  type DocumentSource,
  type IncludeGraph,
  NotFoundError,
  type SearchResult,
  type StoreChange,
} from './documents/types';
import type { MacroSources } from './editor/macros';
import { choose } from './lib/choice';
import { copyPng, copyText } from './lib/clipboard';
import { persistedSignal } from './lib/persisted';
import { svgToPng } from './preview/export';
import { expandIncludes } from './render/expand-includes';
import { renderedIncludes, setFileLoader } from './render/file-loader';
import {
  dirOf,
  fetchedInclude,
  findIncluded,
  resolveIncludePath,
  serverIncludeLoader,
} from './render/includes';
import { libraryLines } from './render/library';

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
/** Nothing can be edited or saved (server started with --read-only). */
export const readOnly = computed(() => server.value?.readOnly ?? false);
export const documents = signal<DocumentMeta[]>([]);
/** Folders new documents can go in ("" = root); server mode only. */
export const folders = signal<string[]>(['']);
/** "New diagram" dialog (server mode). */
export const newDialogOpen = signal(false);
export const current = signal<OpenDocument | null>(null);
export const saving = signal(false);
/**
 * The open file vs. disk (server mode, from live updates): changed while
 * there are unsaved edits, or removed. null = in sync / nothing known.
 */
export const diskState = signal<'changed' | 'removed' | null>(null);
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
  void refreshIncludes(); // the list does not wait for it
}

const includeGraph = signal<IncludeGraph>({ usedBy: {}, broken: {} });
let includesRequest = 0;

/** On failure the last known graph stays; the next refresh tries again. */
async function refreshIncludes(): Promise<void> {
  const request = ++includesRequest;
  const graph = await store.includes?.().catch(() => undefined);
  if (graph && request === includesRequest) {
    includeGraph.value = graph;
  }
}

/** Ids of the documents that include this one directly. */
export const usersOf = (id: string): string[] =>
  includeGraph.value.usedBy[id] ?? [];

/** Include paths in this document (as saved) that lead to no file. */
export const brokenIncludesOf = (id: string): string[] =>
  includeGraph.value.broken[id] ?? [];

const MAX_USERS_NAMED = 8;

/**
 * Asks before an action that breaks the includes of other documents.
 * undefined: nothing includes this one, so nothing was asked.
 */
async function confirmBreaking(
  id: string,
  title: string,
  action: string,
): Promise<boolean | undefined> {
  await refreshIncludes();
  const users = usersOf(id);
  if (users.length === 0) {
    return undefined;
  }
  const named = users.slice(0, MAX_USERS_NAMED);
  const more = users.length - named.length;
  const answer = await choose({
    title,
    message: [
      `${users.length === 1 ? 'This file includes it and' : `These ${users.length} files include it and`} will stop rendering correctly until updated:`,
      '',
      ...named,
      ...(more > 0 ? [`and ${more} more`] : []),
    ].join('\n'),
    options: [
      { id: 'cancel', label: 'Cancel' },
      { id: 'continue', label: action, variant: 'danger' },
    ],
  });
  return answer === 'continue';
}

/**
 * Opens a document. Asks before discarding unsaved changes unless `force`.
 * Returns false when cancelled or failed. `push`: the browser's Back button
 * returns to the document open now.
 */
export async function openDocument(
  id: string,
  { force = false, push = false } = {},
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
      diskState.value = null;
    });
    lastOpened.value = id;
    if (idFromHash() !== id) {
      if (push) {
        history.pushState(null, '', hrefFor(id));
      } else {
        history.replaceState(null, '', hrefFor(id));
      }
    }
    return true;
  } catch (error) {
    report(error);
    return false;
  }
}

/** Lines containing the text, in the saved files (none for drafts). */
export async function searchContents(
  query: string,
  signal: AbortSignal,
): Promise<SearchResult> {
  return (
    (await store.search?.(query, signal)) ?? { files: [], truncated: false }
  );
}

/** Files the open document can include; null when there are none (drafts). */
export function includeFiles(): { paths: string[]; open: string } | null {
  const open = current.value;
  return server.value && open
    ? { paths: documents.value.map((d) => d.id), open: open.meta.id }
    : null;
}

/** Where the editor finds the macros that the open document includes. */
export const macroSources: MacroSources = {
  library: libraryLines,
  // peek: the editor also asks from inside its effects.
  local: (path, from) =>
    server.peek()
      ? fetchedInclude(
          from === null ? (current.peek()?.meta.folder ?? '') : dirOf(from),
          path,
        )
      : undefined,
};

/** Opens the file a local `!include` in the open document names. */
export async function openInclude(path: string): Promise<void> {
  const open = current.value;
  if (!open) {
    return;
  }
  if (!server.value) {
    notice.value = `Cannot open "${path}": local files are only available when running the server.`;
    return;
  }
  try {
    const id = resolveIncludePath(open.meta.folder ?? '', path);
    // Checked first: no "discard changes?" for a file that is not there.
    if (!documents.value.some((d) => d.id === id)) {
      throw new Error(`"${id}" is not in the diagram list`);
    }
    await openDocument(id, { push: true });
  } catch (error) {
    notice.value = `Cannot open "${path}": ${error instanceof Error ? error.message : String(error)}.`;
  }
}

/** The document an error's `file` (as the engine names it) refers to. */
export function errorDocument(file: string): string | null {
  const open = current.value;
  const id = open && findIncluded(file, open.meta.id, renderedIncludes());
  return id && documents.value.some((d) => d.id === id) ? id : null;
}

/**
 * Opens a document with the cursor on a line (an error in an include, a
 * search result), selecting `text` in it if given.
 */
export async function openAtLine(
  id: string,
  line: number,
  text?: string,
): Promise<void> {
  if (await openDocument(id, { push: true })) {
    revealLine.value = { line, text };
  }
}

export async function save({ overwrite = false } = {}): Promise<void> {
  const open = current.value;
  if (!open || saving.value || readOnly.value) {
    return;
  }
  if (diskState.value === 'removed') {
    await recreateOpen();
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
    diskState.value = null;
    await refreshList();
  } catch (error) {
    if (error instanceof ConflictError) {
      saving.value = false;
      diskState.value = null; // the conflict dialog takes over
      await resolveConflict(error.message);
      return;
    }
    report(error);
  } finally {
    saving.value = false;
    if (syncAfterSave) {
      syncAfterSave = false;
      void syncOpen();
    }
  }
}

/**
 * Copies the edited text; in server mode with local includes inlined, so it
 * renders in any PlantUML editor. Returns whether something was copied.
 */
export async function copyCode(): Promise<boolean> {
  const open = current.value;
  if (!open) {
    return false;
  }
  const text = source.value;
  const expanded = server.value
    ? expandIncludes(
        text,
        serverIncludeLoader(() => open.meta.folder ?? ''),
      )
    : Promise.resolve({ text, unresolved: [] });
  try {
    await copyText(expanded.then((result) => result.text));
    const { unresolved } = await expanded;
    notice.value = unresolved.length
      ? `Copied, but these lines could not be inlined and were left as they are: ${unresolved.join(', ')}`
      : null;
    return true;
  } catch (error) {
    report(error);
    return false;
  }
}

/** Copies the shown diagram as a PNG. Returns whether it was copied. */
export async function copyImage(): Promise<boolean> {
  if (!svg.value) {
    return false;
  }
  try {
    await copyPng(svgToPng(svg.value));
    notice.value = null;
    return true;
  } catch (error) {
    report(error);
    return false;
  }
}

/** "Save to recreate": the open file was deleted on disk. */
async function recreateOpen(): Promise<void> {
  const open = current.value;
  if (!open) {
    return;
  }
  const content = source.value;
  saving.value = true;
  try {
    const meta = await store.create({
      // With the extension, so an .iuml stays an .iuml.
      name: `${open.meta.name}${open.meta.ext ?? ''}`,
      folder: open.meta.folder ?? '',
      content,
    });
    const doc = await store.read(meta.id);
    current.value = {
      meta: doc.meta,
      savedContent: content,
      version: doc.version,
    };
    if (meta.id !== open.meta.id) {
      history.replaceState(null, '', hrefFor(meta.id));
    }
    diskState.value = null;
    notice.value = null;
    await refreshList();
  } catch (error) {
    report(error);
  } finally {
    saving.value = false;
  }
}

// --- Live updates (server mode; see documents/server-events.ts) ----------

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
/** Coalesces bursts of events into one list request. */
function scheduleRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshList().catch(() => undefined); // offline: the next event retries
  }, 150);
}

let syncing = false;
let syncAgain = false;
let syncAfterSave = false;

/**
 * Compares the open file with disk. Clean -> reload in place (cursor and
 * scroll kept); unsaved edits -> "changed on disk" banner; gone -> banner.
 * Runs one at a time; a save in flight defers it (its own write is not a
 * change from elsewhere).
 */
async function syncOpen(): Promise<void> {
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  try {
    do {
      syncAgain = false;
      await syncOnce();
    } while (syncAgain);
  } finally {
    syncing = false;
  }
}

async function syncOnce(): Promise<void> {
  if (saving.value) {
    syncAfterSave = true;
    return;
  }
  const open = current.value;
  if (!open) {
    return;
  }
  let doc: Awaited<ReturnType<DocumentSource['read']>>;
  try {
    doc = await store.read(open.meta.id);
  } catch (error) {
    if (
      error instanceof NotFoundError &&
      current.value?.meta.id === open.meta.id
    ) {
      diskState.value = 'removed';
    }
    return; // other failures (offline): leave things as they are
  }
  const now = current.value;
  if (!now || now.meta.id !== open.meta.id || saving.value) {
    return; // switched files or started saving meanwhile
  }
  if (doc.version === now.version) {
    diskState.value = null;
    return;
  }
  if (dirty.value) {
    diskState.value = 'changed';
    return;
  }
  batch(() => {
    current.value = {
      meta: doc.meta,
      savedContent: doc.content,
      version: doc.version,
    };
    reloadSource(doc.content);
    diskState.value = null;
  });
}

function onStoreChange(change: StoreChange): void {
  scheduleRefresh();
  const open = current.value;
  if (!open) {
    return;
  }
  const includes = renderedIncludes();
  if (change.kind === 'list' || change.kind === 'resync') {
    // Folder changes or missed events: includes may resolve differently.
    if (includes.size > 0) {
      rerender();
    }
    if (change.kind === 'resync') {
      void syncOpen();
    }
  } else if (change.id !== open.meta.id) {
    // Another file: the list refresh covers it, unless the diagram
    // includes it (directly or through another include).
    if (includes.has(change.id)) {
      rerender();
    }
  } else if (change.kind === 'removed') {
    if (!saving.value) {
      diskState.value = 'removed';
    }
  } else if (change.version !== null && change.version === open.version) {
    // Our own save (or the same bytes back): nothing to do.
    if (diskState.value === 'removed') {
      diskState.value = null;
    }
  } else {
    void syncOpen();
  }
}

/** Banner "Keep mine": hide it; the next save asks (conflict dialog). */
export function keepMine(): void {
  diskState.value = null;
}

/** Banner "Reload": load the disk version, dropping unsaved edits. */
export async function reloadFromDisk(): Promise<void> {
  const open = current.value;
  if (open) {
    await openDocument(open.meta.id, { force: true });
  }
}

/** Banner "Close" for a file deleted on disk: open another, or nothing. */
export async function closeRemoved(): Promise<void> {
  const open = current.value;
  const next = documents.value.find((d) => d.id !== open?.meta.id);
  if (next) {
    history.replaceState(null, '', hrefFor(next.id));
    await openDocument(next.id, { force: true });
  } else {
    closeDocument();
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

/** Shows the name input of a list item. */
export function startRenaming(id: string): void {
  if (!readOnly.value) {
    renamingId.value = id;
  }
}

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
  if (readOnly.value) {
    return;
  }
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
  if (
    (await confirmBreaking(id, `Rename "${id}"?`, 'Rename anyway')) === false
  ) {
    return null;
  }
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

/** Deletes a document after asking. */
export async function askToDelete({ id, name }: DocumentMeta): Promise<void> {
  const title = server.value
    ? `Move "${id}" to the Trash?`
    : `Delete "${name}"? This cannot be undone.`;
  if ((await confirmBreaking(id, title, 'Move to Trash')) ?? confirm(title)) {
    await deleteDocument(id);
  }
}

async function deleteDocument(id: string): Promise<void> {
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
    diskState.value = null;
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
  store.subscribe(onStoreChange);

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
