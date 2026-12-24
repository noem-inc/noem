import { afterEach, describe, expect, it, vi } from 'vitest';

import { beginIncludeTracking, renderedIncludes } from './file-loader';
import {
  findIncluded,
  IncludeError,
  relativeIncludePath,
  resolveIncludePath,
  serverIncludeLoader,
} from './includes';

describe('resolveIncludePath', () => {
  it.each([
    ['', 'style.iuml', 'style.iuml'],
    ['architecture', '../shared/style.iuml', 'shared/style.iuml'],
    ['a/b', './c.iuml', 'a/b/c.iuml'],
    ['a/b', '../../x.iuml', 'x.iuml'],
    ['a', 'sub//x.iuml', 'a/sub/x.iuml'],
    ['a', 'sub\\x.iuml', 'a/sub/x.iuml'],
    ['', '  spaced.iuml  ', 'spaced.iuml'],
  ])('(%j, %j) -> %j', (base, path, expected) => {
    expect(resolveIncludePath(base, path)).toBe(expected);
  });

  it.each([
    ['', '../x.iuml', 'outside'],
    ['a', '../../x.iuml', 'outside'],
    ['', '/etc/passwd', 'absolute'],
    ['', 'C:/x.iuml', 'absolute'],
    ['', '', 'empty'],
    ['a', '..', 'folder'],
  ])('(%j, %j) fails (%s)', (base, path) => {
    expect(() => resolveIncludePath(base, path)).toThrow(IncludeError);
  });
});

describe('relativeIncludePath', () => {
  it.each([
    ['', 'style.iuml', 'style.iuml'],
    ['architecture', 'shared/style.iuml', '../shared/style.iuml'],
    ['a/b', 'a/b/c.iuml', 'c.iuml'],
    ['a/b', 'a/c/d.iuml', '../c/d.iuml'],
    ['a/b', 'x.iuml', '../../x.iuml'],
    ['a', 'a/b/c.iuml', 'b/c.iuml'],
    ['ab', 'a/c.iuml', '../a/c.iuml'],
  ])('(%j, %j) -> %j', (base, target, expected) => {
    expect(relativeIncludePath(base, target)).toBe(expected);
    expect(resolveIncludePath(base, expected)).toBe(target);
  });
});

describe('findIncluded', () => {
  const included = new Set(['shared/a.iuml', 'shared/parts/b.iuml']);

  it.each([
    ['../shared/a.iuml', 'shared/a.iuml'], // written in the open file
    ['parts/b.iuml', 'shared/parts/b.iuml'], // written in a.iuml
    ['c4/c4_context', null],
    ['../../../x.iuml', null],
  ])('%j -> %j', (written, expected) => {
    expect(findIncluded(written, 'arch/main.puml', included)).toBe(expected);
  });

  it('does not guess between files', () => {
    const both = new Set(['x.iuml', 'sub/x.iuml', 'sub/y.iuml']);
    expect(findIncluded('x.iuml', 'main.puml', both)).toBeNull();
  });
});

describe('serverIncludeLoader', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** fetch double serving `files`; records requests. */
  function stubFetch(files: Record<string, { text: string; etag: string }>) {
    const calls: { url: string; ifNoneMatch: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        calls.push({ url, ifNoneMatch: headers.get('if-none-match') });
        const path = decodeURIComponent(url.replace('./api/files/', ''));
        const file = files[path];
        if (!file) {
          return Response.json({ error: 'File not found.' }, { status: 404 });
        }
        if (headers.get('if-none-match') === file.etag) {
          return new Response(null, { status: 304 });
        }
        return new Response(file.text, { headers: { etag: file.etag } });
      }),
    );
    return calls;
  }

  it('resolves against the open folder, then the including file', async () => {
    stubFetch({
      'shared/style.iuml': { text: '!include parts/a.iuml', etag: '"1"' },
      'shared/parts/a.iuml': { text: 'A', etag: '"2"' },
    });
    const load = serverIncludeLoader(() => 'architecture');
    const top = await load('../shared/style.iuml', null);
    expect(top).toEqual({
      id: 'shared/style.iuml',
      text: '!include parts/a.iuml',
    });
    const nested = await load('parts/a.iuml', top.id);
    expect(nested).toEqual({ id: 'shared/parts/a.iuml', text: 'A' });
  });

  it('revalidates with the ETag and reuses the cached text on 304', async () => {
    const files = { 'cache/x.iuml': { text: 'v1', etag: '"v1"' } };
    const calls = stubFetch(files);
    const load = serverIncludeLoader(() => '');
    expect((await load('cache/x.iuml', null)).text).toBe('v1');
    expect((await load('cache/x.iuml', null)).text).toBe('v1');
    expect(calls.map((c) => c.ifNoneMatch)).toEqual([null, '"v1"']);

    files['cache/x.iuml'] = { text: 'v2', etag: '"v2"' };
    expect((await load('cache/x.iuml', null)).text).toBe('v2');
  });

  it('encodes path segments in the request', async () => {
    const calls = stubFetch({ 'a b/c#d.iuml': { text: 'x', etag: '"e"' } });
    await serverIncludeLoader(() => '')('a b/c#d.iuml', null);
    expect(calls[0]?.url).toBe('./api/files/a%20b/c%23d.iuml');
  });

  it('fails missing files with a readable message', async () => {
    stubFetch({});
    await expect(
      serverIncludeLoader(() => '')('missing.iuml', null),
    ).rejects.toThrow('"missing.iuml" was not found');
  });

  it('records every requested file for the render, found or not', async () => {
    stubFetch({ 'dep.iuml': { text: 'x', etag: '"d"' } });
    const load = serverIncludeLoader(() => '');
    const done = beginIncludeTracking();
    await load('dep.iuml', null);
    await load('later.iuml', null).catch(() => undefined);
    expect([...renderedIncludes()]).not.toContain('dep.iuml'); // not yet published
    done();
    expect([...renderedIncludes()].sort()).toEqual(['dep.iuml', 'later.iuml']);
  });
});
