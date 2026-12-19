import { signal } from '@preact/signals';

import type { StoreChange } from './types';

/**
 * Live updates from GET /api/events (src/events.ts). Purely additive: when
 * the stream does not work, the app behaves as without it (saves still
 * detect conflicts through If-Match).
 *
 * - live:        stream open.
 * - connecting:  first connect or reconnecting; nothing to show.
 * - unavailable: the stream fails but the server answers (proxy, stream
 *                cap, older server): no live updates, no warning.
 * - offline:     the server does not answer /api/health: "Disconnected".
 */
export type Connection = 'connecting' | 'live' | 'unavailable' | 'offline';

export const connection = signal<Connection>('connecting');

const MAX_BACKOFF_MS = 30_000;
const HEALTH_TIMEOUT_MS = 4_000;

async function serverAnswers(): Promise<boolean> {
  try {
    const response = await fetch('./api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Opens the stream; returns the function that closes it for good. */
export function connectEvents(
  onChange: (change: StoreChange) => void,
): () => void {
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let backoff = 1_000;
  let closed = false;
  let probing = false;

  const parse = (event: MessageEvent): Record<string, unknown> => {
    try {
      return JSON.parse(event.data as string) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  /** Why did it fail? Decides between "Disconnected" and quiet fallback. */
  const probe = async () => {
    if (probing) {
      return;
    }
    probing = true;
    const up = await serverAnswers();
    probing = false;
    if (!closed && connection.value !== 'live') {
      connection.value = up ? 'unavailable' : 'offline';
    }
  };

  const open = () => {
    if (closed) {
      return;
    }
    source = new EventSource('./api/events');
    source.addEventListener('ready', () => {
      backoff = 1_000;
      connection.value = 'live';
      // Events may have been missed while not connected (or before the
      // first connect): check the list and the open file.
      onChange({ kind: 'resync' });
    });
    source.addEventListener('changed', (event) => {
      const { path, etag } = parse(event as MessageEvent);
      if (typeof path === 'string') {
        onChange({
          kind: 'changed',
          id: path,
          version: typeof etag === 'string' ? etag : null,
        });
      }
    });
    source.addEventListener('removed', (event) => {
      const { path } = parse(event as MessageEvent);
      if (typeof path === 'string') {
        onChange({ kind: 'removed', id: path });
      }
    });
    source.addEventListener('rescan', () => onChange({ kind: 'list' }));
    source.addEventListener('error', () => {
      if (connection.value === 'live') {
        connection.value = 'connecting';
      }
      void probe();
      if (source?.readyState === EventSource.CLOSED) {
        // A fatal error (non-200, wrong type): the browser gives up, so
        // retry ourselves, slower each time.
        source = null;
        clearTimeout(retryTimer);
        retryTimer = setTimeout(open, backoff);
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
      }
      // Otherwise (CONNECTING) the browser retries on its own.
    });
  };

  open();
  return () => {
    closed = true;
    clearTimeout(retryTimer);
    source?.close();
  };
}
