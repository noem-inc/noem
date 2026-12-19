import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Moving to the trash failed; the file was left where it was. */
export class TrashError extends Error {
  override name = 'TrashError';
}

async function exists(path: string): Promise<boolean> {
  return access(path, constants.F_OK).then(
    () => true,
    () => false,
  );
}

async function canRun(path: string): Promise<boolean> {
  return access(path, constants.X_OK).then(
    () => true,
    () => false,
  );
}

async function macTrash(path: string): Promise<void> {
  if (await canRun('/usr/bin/trash')) {
    // macOS 15+. -s: non-zero exit if the move fails.
    await run('/usr/bin/trash', ['-s', path]);
    return;
  }
  // Older macOS: ask Finder (may show an Automation permission prompt once).
  // The path is passed as an argument, never spliced into the script.
  await run('/usr/bin/osascript', [
    '-e',
    'on run argv',
    '-e',
    'tell application "Finder" to delete (POSIX file (item 1 of argv) as alias)',
    '-e',
    'end run',
    path,
  ]);
}

async function windowsTrash(path: string): Promise<void> {
  // Path via environment variable: no quoting of user data into the script.
  await run(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:NOEM_TRASH_PATH, 'OnlyErrorDialogs', 'SendToRecycleBin')",
    ],
    { env: { ...process.env, NOEM_TRASH_PATH: path }, windowsHide: true },
  );
}

/** freedesktop.org Trash spec, home trash only (same file system). */
async function freedesktopTrash(path: string): Promise<void> {
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  const files = join(base, 'Trash', 'files');
  const info = join(base, 'Trash', 'info');
  await mkdir(files, { recursive: true, mode: 0o700 });
  await mkdir(info, { recursive: true, mode: 0o700 });

  const ext = extname(path);
  const stem = basename(path, ext);
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? `${stem}${ext}` : `${stem}.${n}${ext}`;
    try {
      // The .trashinfo file is the reservation: created exclusively first.
      await writeFile(
        join(info, `${name}.trashinfo`),
        `[Trash Info]\nPath=${encodeURI(path)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`,
        { flag: 'wx', mode: 0o600 },
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        continue;
      }
      throw error;
    }
    try {
      await rename(path, join(files, name));
      return;
    } catch (error) {
      await unlink(join(info, `${name}.trashinfo`)).catch(() => undefined);
      if ((error as NodeJS.ErrnoException).code === 'EXDEV') {
        throw new TrashError(
          'The file is on a different drive than your trash folder.',
        );
      }
      throw error;
    }
  }
  throw new TrashError('Too many files with this name in the trash.');
}

async function linuxTrash(path: string): Promise<void> {
  try {
    // GLib's implementation also handles per-drive trash folders.
    await run('gio', ['trash', '--', path]);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    await freedesktopTrash(path);
  }
}

/**
 * Moves `path` (absolute) to the user's trash / Recycle Bin. Never deletes
 * permanently: on failure it throws TrashError and the file stays. No shell
 * is involved; the path is always passed as a separate argument.
 */
export async function moveToTrash(path: string): Promise<void> {
  try {
    if (process.platform === 'darwin') {
      await macTrash(path);
    } else if (process.platform === 'win32') {
      await windowsTrash(path);
    } else {
      await linuxTrash(path);
    }
  } catch (error) {
    if (error instanceof TrashError) {
      throw error;
    }
    const detail =
      (error as { stderr?: string }).stderr?.trim() || (error as Error).message;
    throw new TrashError(`Could not move the file to the trash: ${detail}`);
  }
  if (await exists(path)) {
    throw new TrashError('Could not move the file to the trash.');
  }
}
