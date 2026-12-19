import { sep } from 'node:path';

import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

export interface AppOptions {
  /** Absolute, realpath'd diagrams directory. */
  rootDir: string;
  /** Absolute path of the built UI (dist/ui). */
  uiDir: string;
  version: string;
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
 * The HTTP app: JSON API under /api, the built UI everywhere else. Pure
 * request handling; binding, logging and shutdown live in server.ts.
 */
export function createApp({ rootDir, uiDir, version }: AppOptions): Hono {
  const app = new Hono();

  // --- API -----------------------------------------------------------------
  const api = new Hono();
  api.use(async (c, next) => {
    await next();
    // API responses reflect the file system: never reuse a cached copy.
    c.header('Cache-Control', 'no-store');
  });
  api.get('/health', (c) =>
    c.json<HealthResponse>({ mode: 'server', root: rootDir, version }),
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
    console.error(error);
    return c.req.path.startsWith('/api/')
      ? c.json({ error: 'Internal server error' }, 500)
      : c.text('Internal server error', 500);
  });

  return app;
}
