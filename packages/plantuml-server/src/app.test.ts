import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from './app.js';

// Never touch the real OS trash from tests.
const trashed: string[] = [];
vi.mock('./trash.js', () => ({
  moveToTrash: vi.fn(async (path: string) => {
    trashed.push(path);
    const { rm } = await import('node:fs/promises');
    await rm(path);
  }),
  TrashError: class TrashError extends Error {},
}));

let root: string;
let outside: string;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-app-')));
  root = join(base, 'root');
  outside = join(base, 'outside');
  await mkdir(join(root, 'aws'), { recursive: true });
  await mkdir(outside);
  await writeFile(join(root, 'seq.puml'), '@startuml\nA -> B\n@enduml\n');
  await writeFile(join(root, 'aws', 'etl.puml'), '@startuml\n@enduml\n');
  await writeFile(join(outside, 'secret.puml'), 'secret');
  trashed.length = 0;
  app = createApp({
    rootDir: root,
    uiDir: null,
    version: '1.2.3',
    allowedHosts: ['mac.local'],
  });
});

afterEach(async () => {
  await rm(join(root, '..'), { recursive: true, force: true });
});

/** Request as our own UI sends it (Host + same-origin). */
function call(
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
) {
  return app.request(`http://localhost:4321${path}`, {
    ...init,
    headers: {
      host: 'localhost:4321',
      'sec-fetch-site': 'same-origin',
      ...init.headers,
    },
  });
}

const json = (body: unknown) => ({
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
});

async function etagOf(path: string): Promise<string> {
  const response = await call(`/api/files/${path}`);
  return response.headers.get('etag') ?? '';
}

describe('read-only', () => {
  beforeEach(() => {
    app = createApp({
      rootDir: root,
      uiDir: null,
      version: '1.2.3',
      allowedHosts: [],
      readOnly: true,
    });
  });

  it('refuses every change and leaves the files alone', async () => {
    const before = await readFile(join(root, 'seq.puml'), 'utf8');
    const requests: [string, string, unknown?][] = [
      ['PUT', '/api/files/seq.puml', { content: 'x' }],
      ['PATCH', '/api/files/seq.puml', { name: 'other' }],
      ['POST', '/api/files', { name: 'new', content: '' }],
      ['DELETE', '/api/files/seq.puml'],
    ];
    for (const [method, path, body] of requests) {
      const init = body ? json(body) : { headers: {} };
      const response = await call(path, {
        ...init,
        method,
        headers: { ...init.headers, 'if-match': '*' },
      });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: 'This server is read-only.',
      });
    }
    expect((await readdir(root)).sort()).toEqual(['aws', 'seq.puml']);
    expect(await readFile(join(root, 'seq.puml'), 'utf8')).toBe(before);
    expect(trashed).toEqual([]);
  });

  it('still reads, and says so', async () => {
    for (const path of ['files/seq.puml', 'diagrams', 'search?q=ab']) {
      expect((await call(`/api/${path}`)).status).toBe(200);
    }
    const health = await (await call('/api/health')).json();
    expect(health).toMatchObject({ readOnly: true });
  });
});

describe('GET /api/includes', () => {
  it('returns users and broken includes', async () => {
    await writeFile(
      join(root, 'aws', 'etl.puml'),
      '!include ../seq.puml\n!include gone.iuml\n',
    );
    const response = await call('/api/includes');
    expect(await response.json()).toEqual({
      usedBy: { 'seq.puml': ['aws/etl.puml'] },
      broken: { 'aws/etl.puml': ['gone.iuml'] },
    });
  });
});

describe('GET /api/search', () => {
  it('returns matching lines', async () => {
    const response = await call(
      `/api/search?q=${encodeURIComponent('a -> b')}`,
    );
    expect(await response.json()).toEqual({
      files: [
        {
          path: 'seq.puml',
          total: 1,
          matches: [{ line: 2, text: 'A -> B', start: 0, length: 6 }],
        },
      ],
      truncated: false,
    });
  });

  it('never reads outside the root', async () => {
    await symlink(join(outside, 'secret.puml'), join(root, 'link.puml'));
    const response = await call('/api/search?q=secret');
    expect(await response.json()).toEqual({ files: [], truncated: false });
  });

  it('handles a missing and refuses an oversized query', async () => {
    expect((await call('/api/search')).status).toBe(200);
    expect((await call(`/api/search?q=${'x'.repeat(201)}`)).status).toBe(400);
  });
});

describe('host guard (DNS rebinding)', () => {
  it.each([
    'localhost:4321',
    '127.0.0.1:4321',
    '[::1]:4321',
    'app.localhost',
    'mac.local',
    'MAC.LOCAL:4321',
  ])('accepts %s', async (host) => {
    const response = await call('/api/health', { headers: { host } });
    expect(response.status).toBe(200);
  });

  it.each([
    'evil.test',
    'localhost.evil.test',
    'mac.local.evil.test',
  ])('blocks %s', async (host) => {
    const response = await call('/api/health', { headers: { host } });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain('--allowed-host');
  });

  it('blocks a missing Host header', async () => {
    const response = await app.request('http://localhost/api/health');
    expect(response.status).toBe(403);
  });
});

describe('API guard (CSRF)', () => {
  it.each([
    'cross-site',
    'same-site',
  ])('blocks Sec-Fetch-Site: %s', async (site) => {
    const response = await call('/api/diagrams', {
      headers: { 'sec-fetch-site': site },
    });
    expect(response.status).toBe(403);
  });

  it('accepts requests without browser headers (curl)', async () => {
    const response = await app.request('http://localhost/api/diagrams', {
      headers: { host: 'localhost' },
    });
    expect(response.status).toBe(200);
  });

  it('blocks a foreign Origin, accepts our own', async () => {
    const foreign = await call('/api/diagrams', {
      headers: { origin: 'http://evil.test' },
    });
    expect(foreign.status).toBe(403);
    const own = await call('/api/diagrams', {
      headers: { origin: 'http://localhost:4321' },
    });
    expect(own.status).toBe(200);
  });

  it('rejects writes that are not JSON (HTML forms)', async () => {
    const response = await call('/api/files', {
      method: 'POST',
      body: 'name=x',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    expect(response.status).toBe(415);
  });
});

describe('security headers', () => {
  it('are set on API and error responses', async () => {
    for (const path of ['/api/health', '/nope']) {
      const response = await call(path);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('content-security-policy')).toBe(
        "frame-ancestors 'none'",
      );
      expect(response.headers.get('cross-origin-resource-policy')).toBe(
        'same-origin',
      );
    }
  });

  it('API responses are never cached', async () => {
    const response = await call('/api/diagrams');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('GET /api/health and /api/diagrams', () => {
  it('reports server mode', async () => {
    const response = await call('/api/health');
    expect(await response.json()).toEqual({
      mode: 'server',
      root,
      version: '1.2.3',
      readOnly: false,
    });
  });

  it('lists diagrams and folders', async () => {
    const body = (await (await call('/api/diagrams')).json()) as {
      diagrams: { path: string }[];
      folders: string[];
    };
    expect(body.diagrams.map((d) => d.path)).toEqual([
      'aws/etl.puml',
      'seq.puml',
    ]);
    expect(body.folders).toEqual(['', 'aws']);
  });

  it('unknown API routes are JSON 404s', async () => {
    const response = await call('/api/nope');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
  });
});

describe('GET /api/files/*', () => {
  it('returns text with ETag and Last-Modified; 304 when unchanged', async () => {
    const response = await call('/api/files/aws/etl.puml');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('@startuml\n@enduml\n');
    const etag = response.headers.get('etag');
    expect(etag).toMatch(/^"[\w-]{27}"$/);
    expect(response.headers.get('last-modified')).toBeTruthy();

    const again = await call('/api/files/aws/etl.puml', {
      headers: { 'if-none-match': etag ?? '' },
    });
    expect(again.status).toBe(304);
  });

  it('decodes each path segment', async () => {
    await writeFile(join(root, 'a b%.puml'), 'x');
    const response = await call('/api/files/a%20b%25.puml');
    expect(await response.text()).toBe('x');
  });

  it.each([
    ['/api/files/..%2Foutside%2Fsecret.puml', 400],
    ['/api/files/aws/..%2F..%2Foutside/secret.puml', 400],
    ['/api/files/%2Fetc%2Fpasswd', 400],
    ['/api/files/a%5Cb.puml', 400],
    ['/api/files/a%00.puml', 400],
    ['/api/files/%E0%A4%A', 400],
    ['/api/files/missing.puml', 404],
  ])('refuses %s', async (path, status) => {
    const response = await call(path);
    expect(response.status).toBe(status);
    expect(await response.json()).toHaveProperty('error');
  });

  it('refuses a symlink that leaves the root', async () => {
    await symlink(join(outside, 'secret.puml'), join(root, 'link.puml'));
    const response = await call('/api/files/link.puml');
    expect(response.status).toBe(403);
  });

  it('follows a symlink that stays inside', async () => {
    await symlink(join(root, 'seq.puml'), join(root, 'alias.puml'));
    const response = await call('/api/files/alias.puml');
    expect(await response.text()).toContain('A -> B');
  });

  it('refuses non-UTF-8 files', async () => {
    await writeFile(join(root, 'bin.puml'), Buffer.from([0xff, 0xfe, 0x00]));
    const response = await call('/api/files/bin.puml');
    expect(response.status).toBe(415);
  });
});

describe('PUT /api/files/* (save)', () => {
  const save = (path: string, content: string, ifMatch?: string) =>
    call(`/api/files/${path}`, {
      method: 'PUT',
      ...json({ content }),
      headers: {
        'content-type': 'application/json',
        ...(ifMatch ? { 'if-match': ifMatch } : {}),
      },
    });

  it('saves with a matching If-Match and returns the new ETag', async () => {
    const etag = await etagOf('seq.puml');
    const response = await save('seq.puml', 'new\n', etag);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { etag: string };
    expect(response.headers.get('etag')).toBe(body.etag);
    expect(body.etag).not.toBe(etag);
    expect(await readFile(join(root, 'seq.puml'), 'utf8')).toBe('new\n');
  });

  it('requires If-Match (428) and rejects a stale one (412)', async () => {
    expect((await save('seq.puml', 'x')).status).toBe(428);
    const stale = await save('seq.puml', 'x', '"stale"');
    expect(stale.status).toBe(412);
    expect(await stale.json()).toHaveProperty('etag');
    expect(await readFile(join(root, 'seq.puml'), 'utf8')).toContain('A -> B');
  });

  it('accepts If-Match: * (overwrite)', async () => {
    expect((await save('seq.puml', 'forced', '*')).status).toBe(200);
  });

  it('lets only one of several concurrent saves win', async () => {
    const etag = await etagOf('seq.puml');
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => save('seq.puml', `v${n}`, etag)),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([200, 412, 412, 412, 412]);
  });

  it('keeps a UTF-8 BOM and the file mode; leaves no temp files', async () => {
    const path = join(root, 'bom.puml');
    await writeFile(path, Buffer.from('\uFEFFold', 'utf8'));
    await chmod(path, 0o600);
    const etag = await etagOf('bom.puml');
    expect((await save('bom.puml', 'new', etag)).status).toBe(200);
    const bytes = await readFile(path);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.subarray(3).toString()).toBe('new');
    // Windows has no POSIX permission bits: every writable file reads 0o666.
    if (process.platform !== 'win32') {
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    }
    expect((await readdir(root)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('only saves PlantUML files', async () => {
    await writeFile(join(root, 'notes.txt'), 'x');
    expect((await save('notes.txt', 'y', '*')).status).toBe(403);
  });

  it('rejects bodies that are not { content: string }', async () => {
    const response = await call('/api/files/seq.puml', {
      method: 'PUT',
      ...json({ content: 1 }),
      headers: { 'content-type': 'application/json', 'if-match': '*' },
    });
    expect(response.status).toBe(400);
  });
});

describe('POST /api/files (create)', () => {
  const create = (body: unknown) =>
    call('/api/files', { method: 'POST', ...json(body) });

  it('creates in a new nested folder, adding .puml', async () => {
    const response = await create({
      dir: 'pay/v2',
      name: 'Flow',
      content: 'x',
    });
    expect(response.status).toBe(201);
    expect(response.headers.get('location')).toBe(
      '/api/files/pay/v2/Flow.puml',
    );
    expect(await readFile(join(root, 'pay/v2/Flow.puml'), 'utf8')).toBe('x');
  });

  it('keeps a PlantUML extension', async () => {
    const response = await create({ name: 'lib.iuml', content: '' });
    expect(((await response.json()) as { path: string }).path).toBe('lib.iuml');
  });

  it('never overwrites (409)', async () => {
    const response = await create({ name: 'seq', content: 'x' });
    expect(response.status).toBe(409);
    expect(await readFile(join(root, 'seq.puml'), 'utf8')).toContain('A -> B');
  });

  it('409 when a folder segment is a file', async () => {
    const response = await create({ dir: 'seq.puml', name: 'x', content: '' });
    expect(response.status).toBe(409);
  });

  it.each([
    [{ name: '', content: '' }],
    [{ name: '.hidden', content: '' }],
    [{ name: 'a:b', content: '' }],
    [{ name: 'a\u0001b', content: '' }],
    [{ name: 'dot.', content: '' }],
    [{ dir: '../outside', name: 'x', content: '' }],
    [{ dir: 'node_modules', name: 'x', content: '' }],
    [{ name: 'x'.repeat(201), content: '' }],
    [{ name: 1 }],
  ])('rejects %j', async (body) => {
    expect((await create(body)).status).toBe(400);
  });

  it('does not create folders through a symlink that leaves the root', async () => {
    await symlink(outside, join(root, 'out'));
    const response = await create({ dir: 'out/sub', name: 'x', content: '' });
    expect(response.status).toBe(403);
    expect(await readdir(outside)).toEqual(['secret.puml']);
  });
});

describe('PATCH /api/files/* (rename)', () => {
  const rename = (path: string, name: string) =>
    call(`/api/files/${path}`, { method: 'PATCH', ...json({ name }) });

  it('renames within the folder, keeping the extension', async () => {
    const response = await rename('aws/etl.puml', 'pipeline');
    expect(response.status).toBe(200);
    expect(((await response.json()) as { path: string }).path).toBe(
      'aws/pipeline.puml',
    );
    expect(await readdir(join(root, 'aws'))).toEqual(['pipeline.puml']);
  });

  it('409 when the name is taken', async () => {
    await writeFile(join(root, 'other.puml'), 'o');
    expect((await rename('seq.puml', 'other')).status).toBe(409);
  });

  it('refuses names with path separators', async () => {
    expect((await rename('seq.puml', '../x')).status).toBe(400);
  });

  it('renames a symlink itself, not its target', async () => {
    await symlink(join(root, 'seq.puml'), join(root, 'alias.puml'));
    expect((await rename('alias.puml', 'alias2')).status).toBe(200);
    expect((await readdir(root)).sort()).toEqual([
      'alias2.puml',
      'aws',
      'seq.puml',
    ]);
  });
});

describe('DELETE /api/files/* (trash)', () => {
  const remove = (path: string, ifMatch?: string) =>
    call(`/api/files/${path}`, {
      method: 'DELETE',
      headers: ifMatch ? { 'if-match': ifMatch } : {},
    });

  it('moves the file to the trash with a matching If-Match', async () => {
    const etag = await etagOf('seq.puml');
    expect((await remove('seq.puml', etag)).status).toBe(204);
    expect(trashed).toEqual([join(root, 'seq.puml')]);
  });

  it('requires If-Match and refuses changed files', async () => {
    expect((await remove('seq.puml')).status).toBe(428);
    expect((await remove('seq.puml', '"stale"')).status).toBe(412);
    expect(trashed).toEqual([]);
  });
});
