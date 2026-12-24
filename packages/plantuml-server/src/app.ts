import { sep } from 'node:path';

import { serveStatic } from '@hono/node-server/serve-static';
import { type Context, Hono } from 'hono';

import { bodyLimit } from 'hono/body-limit';
import type { EventHub } from './events.js';
import {
  createTextFile,
  FileError,
  MAX_FILE_BYTES,
  readTextFile,
  renameTextFile,
  saveTextFile,
  trashTextFile,
} from './files.js';
import { includeGraphReader } from './includes.js';
import { scanRoot } from './scan.js';
import { MAX_QUERY_LENGTH, searchFiles } from './search.js';
import { apiGuard, hostGuard, securityHeaders } from './security.js';

export interface AppOptions {
  /** Absolute, realpath'd diagrams directory. */
  rootDir: string;
  /** Absolute path of the built UI (dist/ui); null = API only (dev). */
  uiDir: string | null;
  version: string;
  /** Extra Host header names to accept (see security.ts). */
  allowedHosts: readonly string[];
  /** Refuse every request that would change a file. */
  readOnly?: boolean;
  /** Live updates for GET /api/events; omitted = 404 (UI copes). */
  events?: EventHub;
}

/** Response body of GET /api/health; the UI uses it to detect server mode. */
export interface HealthResponse {
  mode: 'server';
  root: string;
  version: string;
  readOnly: boolean;
}

const IMMUTABLE = 'public, max-age=31536000, immutable';
const ASSETS_SEGMENT = `${sep}assets${sep}`;

/**
 * Path after /api/files/, percent-decoded per segment. Validation ("..",
 * absolute, NUL, root confinement) happens in resolveInRoot.
 */
function filePath(c: Context): string {
  const raw = new URL(c.req.url).pathname.replace(/^\/api\/files\//, '');
  try {
    return raw.split('/').map(decodeURIComponent).join('/');
  } catch {
    throw new FileError(400, 'Malformed path encoding.');
  }
}

/** Request body as a JSON object (400 otherwise). */
async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new FileError(400, 'Body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

const encodePath = (path: string) =>
  path.split('/').map(encodeURIComponent).join('/');

/**
 * The HTTP app: JSON API under /api, the built UI everywhere else. Pure
 * request handling; binding, logging and shutdown live in server.ts.
 */
export function createApp({
  rootDir,
  uiDir,
  version,
  allowedHosts,
  readOnly = false,
  events,
}: AppOptions): Hono {
  const app = new Hono();
  // Order matters: headers wrap everything, the host check runs first.
  app.use(securityHeaders());
  app.use(hostGuard(allowedHosts));

  // --- API -----------------------------------------------------------------
  const api = new Hono();
  api.use(apiGuard());
  api.use(async (c, next) => {
    await next();
    // API responses reflect the file system: never reuse a cached copy.
    c.header('Cache-Control', 'no-store');
  });
  if (readOnly) {
    // By method, not by route: a new route cannot be forgotten here.
    api.use(async (c, next) => {
      if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
        throw new FileError(403, 'This server is read-only.');
      }
      await next();
    });
  }
  api.get('/health', (c) =>
    c.json<HealthResponse>({
      mode: 'server',
      root: rootDir,
      version,
      readOnly,
    }),
  );
  api.get('/diagrams', async (c) => c.json(await scanRoot(rootDir)));
  // Which listed files include which, and includes that lead nowhere.
  const includeGraph = includeGraphReader(rootDir);
  api.get('/includes', async (c) => c.json(await includeGraph()));
  // Text search in the listed files: ?q=<text> -> SearchResult.
  api.get('/search', async (c) => {
    const query = c.req.query('q') ?? '';
    if (query.length > MAX_QUERY_LENGTH) {
      throw new FileError(400, 'The search text is too long.');
    }
    return c.json(
      await searchFiles(rootDir, query, { signal: c.req.raw.signal }),
    );
  });
  if (events) {
    api.get('/events', (c) => events.handle(c));
  }

  // /api/files/<path>: raw text + ETag (also serves `!include` targets).
  api.get('/files/*', async (c) => {
    const file = await readTextFile(rootDir, filePath(c));
    c.header('ETag', file.etag);
    c.header('Last-Modified', new Date(file.mtime).toUTCString());
    if (c.req.header('if-none-match') === file.etag) {
      return c.body(null, 304);
    }
    return c.text(file.content);
  });

  // JSON escaping can grow the text; the decoded size is checked again.
  const limit = bodyLimit({
    maxSize: MAX_FILE_BYTES * 2,
    onError: (c) => c.json({ error: 'Request body too large' }, 413),
  });

  // Create: JSON { dir, name, content } -> 201 (409 if the name is taken).
  api.post('/files', limit, async (c) => {
    const body = await jsonBody(c);
    const { dir = '', name, content = '' } = body;
    if (
      typeof dir !== 'string' ||
      typeof name !== 'string' ||
      typeof content !== 'string'
    ) {
      throw new FileError(
        400,
        'Body must be JSON { "dir": string, "name": string, "content": string }.',
      );
    }
    const created = await createTextFile(rootDir, { dir, name, content });
    c.header('ETag', created.etag);
    c.header('Location', `/api/files/${encodePath(created.path)}`);
    return c.json(created, 201);
  });

  // Rename within the folder: JSON { name }.
  api.patch('/files/*', limit, async (c) => {
    const { name } = await jsonBody(c);
    if (typeof name !== 'string') {
      throw new FileError(400, 'Body must be JSON { "name": string }.');
    }
    const renamed = await renameTextFile(rootDir, filePath(c), name);
    c.header('ETag', renamed.etag);
    return c.json(renamed);
  });

  // Delete = move to the OS trash; If-Match required.
  api.delete('/files/*', async (c) => {
    await trashTextFile(rootDir, filePath(c), c.req.header('if-match'));
    return c.body(null, 204);
  });

  // Save: JSON { content }, If-Match required (see files.ts).
  api.put('/files/*', limit, async (c) => {
    const path = filePath(c);
    const { content } = await jsonBody(c);
    if (typeof content !== 'string') {
      throw new FileError(400, 'Body must be JSON { "content": string }.');
    }
    const saved = await saveTextFile(
      rootDir,
      path,
      content,
      c.req.header('if-match'),
    );
    c.header('ETag', saved.etag);
    return c.json(saved);
  });

  api.all('*', (c) => c.json({ error: 'Not found' }, 404));
  app.route('/api', api);

  // --- UI ------------------------------------------------------------------
  if (uiDir) {
    app.use(
      '*',
      serveStatic({
        root: uiDir,
        onFound: (path, c) => {
          // Vite content-hashes everything under assets/: cache forever.
          // index.html (and favicon) must be revalidated to pick up new builds.
          c.header(
            'Cache-Control',
            path.includes(ASSETS_SEGMENT) ? IMMUTABLE : 'no-cache',
          );
        },
      }),
    );
  }

  app.notFound((c) => c.text('Not found', 404));
  app.onError((error, c) => {
    if (error instanceof FileError) {
      return c.json({ error: error.message, ...error.extra }, error.status);
    }
    console.error(error);
    return c.req.path.startsWith('/api/')
      ? c.json({ error: 'Internal server error' }, 500)
      : c.text('Internal server error', 500);
  });

  return app;
}
