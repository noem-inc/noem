import { useSignal } from '@preact/signals';

import type { DocumentMeta } from '../documents/types';
import { keyLabel } from '../lib/platform';
import { now, relativeTime } from '../lib/relative-time';
import { NEW_DRAFT } from '../lib/shortcuts';
import {
  current,
  deleteDocument,
  dirty,
  documents,
  hrefFor,
  newDocument,
  renameDocument,
  renamingId,
  server,
  storeDescription,
  storeTitle,
} from '../workspace';
import { RenameInput } from './RenameInput';
import styles from './Sidebar.module.css';

const isServer = () => server.value !== null;

function DraftItem({ doc }: { doc: DocumentMeta }) {
  const active = current.value?.meta.id === doc.id;

  if (renamingId.value === doc.id) {
    return (
      <li class={styles.item} data-active={active}>
        <RenameInput
          name={doc.name}
          class={styles.renameInput}
          onRename={(name) => void renameDocument(doc.id, name)}
          onDone={() => {
            renamingId.value = null;
          }}
        />
      </li>
    );
  }

  return (
    <li class={styles.item} data-active={active}>
      <a
        class={styles.link}
        href={hrefFor(doc.id)}
        aria-current={active ? 'page' : undefined}
        onDblClick={(event) => {
          event.preventDefault();
          renamingId.value = doc.id;
        }}
      >
        <span class={styles.name}>
          {doc.name}
          {active && dirty.value && (
            <span class={styles.dirty} title="Unsaved changes">
              {' '}
              ●
            </span>
          )}
        </span>
        <span class={styles.time}>
          {doc.folder ? `${doc.folder} · ` : ''}
          {relativeTime(doc.updatedAt, now.value)}
        </span>
      </a>
      <span class={styles.actions}>
        <button
          type="button"
          class={styles.action}
          title="Rename"
          aria-label={`Rename ${doc.name}`}
          onClick={() => {
            renamingId.value = doc.id;
          }}
        >
          ✎
        </button>
        <button
          type="button"
          class={styles.action}
          title={isServer() ? 'Move to Trash' : 'Delete'}
          aria-label={`${isServer() ? 'Move to Trash' : 'Delete'} ${doc.name}`}
          onClick={() => {
            const question = isServer()
              ? `Move "${doc.id}" to the Trash?`
              : `Delete "${doc.name}"? This cannot be undone.`;
            if (confirm(question)) {
              void deleteDocument(doc.id);
            }
          }}
        >
          ×
        </button>
      </span>
    </li>
  );
}

/** Document list: filter, new, open (links), rename, delete. */
export function Sidebar() {
  const filter = useSignal('');
  const query = filter.value.trim().toLowerCase();
  const shown = query
    ? documents.value.filter((d) => d.id.toLowerCase().includes(query))
    : documents.value;

  return (
    <nav class={styles.sidebar} aria-label={storeTitle.value || 'Documents'}>
      <div class={styles.header}>
        <h2 class={styles.heading} title={storeDescription.value}>
          {storeTitle.value}
        </h2>
        <button
          type="button"
          class={styles.newButton}
          title={`${isServer() ? 'New diagram' : 'New draft'} (${keyLabel(NEW_DRAFT.keys[0] ?? [])})`}
          aria-keyshortcuts="Control+Alt+N"
          onClick={() => void newDocument()}
        >
          + New
        </button>
      </div>
      <p class={styles.hint}>{storeDescription.value}</p>
      <input
        type="search"
        class={styles.filter}
        placeholder={isServer() ? 'Filter diagrams' : 'Filter drafts'}
        aria-label={isServer() ? 'Filter diagrams' : 'Filter drafts'}
        value={filter.value}
        onInput={(event) => {
          filter.value = event.currentTarget.value;
        }}
      />
      <ul class={styles.list}>
        {shown.map((doc) => (
          <DraftItem key={doc.id} doc={doc} />
        ))}
      </ul>
      {shown.length === 0 && (
        <p class={styles.hint}>
          {query
            ? 'Nothing matches.'
            : isServer()
              ? 'No diagrams in this folder yet.'
              : 'No drafts yet.'}
        </p>
      )}
    </nav>
  );
}
