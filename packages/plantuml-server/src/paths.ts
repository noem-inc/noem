import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

/** Why a path was refused; the API maps it to a status code. */
export class PathError extends Error {
  override name = 'PathError';
  readonly reason: 'invalid' | 'outside' | 'not-found';
  constructor(message: string, reason: PathError['reason']) {
    super(message);
    this.reason = reason;
  }
}

function isInside(rootDir: string, path: string): boolean {
  const rel = relative(rootDir, path);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Rejects anything that is not a plain relative path made of names. */
function checkSyntax(relPath: string): void {
  if (relPath.includes('\0')) {
    throw new PathError('Path contains a NUL byte.', 'invalid');
  }
  if (relPath.includes('\\')) {
    throw new PathError('Use "/" as the path separator.', 'invalid');
  }
  if (
    relPath.startsWith('/') ||
    isAbsolute(relPath) ||
    /^[a-z]:/i.test(relPath)
  ) {
    throw new PathError(
      'Path must be relative to the root directory.',
      'invalid',
    );
  }
  if (relPath.split('/').some((segment) => segment === '..')) {
    throw new PathError('Path must not contain "..".', 'invalid');
  }
}

/**
 * Resolves a client-supplied path (relative, "/"-separated) to an absolute
 * path inside `rootDir` (which must itself be realpath'd).
 *
 * The lexical check alone is not enough: a symlink inside the root can point
 * anywhere. So the *real* path is checked too: of the target itself when it
 * exists, else of its nearest existing ancestor (for files about to be
 * created). Returns the real path when the target exists.
 */
export async function resolveInRoot(
  rootDir: string,
  relPath: string,
  { mustExist = true }: { mustExist?: boolean } = {},
): Promise<string> {
  checkSyntax(relPath);
  const lexical = resolve(rootDir, relPath);
  if (!isInside(rootDir, lexical)) {
    throw new PathError('Path is outside the root directory.', 'outside');
  }

  let probe = lexical;
  for (;;) {
    let real: string;
    try {
      real = await realpath(probe);
    } catch (error) {
      // ENOTDIR: a path segment is a file ("a.puml/x"): also "not there".
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        throw error;
      }
      if (mustExist) {
        throw new PathError('File not found.', 'not-found');
      }
      // Walk up to the nearest existing ancestor (the root always exists).
      probe = dirname(probe);
      continue;
    }
    if (!isInside(rootDir, real)) {
      throw new PathError('Path is outside the root directory.', 'outside');
    }
    return probe === lexical ? real : lexical;
  }
}

/** Absolute path inside the root -> "/"-separated path for the API. */
export function toRootRelative(rootDir: string, absPath: string): string {
  return relative(rootDir, absPath).split(sep).join('/');
}
