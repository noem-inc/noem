import { describe, expect, it } from 'vitest';

import { createApp } from './app.js';
import { createEventHub } from './events.js';
import type { RootWatcher, WatchEvent, WatchListener } from './watch.js';

/** Watcher double: records subscribers, emits on demand. */
function fakeWatcher() {
  const listeners = new Set<WatchListener>();
  const watcher: RootWatcher = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      listeners.clear();
    },
  };
  return {
    watcher,
    listeners,
    emit: (event: WatchEvent) => {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

function setup(options?: Parameters<typeof createEventHub>[1]) {
  const fake = fakeWatcher();
  const hub = createEventHub(fake.watcher, options);
  const app = createApp({
    rootDir: '/nonexistent',
    uiDir: null,
    version: 'test',
    allowedHosts: [],
    events: hub,
  });
  const open = () =>
    app.request('http://localhost/api/events', {
      headers: { host: 'localhost', 'sec-fetch-site': 'same-origin' },
    });
  return { ...fake, hub, app, open };
}

/** Reads the stream until `predicate` holds for the text so far. */
async function readUntil(
  response: Response,
  predicate: (text: string) => boolean,
): Promise<{ text: string; reader: ReadableStreamDefaultReader<Uint8Array> }> {
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!predicate(text)) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    text += decoder.decode(value, { stream: true });
  }
  return { text, reader };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('GET /api/events', () => {
  it('streams ready, then watcher events as SSE', async () => {
    const { open, emit, hub } = setup();
    const response = await open();
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-accel-buffering')).toBe('no');

    const first = await readUntil(response, (t) => t.includes('retry:'));
    expect(first.text).toContain('event: ready\ndata: {}\nretry: 3000');
    expect(hub.size).toBe(1);

    emit({ type: 'changed', path: 'a b.puml', etag: '"x"' });
    emit({ type: 'removed', path: 'old.puml' });
    emit({ type: 'rescan' });
    let text = '';
    const decoder = new TextDecoder();
    while (!text.includes('event: rescan')) {
      const { value } = await first.reader.read();
      text += decoder.decode(value, { stream: true });
    }
    expect(text).toContain(
      'event: changed\ndata: {"path":"a b.puml","etag":"\\"x\\""}',
    );
    expect(text).toContain('event: removed\ndata: {"path":"old.puml"}');
    expect(text.indexOf('changed')).toBeLessThan(text.indexOf('removed'));
    await first.reader.cancel();
  });

  it('sends ping events as heartbeat', async () => {
    const { open } = setup({ heartbeatMs: 20 });
    const { text, reader } = await readUntil(await open(), (t) =>
      t.includes('event: ping'),
    );
    expect(text).toContain('event: ping\ndata: {}');
    await reader.cancel();
  });

  it('caps open streams (503) and frees the slot on disconnect', async () => {
    const { open, hub, listeners } = setup({ maxClients: 1 });
    const first = await readUntil(await open(), (t) => t.includes('ready'));
    const refused = await open();
    expect(refused.status).toBe(503);
    expect(await refused.json()).toHaveProperty('error');

    await first.reader.cancel();
    await tick();
    expect(hub.size).toBe(0);
    expect(listeners.size).toBe(0); // unsubscribed from the watcher

    const again = await open();
    expect(again.status).toBe(200);
    await again.body?.cancel();
  });

  it('close() ends every stream', async () => {
    const { open, hub } = setup();
    const a = await readUntil(await open(), (t) => t.includes('ready'));
    const b = await readUntil(await open(), (t) => t.includes('ready'));
    hub.close();
    expect(hub.size).toBe(0);
    expect((await a.reader.read()).done).toBe(true);
    expect((await b.reader.read()).done).toBe(true);
  });

  it('is behind the API guard', async () => {
    const { app } = setup();
    const response = await app.request('http://localhost/api/events', {
      headers: { host: 'localhost', 'sec-fetch-site': 'cross-site' },
    });
    expect(response.status).toBe(403);
  });

  it('is absent (404) without a hub', async () => {
    const app = createApp({
      rootDir: '/nonexistent',
      uiDir: null,
      version: 'test',
      allowedHosts: [],
    });
    const response = await app.request('http://localhost/api/events', {
      headers: { host: 'localhost' },
    });
    expect(response.status).toBe(404);
  });
});
