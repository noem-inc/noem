import { signal } from '@preact/signals';

import { connection, openStream } from './server-events';
import type { StoreChange } from './types';

/**
 * One event stream per browser instead of one per tab. Browsers allow only
 * six HTTP/1.1 connections per host, shared by all tabs; a stream per tab
 * would starve saves and list requests once a few tabs are open.
 *
 * Every tab asks for the same Web Lock. The holder (leader) opens the
 * stream and relays events and its connection state over a
 * BroadcastChannel; the others (followers) only listen.
 *
 * - Leader tab closes / crashes / navigates: the browser releases the lock,
 *   the next tab takes it and opens a stream; the server's `ready` makes
 *   every tab resync, so changes during the hand-over are not lost.
 * - Leader frozen (background tab): a follower coming to the foreground
 *   pings it; no answer within 2 s -> it steals the lock. The old leader
 *   notices (its lock request rejects) and becomes a follower.
 * - No Web Locks / BroadcastChannel: every tab has its own stream (solo).
 */

export type Role = 'leader' | 'follower' | 'solo';

/** This tab's part in sharing the stream (header indicator). */
export const role = signal<Role>('solo');

const LOCK = 'noem-plantuml:events';
const CHANNEL = 'noem-plantuml:events';
const PING_TIMEOUT_MS = 2_000;

type Message =
  | { type: 'change'; change: StoreChange }
  | { type: 'state'; connection: typeof connection.value }
  | { type: 'hello' }
  | { type: 'ping'; id: string }
  | { type: 'pong'; id: string };

export function connectShared(
  onChange: (change: StoreChange) => void,
): () => void {
  if (!('locks' in navigator) || typeof BroadcastChannel === 'undefined') {
    role.value = 'solo';
    return openStream(onChange);
  }

  const channel = new BroadcastChannel(CHANNEL);
  const post = (message: Message) => channel.postMessage(message);
  let closed = false;
  let closeStream: (() => void) | null = null;
  let stopBroadcast: (() => void) | null = null;
  /** Resolving it gives the lock back (leader stepping down on close). */
  let release: (() => void) | null = null;
  const pings = new Map<string, () => void>();

  const becomeLeader = () => {
    role.value = 'leader';
    // Our own state goes to the followers on every change.
    stopBroadcast = connection.subscribe((value) =>
      post({ type: 'state', connection: value }),
    );
    closeStream = openStream((change) => {
      onChange(change);
      post({ type: 'change', change });
    });
  };

  const becomeFollower = () => {
    closeStream?.();
    closeStream = null;
    stopBroadcast?.();
    stopBroadcast = null;
    role.value = 'follower';
    post({ type: 'hello' }); // the leader answers with its state
  };

  const requestLock = (steal = false) => {
    if (closed) {
      return;
    }
    navigator.locks
      .request(LOCK, { steal }, () => {
        if (closed) {
          return;
        }
        becomeLeader();
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch(() => {
        // Stolen by a tab that thought we were frozen: step down, queue up.
        if (!closed) {
          becomeFollower();
          requestLock();
        }
      });
  };

  channel.onmessage = (event: MessageEvent<Message>) => {
    const message = event.data;
    if (role.value === 'leader') {
      if (message.type === 'hello') {
        post({ type: 'state', connection: connection.value });
      } else if (message.type === 'ping') {
        post({ type: 'pong', id: message.id });
      }
      return;
    }
    if (message.type === 'change') {
      onChange(message.change);
    } else if (message.type === 'state') {
      connection.value = message.connection;
    } else if (message.type === 'pong') {
      pings.get(message.id)?.();
    }
  };

  /** Coming to the foreground: make sure someone is actually listening. */
  const onVisible = () => {
    if (document.visibilityState !== 'visible' || role.value !== 'follower') {
      return;
    }
    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      pings.delete(id);
      if (role.value === 'follower' && !closed) {
        requestLock(true);
      }
    }, PING_TIMEOUT_MS);
    pings.set(id, () => {
      clearTimeout(timer);
      pings.delete(id);
    });
    post({ type: 'ping', id });
  };
  document.addEventListener('visibilitychange', onVisible);

  // Until the lock is ours, listen to whoever has it.
  becomeFollower();
  requestLock();

  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onVisible);
    closeStream?.();
    stopBroadcast?.();
    release?.();
    channel.close();
  };
}
