import { sep } from 'node:path';

import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';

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
