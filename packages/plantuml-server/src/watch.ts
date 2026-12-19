import { type FSWatcher, watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, sep } from 'node:path';

import { etagOf, MAX_FILE_BYTES } from './files.js';
import { PathError, resolveInRoot } from './paths.js';
import { isDiagramPath } from './scan.js';

/**
 * Change events for the files under the root, as the UI needs them:
 * - added / changed: a diagram file now has these bytes (`etag` is null when
 *   the file is too large to hash; treat it as "changed").
 * - removed: a diagram file is gone (deleted, or renamed away).
 * - rescan: something the per-file events cannot describe happened (a
 *   folder was added, removed or renamed; the watcher failed or overflowed):
 *   reload the whole list.
 */
export type WatchEvent =
  | { type: 'added' | 'changed'; path: string; etag: string | null }
  | { type: 'removed'; path: string }
  | { type: 'rescan' };

export type WatchListener = (event: WatchEvent) => void;

export interface RootWatcher {
  /** Starts watching on the first subscriber; returns the unsubscribe. */
  subscribe(listener: WatchListener): () => void;
  /** Stops watching and drops every subscriber (server shutdown). */
  close(): void;
}

export interface WatchOptions {
  /** Quiet time per path before it is checked (editors save in bursts). */
  debounceMs?: number;
  /** More pending paths than this: give up on details, send one rescan. */
  maxPending?: number;
  /** Called once when watching fails (e.g. Linux inotify limits). */
  onWarning?: (message: string) => void;
}

/** Path segments the scanner never lists (dot entries, node_modules). */
function isSkipped(relPath: string): boolean {
  return relPath
    .split('/')
    .some((part) => part.startsWith('.') || part === 'node_modules');
}

type Check =
  | { kind: 'file'; etag: string | null }
  | { kind: 'missing' }
  | { kind: 'dir' }
  | { kind: 'other' };

async function check(rootDir: string, relPath: string): Promise<Check> {
  let real: string;
  try {
    real = await resolveInRoot(rootDir, relPath, { mustExist: true });
  } catch (error) {
    if (error instanceof PathError && error.reason === 'not-found') {
      return { kind: 'missing' };
    }
    return { kind: 'other' }; // symlink escaping the root: never listed
  }
  try {
    const info = await stat(real);
    if (info.isDirectory()) {
      return { kind: 'dir' };
    }
    if (!info.isFile()) {
      return { kind: 'other' };
    }
    if (info.size > MAX_FILE_BYTES) {
      return { kind: 'file', etag: null };
    }
    return { kind: 'file', etag: etagOf(await readFile(real)) };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? { kind: 'missing' }
      : { kind: 'other' };
  }
}

/**
 * One recursive `fs.watch` on the root, shared by every subscriber and
 * running only while there is one. Raw events are debounced per path, then
 * the path is looked at to decide what actually happened; repeats (the same
 * bytes reported twice) are dropped.
 *
 * Symlinked folders are not followed by recursive watching: changes inside
 * them only show up after a reload.
 */
export function createRootWatcher(
  rootDir: string,
  { debounceMs = 150, maxPending = 1000, onWarning }: WatchOptions = {},
): RootWatcher {
  const listeners = new Set<WatchListener>();
  const timers = new Map<string, NodeJS.Timeout>();
  /** Last state sent per path: etag, null (too large) or "removed". */
  const sent = new Map<string, string | null>();
  let watcher: FSWatcher | null = null;
  let failed = false;
  let rescanTimer: NodeJS.Timeout | null = null;
  /** Too many changes at once: per-file events are dropped until quiet. */
  let flooded = false;

  const emit = (event: WatchEvent) => {
    for (const listener of listeners) {
      listener(event);
    }
  };

  /**
   * Coalesces bursts (e.g. `rm -r` of a folder) into one rescan. While
   * flooded, every new raw event pushes it back, so it is sent once things
   * are quiet.
   */
  const rescan = () => {
    if (rescanTimer && !flooded) {
      return;
    }
    if (rescanTimer) {
      clearTimeout(rescanTimer);
    }
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      flooded = false;
      sent.clear();
      emit({ type: 'rescan' });
    }, debounceMs);
  };

  const settle = async (relPath: string) => {
    const result = await check(rootDir, relPath);
    if (timers.has(relPath) || !watcher) {
      return; // changed again meanwhile (a newer check follows) or stopped
    }
    if (result.kind === 'dir') {
      rescan();
      return;
    }
    if (!isDiagramPath(relPath)) {
      // A folder that went away (or was renamed) has no extension; files
      // with other extensions are not ours.
      if (result.kind === 'missing' && extname(relPath) === '') {
        rescan();
      }
      return;
    }
    if (result.kind === 'file') {
      const previous = sent.get(relPath);
      if (previous === result.etag && result.etag !== null) {
        return; // same bytes reported again
      }
      sent.set(relPath, result.etag);
      emit({
        type:
          previous === undefined || previous === 'removed'
            ? 'added'
            : 'changed',
        path: relPath,
        etag: result.etag,
      });
    } else if (result.kind === 'missing') {
      if (sent.get(relPath) === 'removed') {
        return;
      }
      sent.set(relPath, 'removed');
      emit({ type: 'removed', path: relPath });
    }
  };

  const onRaw = (_type: string, filename: string | Buffer | null) => {
    if (filename === null) {
      rescan(); // the platform could not say what changed
      return;
    }
    const relPath = String(filename).split(sep).join('/');
    if (relPath === '' || isSkipped(relPath)) {
      return;
    }
    if (flooded) {
      rescan();
      return;
    }
    const pending = timers.get(relPath);
    if (pending) {
      clearTimeout(pending);
    } else if (timers.size >= maxPending) {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      flooded = true;
      rescan();
      return;
    }
    timers.set(
      relPath,
      setTimeout(() => {
        timers.delete(relPath);
        void settle(relPath);
      }, debounceMs),
    );
  };

  const stop = () => {
    watcher?.close();
    watcher = null;
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
    if (rescanTimer) {
      clearTimeout(rescanTimer);
      rescanTimer = null;
    }
    flooded = false;
    sent.clear();
  };

  const fail = (error: unknown) => {
    stop();
    if (!failed) {
      failed = true;
      const reason = error instanceof Error ? error.message : String(error);
      onWarning?.(
        `File watching stopped (${reason}); the diagram list will only update on reload.`,
      );
    }
    emit({ type: 'rescan' });
  };

  const start = () => {
    if (watcher || failed) {
      return;
    }
    try {
      watcher = watch(rootDir, { recursive: true, persistent: false }, onRaw);
      watcher.on('error', fail);
    } catch (error) {
      fail(error);
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop();
        }
      };
    },
    close() {
      listeners.clear();
      stop();
    },
  };
}
