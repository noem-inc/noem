import type { DocumentMeta } from '../documents/types';

/** A folder of the server's root ("" = the root itself). */
export interface TreeFolder {
  name: string;
  path: string;
  folders: TreeFolder[];
  files: DocumentMeta[];
  /** Files in this folder and all subfolders. */
  count: number;
}

const natural = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** Folder tree of the documents: folders first, then files, natural order. */
export function buildTree(docs: readonly DocumentMeta[]): TreeFolder {
  const root: TreeFolder = {
    name: '',
    path: '',
    folders: [],
    files: [],
    count: 0,
  };
  const byPath = new Map<string, TreeFolder>([['', root]]);

  const folderFor = (path: string): TreeFolder => {
    const existing = byPath.get(path);
    if (existing) {
      return existing;
    }
    const slash = path.lastIndexOf('/');
    const parent = folderFor(slash === -1 ? '' : path.slice(0, slash));
    const folder: TreeFolder = {
      name: path.slice(slash + 1),
      path,
      folders: [],
      files: [],
      count: 0,
    };
    parent.folders.push(folder);
    byPath.set(path, folder);
    return folder;
  };

  for (const doc of docs) {
    const folder = folderFor(doc.folder ?? '');
    folder.files.push(doc);
  }

  const finish = (folder: TreeFolder): number => {
    folder.folders.sort((a, b) => natural(a.name, b.name));
    folder.files.sort(
      (a, b) => natural(a.name, b.name) || natural(a.ext ?? '', b.ext ?? ''),
    );
    folder.count =
      folder.files.length +
      folder.folders.reduce((sum, sub) => sum + finish(sub), 0);
    return folder.count;
  };
  finish(root);
  return root;
}

/** Every folder path in the tree (the root "" excluded). */
export function folderPaths(folder: TreeFolder): string[] {
  return folder.folders.flatMap((sub) => [sub.path, ...folderPaths(sub)]);
}

/** "a/b/c" -> ["a", "a/b", "a/b/c"]. */
export function ancestorsOf(folder: string): string[] {
  if (!folder) {
    return [];
  }
  const parts = folder.split('/');
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

/**
 * Documents matching every whitespace-separated word of `query` anywhere in
 * their folder + name (case-insensitive). Ranked: name starts with the query, name
 * contains it, then path-only matches; natural order within a rank.
 */
export function filterDocuments(
  docs: readonly DocumentMeta[],
  query: string,
): DocumentMeta[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [...docs];
  }
  const rank = (doc: DocumentMeta) => {
    const name = doc.name.toLowerCase();
    return name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2;
  };
  return docs
    .filter((doc) => {
      // Folder + name: the path for files; just the name for drafts (whose
      // id is a random UUID).
      const haystack =
        `${doc.folder ?? ''}/${doc.name}${doc.ext ?? ''}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .map((doc) => ({ doc, rank: rank(doc) }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        natural(
          `${a.doc.folder ?? ''}/${a.doc.name}`,
          `${b.doc.folder ?? ''}/${b.doc.name}`,
        ),
    )
    .map(({ doc }) => doc);
}
