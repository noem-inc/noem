import { sep } from 'node:path';

import { serveStatic } from '@hono/node-server/serve-static';
import { type Context, Hono } from 'hono';

import { bodyLimit } from 'hono/body-limit';

import {
  FileError,
  MAX_FILE_BYTES,
  readTextFile,
  saveTextFile,
} from './files.js';
import { scanRoot } from './scan.js';
import { apiGuard, hostGuard, securityHeaders } from './security.js';

export interface AppOptions {
  /** Absolute, realpath'd diagrams directory. */
  rootDir: string;
  /** Absolute path of the built UI (dist/ui). */
  uiDir: string;
  version: string;
  /** Extra Host header names to accept (see security.ts). */
  allowedHosts: readonly string[];
}

/** Response body of GET /api/health; the UI uses it to detect server mode. */
export interface HealthResponse {
  mode: 'server';
  root: string;
  version: string;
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

/**
 * The HTTP app: JSON API under /api, the built UI everywhere else. Pure
 * request handling; binding, logging and shutdown live in server.ts.
 */
export function createApp({
  rootDir,
  uiDir,
  version,
  allowedHosts,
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
  api.get('/health', (c) =>
    c.json<HealthResponse>({ mode: 'server', root: rootDir, version }),
  );
  api.get('/diagrams', async (c) => c.json(await scanRoot(rootDir)));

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

  // Save: JSON { content }, If-Match required (see files.ts).
  api.put(
    '/files/*',
    bodyLimit({
      // JSON escaping can grow the text; the decoded size is checked again.
      maxSize: MAX_FILE_BYTES * 2,
      onError: (c) => c.json({ error: 'Request body too large' }, 413),
    }),
    async (c) => {
      const path = filePath(c);
      const body = await c.req.json().catch(() => null);
      const content = (body as { content?: unknown } | null)?.content;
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
    },
  );

  api.all('*', (c) => c.json({ error: 'Not found' }, 404));
  app.route('/api', api);

  // --- UI ------------------------------------------------------------------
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
