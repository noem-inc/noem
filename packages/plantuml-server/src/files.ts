import { createHash, randomBytes } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import {
  chmod,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

import { PathError, resolveInRoot } from './paths.js';
import { isDiagramPath } from './scan.js';
import { moveToTrash, TrashError } from './trash.js';

/** Largest file served or saved (includes can be anything; keep it sane). */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const BOM = '\uFEFF';

/** API error with an HTTP status; `extra` is merged into the JSON body. */
export class FileError extends Error {
  override name = 'FileError';
  readonly status: 400 | 403 | 404 | 409 | 412 | 413 | 415 | 428 | 500;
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

// Non-blocking so a named pipe cannot hang the open; no-follow so a symlink
// swapped in after resolveInRoot is refused. Both are 0 (absent) on Windows.
const READ_FLAGS =
  constants.O_RDONLY |
  (constants.O_NONBLOCK ?? 0) |
  (constants.O_NOFOLLOW ?? 0);

export type OpenedFile =
  | { kind: 'file'; bytes: Buffer; info: Stats }
  | { kind: 'too-large'; info: Stats }
  | { kind: 'not-file'; info: Stats };

/**
 * Checks and reads a file through one handle, so the file that was checked
 * (type, size) is the file that is read, even if the path changes between.
 * A directory reports `not-file` (Windows refuses to open one: EISDIR).
 */
export async function readRegularFile(realPath: string): Promise<OpenedFile> {
  const handle = await open(realPath, READ_FLAGS);
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      return { kind: 'not-file', info };
    }
    if (info.size > MAX_FILE_BYTES) {
      return { kind: 'too-large', info };
    }
    const bytes = await handle.readFile();
    // It may have grown since the stat.
    return bytes.length > MAX_FILE_BYTES
      ? { kind: 'too-large', info }
      : { kind: 'file', bytes, info };
  } finally {
    await handle.close();
  }
}

async function readExisting(
  realPath: string,
  relPath: string,
): Promise<{
  bytes: Buffer;
  mode: number;
  mtime: number;
}> {
  const opened = await readRegularFile(realPath).catch((error) => {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP') {
      throw new FileError(404, `"${relPath}" was not found.`);
    }
    if (code === 'EISDIR') {
      throw new FileError(404, `"${relPath}" is not a file.`);
    }
    throw error;
  });
  if (opened.kind === 'not-file') {
    throw new FileError(404, `"${relPath}" is not a file.`);
  }
  if (opened.kind === 'too-large') {
    throw new FileError(413, `"${relPath}" is larger than 5 MB.`);
  }
  return {
    bytes: opened.bytes,
    mode: opened.info.mode & 0o7777,
    mtime: Math.round(opened.info.mtimeMs),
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

/** If-Match semantics: `*` or any listed tag (weak prefix ignored). */
function matches(ifMatch: string, etag: string): boolean {
  const accepted = ifMatch
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''));
  return accepted.includes('*') || accepted.includes(etag);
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
    if (!matches(ifMatch, currentEtag)) {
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

// --- Create / rename / trash ---------------------------------------------------

/** Characters invalid in file names on some OS (and path separators). */
const INVALID_NAME_CHARS = /[/\\:*?"<>|]/;
const hasControlChars = (value: string) =>
  [...value].some((char) => (char.codePointAt(0) ?? 0) < 0x20);

function checkSegment(segment: string, what: string): void {
  if (!segment) {
    throw new FileError(400, `${what} must not be empty.`);
  }
  if (segment.startsWith('.')) {
    throw new FileError(400, `${what} must not start with ".".`);
  }
  if (INVALID_NAME_CHARS.test(segment) || hasControlChars(segment)) {
    throw new FileError(
      400,
      `${what} must not contain / \\ : * ? " < > | or control characters.`,
    );
  }
  if (/[. ]$/.test(segment)) {
    throw new FileError(400, `${what} must not end with a dot or space.`);
  }
  if (segment.length > 200) {
    throw new FileError(400, `${what} is too long (max 200 characters).`);
  }
}

/**
 * Validates a file name and adds `defaultExt` unless it already ends with a
 * PlantUML extension ("flow" -> "flow.puml", "lib.iuml" stays).
 */
export function fileNameFor(name: string, defaultExt: string): string {
  const trimmed = name.trim();
  checkSegment(trimmed, 'File name');
  return isDiagramPath(trimmed) ? trimmed : `${trimmed}${defaultExt}`;
}

/** Validates a "/"-separated folder relative to the root ("" = root). */
function folderFor(dir: string): string {
  const trimmed = dir.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) {
    return '';
  }
  for (const segment of trimmed.split('/')) {
    checkSegment(segment, 'Folder name');
    if (segment === 'node_modules') {
      throw new FileError(400, 'Diagrams in node_modules are not listed.');
    }
  }
  return trimmed;
}

async function versionOf(
  realPath: string,
  relPath: string,
): Promise<FileVersion> {
  const { bytes, mtime } = await readExisting(realPath, relPath);
  return { path: relPath, etag: etagOf(bytes), size: bytes.length, mtime };
}

/**
 * Creates a new diagram (never overwrites: 409 if the name is taken).
 * Missing folders are created; the folder must resolve inside the root.
 */
export async function createTextFile(
  rootDir: string,
  input: { dir: string; name: string; content: string },
): Promise<FileVersion> {
  const folder = folderFor(input.dir);
  const name = fileNameFor(input.name, '.puml');
  const relPath = folder ? `${folder}/${name}` : name;
  const bytes = Buffer.from(input.content, 'utf8');
  if (bytes.length > MAX_FILE_BYTES) {
    throw new FileError(413, 'Content is larger than 5 MB.');
  }

  const resolveDir = () =>
    resolveInRoot(rootDir, folder, { mustExist: false }).catch((error) => {
      throw toFileError(error);
    });
  // Checked before mkdir (no folders created outside), and after (the
  // folder now exists, so its real path is checked, symlinks included).
  await resolveDir();
  try {
    await mkdir(resolve(rootDir, folder), { recursive: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST' || code === 'ENOTDIR') {
      throw new FileError(409, `"${folder}" is (inside) a file, not a folder.`);
    }
    throw error;
  }
  const realDir = await resolveDir();

  const target = join(realDir, name);
  try {
    // wx: fails if anything exists under that name (no overwrite race).
    await writeFile(target, bytes, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new FileError(409, `"${relPath}" already exists.`);
    }
    throw error;
  }
  return versionOf(target, relPath);
}

/** Renames a diagram within its folder. Keeps the extension if omitted. */
export async function renameTextFile(
  rootDir: string,
  relPath: string,
  newName: string,
): Promise<FileVersion> {
  if (!isDiagramPath(relPath)) {
    throw new FileError(403, 'Only PlantUML files can be renamed.');
  }
  const real = await resolveInRoot(rootDir, relPath).catch((error) => {
    throw toFileError(error);
  });
  const name = fileNameFor(newName, extname(relPath));
  const slash = relPath.lastIndexOf('/');
  const newRel = slash === -1 ? name : `${relPath.slice(0, slash)}/${name}`;
  // Rename the entry the user sees (a symlink stays a symlink).
  const from = resolve(rootDir, relPath);
  const to = join(dirname(from), name);
  if (newRel === relPath) {
    return versionOf(real, relPath);
  }

  return serialized(dirname(from), async () => {
    const existing = await lstat(to).catch(() => null);
    // Same file under another case on a case-insensitive file system is a
    // case-only rename, not a conflict.
    if (existing && (await realpath(to).catch(() => to)) !== real) {
      throw new FileError(409, `"${newRel}" already exists.`);
    }
    await rename(from, to);
    const newReal = await resolveInRoot(rootDir, newRel);
    return versionOf(newReal, newRel);
  });
}

/**
 * Moves a diagram to the OS trash (never a permanent delete). `ifMatch` is
 * required so a file changed since it was loaded is not thrown away.
 */
export async function trashTextFile(
  rootDir: string,
  relPath: string,
  ifMatch: string | undefined,
): Promise<void> {
  if (!isDiagramPath(relPath)) {
    throw new FileError(403, 'Only PlantUML files can be deleted.');
  }
  if (!ifMatch) {
    throw new FileError(
      428,
      'If-Match header required (the ETag you loaded, or * to delete anyway).',
    );
  }
  const real = await resolveInRoot(rootDir, relPath).catch((error) => {
    throw toFileError(error);
  });
  await serialized(real, async () => {
    const current = etagOf((await readExisting(real, relPath)).bytes);
    if (!matches(ifMatch, current)) {
      throw new FileError(
        412,
        `"${relPath}" was changed since you loaded it.`,
        {
          etag: current,
        },
      );
    }
    try {
      // The entry the user sees: a symlink is trashed, not its target.
      await moveToTrash(resolve(rootDir, relPath));
    } catch (error) {
      if (error instanceof TrashError) {
        throw new FileError(500, error.message);
      }
      throw error;
    }
  });
}
