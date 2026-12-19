import { connection } from '../documents/server-events';
import { role } from '../documents/shared-events';
import { server } from '../workspace';
import styles from './AppShell.module.css';

const ROLE_LABEL = {
  leader: 'this tab',
  follower: 'via other tab',
  solo: '',
} as const;

const ROLE_HELP = {
  leader:
    'This tab holds the connection for live updates and passes them on to the other tabs of this app.',
  follower:
    'Another tab of this app holds the connection for live updates and passes them on to this one. If it closes, a remaining tab takes over.',
  solo: 'This tab has its own connection for live updates.',
} as const;

/**
 * Header status of live updates (server mode): who holds the stream, or
 * why there are none. "Disconnected" (server not answering) stands out;
 * everything else is muted.
 */
export function LiveStatus() {
  if (!server.value) {
    return null;
  }
  const state = connection.value;
  if (state === 'offline') {
    return (
      <span
        class={styles.offline}
        role="status"
        title="The server is not responding. Saving will fail until it is back; this page reconnects on its own."
      >
        <span class={styles.dot} aria-hidden="true" />
        Disconnected
      </span>
    );
  }
  if (state === 'unavailable') {
    return (
      <span
        class={styles.live}
        title="The server answers but its live-update stream does not work (proxy, too many open streams, older server). Everything else works; reload to see changes made elsewhere."
      >
        Live updates off
      </span>
    );
  }
  if (state === 'connecting') {
    return (
      <span class={styles.live} title="Connecting for live updates…">
        Connecting…
      </span>
    );
  }
  const who = ROLE_LABEL[role.value];
  return (
    <span
      class={styles.live}
      data-role={role.value}
      title={ROLE_HELP[role.value]}
    >
      <span class={styles.dot} aria-hidden="true" />
      {who ? `Live · ${who}` : 'Live'}
    </span>
  );
}
