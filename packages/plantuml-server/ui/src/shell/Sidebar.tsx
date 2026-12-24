import { useComputed, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { matchedText } from '../documents/types';
import { keyLabel } from '../lib/platform';
import { NEW_DRAFT } from '../lib/shortcuts';
import {
  documents,
  hrefFor,
  newDocument,
  openAtLine,
  readOnly,
  server,
  startRenaming,
  storeDescription,
  storeTitle,
} from '../workspace';
import { ContentMatches } from './ContentMatches';
import { useContentSearch } from './content-search';
import { DocumentItem } from './DocumentItem';
import { collapsedFolders, FileTree, setCollapsed } from './FileTree';
import { buildTree, filterDocuments, folderPaths } from './file-tree';
import styles from './Sidebar.module.css';

const resultId = (index: number) => `sidebar-result-${index}`;

/** Visible, focusable rows (folder buttons and document links), in order. */
function rowsIn(list: HTMLElement | null): HTMLElement[] {
  return list ? [...list.querySelectorAll<HTMLElement>('[data-row]')] : [];
}

/**
 * Tree keyboard support (on the list): Up/Down/Home/End move between rows,
 * Right expands a folder (or enters it), Left collapses it or goes to the
 * parent folder, F2 renames the focused document, Escape returns to the
 * filter.
 */
function onTreeKeyDown(
  event: KeyboardEvent,
  list: HTMLElement | null,
  filter: HTMLInputElement | null,
): void {
  const rows = rowsIn(list);
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-row]');
  const index = row ? rows.indexOf(row) : -1;
  if (index === -1) {
    return;
  }
  const focus = (i: number) =>
    rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus();
  const isFolder = row?.dataset.row === 'folder';
  const expanded = row?.getAttribute('aria-expanded') === 'true';
  const parentRow = () =>
    rows.find(
      (r) =>
        r.dataset.row === 'folder' && r.dataset.path === row?.dataset.parent,
    );

  switch (event.key) {
    case 'ArrowDown':
      focus(index + 1);
      break;
    case 'ArrowUp':
      focus(index - 1);
      break;
    case 'Home':
      focus(0);
      break;
    case 'End':
      focus(rows.length - 1);
      break;
    case 'ArrowRight':
      if (isFolder && !expanded && row?.dataset.path !== undefined) {
        setCollapsed(row.dataset.path, false);
      } else if (isFolder) {
        focus(index + 1);
      }
      break;
    case 'ArrowLeft':
      if (isFolder && expanded && row?.dataset.path !== undefined) {
        setCollapsed(row.dataset.path, true);
      } else {
        parentRow()?.focus();
      }
      break;
    case 'F2':
      // Rename the focused document (the row's buttons are not tabbable).
      if (row?.dataset.id) {
        startRenaming(row.dataset.id);
      }
      break;
    case 'Escape':
      filter?.focus();
      break;
    default:
      return;
  }
  event.preventDefault();
}

/**
 * Document list. Drafts: a flat list. Server: a folder tree; while filtering,
 * a flat list of matches (name or path) with the folder shown, then the lines
 * inside files that contain the text.
 */
export function Sidebar() {
  const filter = useSignal('');
  const highlight = useSignal(0);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const isServer = server.value !== null;
  const query = filter.value.trim();
  const tree = useComputed(() => buildTree(documents.value));
  const results = useComputed(() =>
    filterDocuments(documents.value, filter.value),
  );
  const allFolders = useComputed(() => folderPaths(tree.value));
  const anyOpen = allFolders.value.some(
    (path) => !collapsedFolders.value.includes(path),
  );
  const filtering = query !== '';
  const shown = filtering ? results.value : documents.value;
  const search = useContentSearch(isServer ? query : '');
  // Results of an earlier query are still shown, but the keyboard skips them.
  const lines = search.pending
    ? []
    : search.files.flatMap(({ path, matches }) =>
        matches.map((match) => ({ path, match })),
      );
  const rowCount = shown.length + (filtering ? lines.length : 0);
  const current = Math.min(highlight.value, Math.max(0, rowCount - 1));

  // Keys on the rows (links / folder buttons) bubble up. Listen on the
  // <nav> root, which is never replaced, and look the list up per event
  // (a listener on an inner element can end up on a node Preact reused).
  useEffect(() => {
    const el = nav.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (list.current?.contains(event.target as Node)) {
        onTreeKeyDown(event, list.current, input.current);
      }
    };
    el?.addEventListener('keydown', onKeyDown);
    return () => el?.removeEventListener('keydown', onKeyDown);
  }, []);

  const onFilterKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && filter.value) {
      event.preventDefault();
      filter.value = '';
      highlight.value = 0;
    } else if (
      filtering &&
      (event.key === 'ArrowDown' || event.key === 'ArrowUp')
    ) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      highlight.value = Math.max(0, Math.min(rowCount - 1, current + step));
      document
        .getElementById(resultId(highlight.value))
        ?.scrollIntoView({ block: 'nearest' });
    } else if (filtering && event.key === 'Enter') {
      const doc = shown[current];
      const found = lines[current - shown.length];
      if (doc) {
        event.preventDefault();
        location.hash = hrefFor(doc.id);
      } else if (found) {
        event.preventDefault();
        const { path, match } = found;
        void openAtLine(path, match.line, matchedText(match));
      }
    } else if (!filtering && event.key === 'ArrowDown') {
      event.preventDefault();
      rowsIn(list.current)[0]?.focus();
    }
  };

  const noun = isServer ? 'diagram' : 'draft';
  const count = documents.value.length;

  return (
    <nav
      ref={nav}
      class={styles.sidebar}
      aria-label={storeTitle.value || 'Documents'}
    >
      <div class={styles.header}>
        <h2 class={styles.heading} title={storeDescription.value}>
          {storeTitle.value}
        </h2>
        {!readOnly.value && (
          <button
            type="button"
            class={styles.newButton}
            title={`New ${noun} (${keyLabel(NEW_DRAFT.keys[0] ?? [])})`}
            aria-keyshortcuts="Control+Alt+N"
            onClick={() => void newDocument()}
          >
            + New
          </button>
        )}
      </div>
      {isServer ? (
        <div key="summary" class={styles.summary}>
          <p class={styles.hint}>
            {count} {noun}
            {count === 1 ? '' : 's'}
          </p>
          {allFolders.value.length > 0 && (
            <button
              type="button"
              class={styles.textButton}
              disabled={filtering}
              title={
                filtering
                  ? 'Clear the filter to see the folder tree'
                  : undefined
              }
              onClick={() => {
                collapsedFolders.value = anyOpen ? allFolders.value : [];
              }}
            >
              {anyOpen ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>
      ) : (
        <p key="description" class={styles.hint}>
          {storeDescription.value}
        </p>
      )}
      <input
        ref={input}
        type="search"
        class={styles.filter}
        placeholder={isServer ? 'Filter by name or text' : 'Filter drafts'}
        aria-label={isServer ? 'Filter diagrams' : 'Filter drafts'}
        aria-controls="sidebar-list"
        aria-activedescendant={
          filtering && rowCount > 0 ? resultId(current) : undefined
        }
        value={filter.value}
        onInput={(event) => {
          filter.value = event.currentTarget.value;
          highlight.value = 0;
        }}
        onKeyDown={onFilterKeyDown}
      />
      <div ref={list} id="sidebar-list" class={styles.scroll}>
        {isServer && !filtering ? (
          <FileTree root={tree.value} />
        ) : (
          <ul class={styles.list}>
            {shown.map((doc, index) => (
              <DocumentItem
                key={doc.id}
                doc={doc}
                variant={isServer ? 'result' : 'draft'}
                id={filtering ? resultId(index) : undefined}
                highlighted={filtering && index === current}
              />
            ))}
          </ul>
        )}
        {filtering && (
          <ContentMatches
            search={search}
            firstIndex={shown.length}
            highlighted={current}
            rowId={resultId}
          />
        )}
        {shown.length === 0 && search.files.length === 0 && !search.failed && (
          <p class={styles.hint}>
            {filtering
              ? search.pending
                ? 'Searching…'
                : 'Nothing matches.'
              : isServer
                ? 'No diagrams in this folder yet.'
                : 'No drafts yet.'}
          </p>
        )}
      </div>
    </nav>
  );
}
