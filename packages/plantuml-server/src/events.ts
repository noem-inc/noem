import type { Context } from 'hono';
import { type SSEStreamingApi, streamSSE } from 'hono/streaming';

import type { RootWatcher, WatchEvent } from './watch.js';

export interface EventHubOptions {
  /** Open streams allowed at once; more get 503 (the UI works without). */
  maxClients?: number;
  /** `ping` event sent this often: keeps proxies open, lets the page
   * detect a dead stream. */
  heartbeatMs?: number;
}

export interface EventHub {
  /** GET /api/events handler (Server-Sent Events). */
  handle(c: Context): Response | Promise<Response>;
  /** Ends every open stream (server shutdown). */
  close(): void;
  /** Open streams (tests, diagnostics). */
  readonly size: number;
}

/**
 * Pushes watcher events to browsers as Server-Sent Events:
 *
 *   event: ready     data: {}                      (sent first; resync now)
 *   event: changed   data: {"path":..,"etag":..}  (new or edited file)
 *   event: removed   data: {"path":..}
 *   event: rescan    data: {}                      (reload the whole list)
 *   event: ping      data: {}                      (every 25 s, keep-alive)
 *
 * There is no replay: a client that reconnects gets `ready` and resyncs
 * (list + open file) instead. Everything is optional for the UI: without
 * this stream it behaves as before, just without live updates.
 */
export function createEventHub(
  watcher: RootWatcher,
  { maxClients = 32, heartbeatMs = 25_000 }: EventHubOptions = {},
): EventHub {
  const streams = new Map<SSEStreamingApi, () => void>();

  return {
    get size() {
      return streams.size;
    },

    handle(c) {
      if (streams.size >= maxClients) {
        return c.json(
          { error: 'Too many open event streams; live updates are off.' },
          503,
        );
      }
      c.header('X-Accel-Buffering', 'no'); // nginx: do not buffer the stream
      return streamSSE(c, async (stream) => {
        // Writes are queued so events keep their order.
        let queue = Promise.resolve();
        const send = (write: () => Promise<void>) => {
          queue = queue.then(write).catch(() => stream.abort());
        };

        let finish: () => void = () => undefined;
        const done = new Promise<void>((resolve) => {
          finish = resolve;
        });
        const unsubscribe = watcher.subscribe((event: WatchEvent) => {
          const { type, ...data } = event;
          send(() =>
            stream.writeSSE({ event: type, data: JSON.stringify(data) }),
          );
        });
        // A real event (not an SSE comment) so the page can notice a stream
        // that silently stopped (e.g. a proxy holding a dead connection).
        const heartbeat = setInterval(
          () => send(() => stream.writeSSE({ event: 'ping', data: '{}' })),
          heartbeatMs,
        );
        const cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          streams.delete(stream);
          finish();
        };
        streams.set(stream, cleanup);
        stream.onAbort(cleanup);

        // `retry`: how long the browser waits before reconnecting.
        send(() =>
          stream.writeSSE({ event: 'ready', data: '{}', retry: 3000 }),
        );
        await done; // keep the response open until the client goes away
      });
    },

    close() {
      for (const [stream, cleanup] of streams) {
        cleanup();
        void stream.close().catch(() => undefined);
      }
    },
  };
}
