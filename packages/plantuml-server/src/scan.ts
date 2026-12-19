import type { Dirent } from 'node:fs';
import { opendir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative } from 'node:path';

import { toRootRelative } from './paths.js';

/** Extensions treated as PlantUML sources (lowercase, with dot). */
export const DIAGRAM_EXTENSIONS: ReadonlySet<string> = new Set([
  '.puml',
  '.plantuml',
  '.pu',
  '.iuml',
  '.wsd',
]);
/** Fragments meant for `!include`, not standalone diagrams. */
const INCLUDE_EXTENSIONS: ReadonlySet<string> = new Set(['.iuml']);
/** Never descended into (dot-directories are skipped too). */
const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules']);

export function isDiagramPath(path: string): boolean {
  return DIAGRAM_EXTENSIONS.has(extname(path).toLowerCase());
}

export interface DiagramEntry {
  /** "/"-separated, relative to the root. */
  path: string;
  /** File name without extension. */
  name: string;
  /** Folder relative to the root ("" = root). */
  dir: string;
  /** Lowercase extension with dot. */
  ext: string;
  kind: 'diagram' | 'include';
  size: number;
  /** Last modification, ms since epoch. */
  mtime: number;
}

export interface ScanResult {
  diagrams: DiagramEntry[];
  /** Every visited folder relative to the root ("" = root), sorted. */
  folders: string[];
  /** A limit was hit: the lists are incomplete. */
  truncated: boolean;
}

export interface ScanOptions {
  maxFiles?: number;
  maxDepth?: number;
}

function isInside(rootDir: string, path: string): boolean {
  const rel = relative(rootDir, path);
  return !rel.startsWith('..') && !isAbsolute(rel);
}

/**
 * Lists PlantUML files under `rootDir` (realpath'd). Skips dot-entries and
 * node_modules. Symlinks are followed only when their real path is inside
 * the root; each real directory is visited once (cycle guard). Unreadable
 * entries are skipped silently.
 */
export async function scanRoot(
  rootDir: string,
  { maxFiles = 10_000, maxDepth = 20 }: ScanOptions = {},
): Promise<ScanResult> {
  const diagrams: DiagramEntry[] = [];
  const folders: string[] = [];
  const visited = new Set<string>([rootDir]);
  let truncated = false;

  // Counted synchronously: files of one folder are stat'ed in parallel.
  let reserved = 0;
  const addFile = async (path: string, ext: string) => {
    if (reserved >= maxFiles) {
      truncated = true;
      return;
    }
    reserved++;
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) {
      return;
    }
    const rel = toRootRelative(rootDir, path);
    const slash = rel.lastIndexOf('/');
    const file = rel.slice(slash + 1);
    diagrams.push({
      path: rel,
      name: file.slice(0, file.length - ext.length),
      dir: slash === -1 ? '' : rel.slice(0, slash),
      ext,
      kind: INCLUDE_EXTENSIONS.has(ext) ? 'include' : 'diagram',
      size: info.size,
      mtime: Math.round(info.mtimeMs),
    });
  };

  const walk = async (dir: string, depth: number): Promise<void> => {
    folders.push(toRootRelative(rootDir, dir));
    let entries: Dirent[];
    try {
      entries = [];
      for await (const entry of await opendir(dir)) {
        entries.push(entry);
      }
    } catch {
      return;
    }

    // Real entries before symlinks: a folder reachable both ways is listed
    // under its real name, the symlink is then skipped as already visited.
    entries.sort(
      (a, b) => Number(a.isSymbolicLink()) - Number(b.isSymbolicLink()),
    );
    const subfolders: string[] = [];
    const files: Promise<void>[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const path = join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        const real = await realpath(path).catch(() => null);
        if (!real || !isInside(rootDir, real)) {
          continue;
        }
        const info = await stat(real).catch(() => null);
        isDir = info?.isDirectory() ?? false;
        isFile = info?.isFile() ?? false;
        if (isDir) {
          if (visited.has(real)) {
            continue;
          }
          visited.add(real);
        }
      } else if (isDir) {
        // Real directory: still record it so a symlink to it is not
        // walked a second time.
        const real = await realpath(path).catch(() => path);
        if (visited.has(real)) {
          continue;
        }
        visited.add(real);
      }

      if (isDir) {
        if (!SKIP_DIRS.has(entry.name)) {
          subfolders.push(path);
        }
      } else if (isFile) {
        const ext = extname(entry.name).toLowerCase();
        if (DIAGRAM_EXTENSIONS.has(ext)) {
          files.push(addFile(path, ext));
        }
      }
    }
    await Promise.all(files);

    for (const sub of subfolders.sort()) {
      if (depth + 1 > maxDepth || reserved >= maxFiles) {
        truncated = true;
        break;
      }
      await walk(sub, depth + 1);
    }
  };

  await walk(rootDir, 0);

  const byPath = (a: string, b: string) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  diagrams.sort((a, b) => byPath(a.path, b.path));
  folders.sort(byPath);
  return { diagrams, folders, truncated };
}
