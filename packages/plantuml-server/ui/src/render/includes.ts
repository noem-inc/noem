import { recordInclude } from './file-loader';

/**
 * Local `!include` in server mode: paths in a diagram are relative to the
 * file that contains them (like the Java build), resolved here to a path
 * under the server's root and fetched from the file API. The server enforces
 * the root on its side too; it also refuses ".." segments, so paths are
 * normalized before the request.
 */

export class IncludeError extends Error {
  override name = 'IncludeError';
}

/**
 * Resolves `path` (as written in the directive) against `baseDir` ("" = the
 * root). Returns a "/"-separated path under the root.
 */
export function resolveIncludePath(baseDir: string, path: string): string {
  const written = path.trim().replaceAll('\\', '/');
  if (!written) {
    throw new IncludeError('empty include path');
  }
  if (written.startsWith('/') || /^[a-z]:\//i.test(written)) {
    throw new IncludeError(
      'absolute paths are not supported; use a path relative to the diagram',
    );
  }
  const segments = baseDir ? baseDir.split('/') : [];
  for (const segment of written.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (segments.length === 0) {
        throw new IncludeError('it points outside the diagrams folder');
      }
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  if (segments.length === 0) {
    throw new IncludeError('it points at a folder, not a file');
  }
  return segments.join('/');
}

/**
 * The path to write in an `!include` for `target` (under the root) in a file
 * in `baseDir`: the inverse of `resolveIncludePath`.
 */
export function relativeIncludePath(baseDir: string, target: string): string {
  const base = baseDir ? baseDir.split('/') : [];
  const segments = target.split('/');
  let common = 0;
  while (
    common < base.length &&
    common < segments.length - 1 &&
    base[common] === segments[common]
  ) {
    common++;
  }
  return [
    ...base.slice(common).map(() => '..'),
    ...segments.slice(common),
  ].join('/');
}

export const dirOf = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf('/')));

/**
 * Which file an error in an include is about. The engine names it as written
 * in the directive, which may itself be in an included file, so it is tried
 * from the open file (`open`) and every file of the render (`included`).
 * null = none of them, or more than one possibility.
 */
export function findIncluded(
  written: string,
  open: string,
  included: ReadonlySet<string>,
): string | null {
  const found = new Set<string>();
  for (const from of [open, ...included]) {
    try {
      const id = resolveIncludePath(dirOf(from), written);
      if (included.has(id)) {
        found.add(id);
      }
    } catch {
      // Not valid from this folder.
    }
  }
  const [only] = found;
  return found.size === 1 && only ? only : null;
}

// The engine asks again on every render (that is how edits to an included
// file show up). Revalidate with the ETag so unchanged files cost a 304.
const cache = new Map<string, { etag: string; text: string }>();

const lines = new Map<string, { text: string; lines: readonly string[] }>();

/**
 * A local include that was fetched for a render, without a new request.
 * `lines` stays the same array until the file changes.
 */
export function fetchedInclude(
  baseDir: string,
  path: string,
): { id: string; lines: readonly string[] } | undefined {
  let id: string;
  try {
    id = resolveIncludePath(baseDir, path);
  } catch {
    return undefined;
  }
  const text = cache.get(id)?.text;
  if (text === undefined) {
    return undefined;
  }
  let known = lines.get(id);
  if (known?.text !== text) {
    known = { text, lines: text.split(/\r?\n/) };
    lines.set(id, known);
  }
  return { id, lines: known.lines };
}

async function fetchFile(resolved: string): Promise<string> {
  const cached = cache.get(resolved);
  const response = await fetch(
    `./api/files/${resolved.split('/').map(encodeURIComponent).join('/')}`,
    {
      cache: 'no-store',
      headers: cached ? { 'if-none-match': cached.etag } : {},
    },
  );
  if (response.status === 304 && cached) {
    return cached.text;
  }
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body.error === 'string') {
        message = body.error;
      }
    } catch {
      // keep the status
    }
    cache.delete(resolved);
    throw new IncludeError(
      response.status === 404 ? `"${resolved}" was not found` : message,
    );
  }
  const text = await response.text();
  const etag = response.headers.get('etag');
  if (etag) {
    cache.set(resolved, { etag, text });
  }
  return text;
}

/**
 * Loader for `setFileLoader`. `from` is null for includes written in the
 * diagram itself (resolved against `openFolder()`), else the id we returned
 * for the including file, i.e. its root-relative path.
 */
export function serverIncludeLoader(openFolder: () => string) {
  return async (
    path: string,
    from: string | null,
  ): Promise<{ id: string; text: string }> => {
    const resolved = resolveIncludePath(
      from === null ? openFolder() : dirOf(from),
      path,
    );
    recordInclude(resolved);
    return { id: resolved, text: await fetchFile(resolved) };
  };
}
