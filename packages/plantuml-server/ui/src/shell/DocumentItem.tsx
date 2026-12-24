import type { DocumentMeta } from '../documents/types';
import { now, relativeTime } from '../lib/relative-time';
import {
  askToDelete,
  brokenIncludesOf,
  current,
  dirty,
  hrefFor,
  readOnly,
  renameDocument,
  renamingId,
  server,
  startRenaming,
} from '../workspace';
import { RenameInput } from './RenameInput';
import styles from './Sidebar.module.css';

interface DocumentItemProps {
  doc: DocumentMeta;
  /**
   * draft: name + relative time. tree: name only (indented by `depth`).
   * result: name + folder path (filter results).
   */
  variant: 'draft' | 'tree' | 'result';
  depth?: number;
  /** Filter results: the row Enter would open (aria-activedescendant). */
  highlighted?: boolean;
  /** DOM id, for aria-activedescendant. */
  id?: string;
  /** Tree: path of the parent folder row (ArrowLeft target). */
  parentFolder?: string;
}

const isServer = () => server.value !== null;

/** One document row: link to open it, rename (double-click) and delete. */
export function DocumentItem({
  doc,
  variant,
  depth = 0,
  highlighted = false,
  id,
  parentFolder,
}: DocumentItemProps) {
  const active = current.value?.meta.id === doc.id;
  const indent = { '--depth': depth };

  if (renamingId.value === doc.id) {
    return (
      <li class={styles.item} data-active={active} style={indent}>
        <RenameInput
          name={doc.name}
          class={styles.renameInput}
          onRename={(name) => renameDocument(doc.id, name)}
          onDone={() => {
            renamingId.value = null;
          }}
        />
      </li>
    );
  }

  // Non-default extensions are shown (".iuml", ".wsd"); ".puml" is implied.
  const ext = doc.ext && doc.ext !== '.puml' ? doc.ext : '';
  const deleteLabel = isServer() ? 'Move to Trash' : 'Delete';
  const broken = brokenIncludesOf(doc.id);
  const brokenLabel = `Include not found: ${broken.join(', ')}`;
  const updated = relativeTime(doc.updatedAt, now.value);

  return (
    <li
      class={styles.item}
      data-active={active}
      data-highlighted={highlighted}
      data-kind={doc.kind}
      style={indent}
    >
      <a
        id={id}
        class={styles.link}
        href={hrefFor(doc.id)}
        data-row="file"
        data-id={doc.id}
        data-parent={parentFolder}
        aria-current={active ? 'page' : undefined}
        title={
          isServer()
            ? `${doc.id} · ${updated}${readOnly.value ? '' : ' (F2 or double-click to rename)'}`
            : 'F2 or double-click to rename'
        }
        onDblClick={(event) => {
          event.preventDefault();
          startRenaming(doc.id);
        }}
      >
        <span class={styles.name}>
          {doc.name}
          {ext && <span class={styles.ext}>{ext}</span>}
          {doc.kind === 'include' && (
            <span class={styles.tag} title="Fragment meant for !include">
              include
            </span>
          )}
          {broken.length > 0 && (
            <span
              class={styles.broken}
              role="img"
              aria-label={brokenLabel}
              title={brokenLabel}
            >
              {'\u26A0\uFE0E'}
            </span>
          )}
          {active && dirty.value && (
            <span class={styles.dirty} title="Unsaved changes">
              {' '}
              ●
            </span>
          )}
        </span>
        {variant === 'draft' && <span class={styles.sub}>{updated}</span>}
        {variant === 'result' && (
          <span class={styles.sub}>{doc.folder || '(root)'}</span>
        )}
      </a>
      {!readOnly.value && (
        <span class={styles.actions}>
          <button
            type="button"
            class={styles.action}
            title="Rename"
            aria-label={`Rename ${doc.name}`}
            tabIndex={-1}
            onClick={() => {
              startRenaming(doc.id);
            }}
          >
            ✎
          </button>
          <button
            type="button"
            class={styles.action}
            title={deleteLabel}
            aria-label={`${deleteLabel} ${doc.name}`}
            tabIndex={-1}
            onClick={() => void askToDelete(doc)}
          >
            ×
          </button>
        </span>
      )}
    </li>
  );
}
