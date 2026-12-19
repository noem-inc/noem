import { createHash, randomBytes } from 'node:crypto';
import {
  chmod,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { PathError, resolveInRoot } from './paths.js';
import { isDiagramPath } from './scan.js';

/** Largest file served or saved (includes can be anything; keep it sane). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const BOM = '\uFEFF';

/** API error with an HTTP status; `extra` is merged into the JSON body. */
export class FileError extends Error {
  override name = 'FileError';
  readonly status: 400 | 403 | 404 | 409 | 412 | 413 | 415 | 428;
  readonly extra: Record<string, unknown>;
  constructor(
    status: FileError['status'],
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** PathError -> FileError with the matching status. */
export function toFileError(error: unknown): unknown {
  if (error instanceof PathError) {
    const status = { invalid: 400, outside: 403, 'not-found': 404 } as const;
    return new FileError(status[error.reason], error.message);
  }
  return error;
}

/** Strong ETag of the exact bytes on disk. */
export function etagOf(bytes: Uint8Array): string {
  return `"${createHash('sha256').update(bytes).digest('base64url').slice(0, 27)}"`;
}

export interface FileVersion {
  /** "/"-separated, relative to the root, as requested. */
  path: string;
  etag: string;
  size: number;
  mtime: number;
}

export interface FileContent extends FileVersion {
  content: string;
}

const decoder = new TextDecoder('utf-8', { fatal: true });

async function readExisting(
  realPath: string,
  relPath: string,
): Promise<{
  bytes: Buffer;
  mode: number;
  mtime: number;
}> {
  const info = await stat(realPath);
  if (!info.isFile()) {
    throw new FileError(404, `"${relPath}" is not a file.`);
  }
  if (info.size > MAX_FILE_BYTES) {
    throw new FileError(413, `"${relPath}" is larger than 5 MB.`);
  }
  return {
    bytes: await readFile(realPath),
    mode: info.mode & 0o7777,
    mtime: Math.round(info.mtimeMs),
  };
}

/** Reads a UTF-8 text file inside the root (any extension: includes). */
export async function readTextFile(
  rootDir: string,
  relPath: string,
): Promise<FileContent> {
  const real = await resolveInRoot(rootDir, relPath).catch((error) => {
    throw toFileError(error);
  });
  const { bytes, mtime } = await readExisting(real, relPath);
  let content: string;
  try {
    // Strips a leading BOM; saveTextFile puts it back.
    content = decoder.decode(bytes);
  } catch {
    throw new FileError(415, `"${relPath}" is not UTF-8 text.`);
  }
  return {
    path: relPath,
    content,
    etag: etagOf(bytes),
    size: bytes.length,
    mtime,
  };
}

// Saves to one file run one after another, so two concurrent saves cannot
// both pass the If-Match check.
const queues = new Map<string, Promise<unknown>>();
function serialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) {
      queues.delete(key);
    }
  });
  return run;
}

/**
 * Writes `bytes` to `realPath` atomically: temp file in the same folder (same
 * file system), then rename over the target. `mode` is applied to the temp
 * file so permissions survive. A symlinked target was already resolved to
 * its real path, so the link itself stays intact.
 */
export async function writeAtomic(
  realPath: string,
  bytes: Uint8Array,
  mode?: number,
): Promise<void> {
  const temp = join(
    dirname(realPath),
    `.${basename(realPath)}.${randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: mode ?? 0o644 });
    if (mode !== undefined) {
      await chmod(temp, mode); // writeFile's mode is filtered by umask
    }
    await rename(temp, realPath);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}

/**
 * Overwrites an existing diagram file. `ifMatch` is the ETag the client
 * loaded (`*` = overwrite unconditionally); a mismatch throws 412 with the
 * current ETag.
 */
export async function saveTextFile(
  rootDir: string,
  relPath: string,
  content: string,
  ifMatch: string | undefined,
): Promise<FileVersion> {
  if (!isDiagramPath(relPath)) {
    throw new FileError(
      403,
      'Only PlantUML files (.puml .plantuml .pu .iuml .wsd) can be saved.',
    );
  }
  if (!ifMatch) {
    throw new FileError(
      428,
      'If-Match header required (the ETag you loaded, or * to overwrite).',
    );
  }
  const real = await resolveInRoot(rootDir, relPath).catch((error) => {
    throw toFileError(error);
  });

  return serialized(real, async () => {
    const current = await readExisting(real, relPath);
    const currentEtag = etagOf(current.bytes);
    const accepted = ifMatch
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''));
    if (!accepted.includes('*') && !accepted.includes(currentEtag)) {
      throw new FileError(
        412,
        `"${relPath}" was changed since you loaded it.`,
        {
          etag: currentEtag,
        },
      );
    }
    const hadBom =
      current.bytes[0] === 0xef &&
      current.bytes[1] === 0xbb &&
      current.bytes[2] === 0xbf;
    const text = hadBom && !content.startsWith(BOM) ? BOM + content : content;
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length > MAX_FILE_BYTES) {
      throw new FileError(413, 'Content is larger than 5 MB.');
    }
    await writeAtomic(real, bytes, current.mode);
    const info = await stat(real);
    return {
      path: relPath,
      etag: etagOf(bytes),
      size: bytes.length,
      mtime: Math.round(info.mtimeMs),
    };
  });
}
