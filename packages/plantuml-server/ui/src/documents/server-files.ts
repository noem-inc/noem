import { connectShared } from './shared-events';
import {
  ConflictError,
  type DocumentMeta,
  type DocumentSource,
  type IncludeGraph,
  type LoadedDocument,
  NotFoundError,
  type SearchResult,
  type StoreChange,
} from './types';

/**
 * Files under the server's root directory, through the JSON API (see
 * src/app.ts). id = path relative to the root ("/"-separated); version =
 * the file's ETag, sent back as If-Match so saves never clobber changes made
 * elsewhere (412 -> ConflictError).
 */

interface DiagramEntry {
  path: string;
  name: string;
  dir: string;
  ext: string;
  kind: 'diagram' | 'include';
  size: number;
  mtime: number;
}

interface ScanResponse {
  diagrams: DiagramEntry[];
  folders: string[];
  truncated: boolean;
}

interface FileVersion {
  path: string;
  etag: string;
  size: number;
  mtime: number;
}

/** Relative URL: works when the UI is served under a sub-path. */
const fileUrl = (path: string) =>
  `./api/files/${path.split('/').map(encodeURIComponent).join('/')}`;

function metaFor(path: string, mtime: number): DocumentMeta {
  const slash = path.lastIndexOf('/');
  const file = path.slice(slash + 1);
  const dot = file.lastIndexOf('.');
  const ext = dot > 0 ? file.slice(dot).toLowerCase() : '';
  return {
    id: path,
    name: ext ? file.slice(0, dot) : file,
    folder: slash === -1 ? '' : path.slice(0, slash),
    ext,
    kind: ext === '.iuml' ? 'include' : 'diagram',
    updatedAt: mtime,
  };
}

/** Throws the API's `{ error }` message (or the status) for a failed call. */
async function failure(response: Response, path?: string): Promise<never> {
  let message = `${response.status} ${response.statusText}`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string') {
      message = body.error;
    }
  } catch {
    // Not JSON: keep the status line.
  }
  if (response.status === 404 && path !== undefined) {
    throw new NotFoundError(path, message);
  }
  if (response.status === 412) {
    throw new ConflictError(
      path ? `"${path}" was changed on disk since you opened it.` : message,
    );
  }
  throw new Error(message);
}

async function call(
  url: string,
  init: RequestInit & { json?: unknown } = {},
  path?: string,
): Promise<Response> {
  const { json, headers, ...rest } = init;
  const response = await fetch(url, {
    cache: 'no-store',
    ...rest,
    headers: {
      ...(json === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: json === undefined ? rest.body : JSON.stringify(json),
  });
  if (!response.ok && response.status !== 304) {
    await failure(response, path);
  }
  return response;
}

export class ServerFileSource implements DocumentSource {
  readonly kind = 'server';
  readonly title: string;
  readonly description: string;
  #folders: string[] = [''];
  truncated = false;

  constructor(root: string) {
    this.title = root.split(/[\\/]/).filter(Boolean).pop() ?? root;
    this.description = root;
  }

  async list(): Promise<DocumentMeta[]> {
    const scan = (await (await call('./api/diagrams')).json()) as ScanResponse;
    this.#folders = scan.folders;
    this.truncated = scan.truncated;
    return scan.diagrams.map((d) => metaFor(d.path, d.mtime));
  }

  async folders(): Promise<string[]> {
    return this.#folders;
  }

  async search(query: string, signal: AbortSignal): Promise<SearchResult> {
    const url = `./api/search?q=${encodeURIComponent(query)}`;
    return (await (await call(url, { signal })).json()) as SearchResult;
  }

  async includes(): Promise<IncludeGraph> {
    return (await (await call('./api/includes')).json()) as IncludeGraph;
  }

  async read(id: string): Promise<LoadedDocument> {
    const response = await call(fileUrl(id), {}, id);
    const modified = Date.parse(response.headers.get('last-modified') ?? '');
    return {
      meta: metaFor(id, Number.isNaN(modified) ? Date.now() : modified),
      content: await response.text(),
      version: response.headers.get('etag') ?? '*',
    };
  }

  async save(id: string, content: string, baseVersion?: string) {
    const response = await call(
      fileUrl(id),
      {
        method: 'PUT',
        headers: { 'if-match': baseVersion ?? '*' },
        json: { content },
      },
      id,
    );
    const saved = (await response.json()) as FileVersion;
    return { meta: metaFor(saved.path, saved.mtime), version: saved.etag };
  }

  async create(input: { name: string; folder?: string; content: string }) {
    const response = await call('./api/files', {
      method: 'POST',
      json: {
        dir: input.folder ?? '',
        name: input.name,
        content: input.content,
      },
    });
    const created = (await response.json()) as FileVersion;
    return metaFor(created.path, created.mtime);
  }

  async rename(id: string, name: string) {
    const response = await call(
      fileUrl(id),
      { method: 'PATCH', json: { name } },
      id,
    );
    const renamed = (await response.json()) as FileVersion;
    return metaFor(renamed.path, renamed.mtime);
  }

  /** Moves the file to the OS trash (the server never deletes outright). */
  async delete(id: string, version = '*'): Promise<void> {
    await call(
      fileUrl(id),
      { method: 'DELETE', headers: { 'if-match': version } },
      id,
    );
  }

  /** Live file-watcher events, one stream per browser (shared-events.ts). */
  subscribe(listener: (change: StoreChange) => void): () => void {
    return connectShared(listener);
  }
}
