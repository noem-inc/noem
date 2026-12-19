import { effect } from '@preact/signals';

import { persistedSignal } from '../lib/persisted';
import { current } from '../workspace';
import { DocumentItem } from './DocumentItem';
import type { TreeFolder } from './file-tree';
import { ancestorsOf } from './file-tree';
import styles from './Sidebar.module.css';

/** Collapsed folder paths (folders start open; new ones too). */
export const collapsedFolders = persistedSignal<string[]>(
  'tree-collapsed',
  [],
  (v): v is string[] =>
    Array.isArray(v) && v.every((item) => typeof item === 'string'),
);

export function setCollapsed(path: string, collapsed: boolean): void {
  const set = new Set(collapsedFolders.value);
  if (collapsed === set.has(path)) {
    return;
  }
  if (collapsed) {
    set.add(path);
  } else {
    set.delete(path);
  }
  collapsedFolders.value = [...set];
}

// The open document is always visible: expand its folders.
effect(() => {
  const folder = current.value?.meta.folder;
  if (folder) {
    const collapsed = collapsedFolders.peek();
    const ancestors = ancestorsOf(folder);
    if (ancestors.some((path) => collapsed.includes(path))) {
      collapsedFolders.value = collapsed.filter((p) => !ancestors.includes(p));
    }
  }
});

function FolderRow({ folder, depth }: { folder: TreeFolder; depth: number }) {
  const open = !collapsedFolders.value.includes(folder.path);
  const slash = folder.path.lastIndexOf('/');
  return (
    <li class={styles.folder}>
      <button
        type="button"
        class={styles.folderRow}
        style={{ '--depth': depth }}
        data-row="folder"
        data-path={folder.path}
        data-parent={slash === -1 ? undefined : folder.path.slice(0, slash)}
        aria-expanded={open}
        title={folder.path}
        onClick={() => setCollapsed(folder.path, open)}
      >
        <span class={styles.chevron} data-open={open} aria-hidden="true">
          ›
        </span>
        <span class={styles.folderName}>{folder.name}</span>
        <span class={styles.count}>{folder.count}</span>
      </button>
      {open && <FolderContents folder={folder} depth={depth + 1} />}
    </li>
  );
}

function FolderContents({
  folder,
  depth,
}: {
  folder: TreeFolder;
  depth: number;
}) {
  return (
    <ul class={styles.list}>
      {folder.folders.map((sub) => (
        <FolderRow key={sub.path} folder={sub} depth={depth} />
      ))}
      {folder.files.map((doc) => (
        <DocumentItem
          key={doc.id}
          doc={doc}
          variant="tree"
          depth={depth}
          parentFolder={folder.path || undefined}
        />
      ))}
    </ul>
  );
}

/** Collapsible folder tree of the root's diagrams. */
export function FileTree({ root }: { root: TreeFolder }) {
  return <FolderContents folder={root} depth={0} />;
}
