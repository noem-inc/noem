import type { ComponentChildren } from 'preact';

import { persistedSignal } from '../lib/persisted';
import { keyLabel } from '../lib/platform';
import { SHOW_SHORTCUTS } from '../lib/shortcuts';
import { presenting } from '../preview/present';
import { readOnly } from '../workspace';
import styles from './AppShell.module.css';
import { ChoiceDialog } from './ChoiceDialog';
import { LiveStatus } from './LiveStatus';
import { NewDiagramDialog } from './NewDiagramDialog';
import { ShortcutsDialog, shortcutsOpen } from './ShortcutsDialog';
import { ThemeToggle } from './ThemeToggle';

const sidebarOpen = persistedSignal(
  'sidebar-open',
  true,
  (v): v is boolean => typeof v === 'boolean',
);

interface AppShellProps {
  sidebar: ComponentChildren;
  children: ComponentChildren;
}

/** Header + collapsible sidebar + main area. */
export function AppShell({ sidebar, children }: AppShellProps) {
  const open = sidebarOpen.value;
  return (
    <div
      class={styles.shell}
      data-sidebar={open ? 'open' : 'closed'}
      data-presenting={presenting.value}
    >
      <header class={styles.header}>
        <button
          type="button"
          class={styles.iconButton}
          aria-label={open ? 'Hide sidebar' : 'Show sidebar'}
          aria-expanded={open}
          aria-controls="sidebar"
          title={open ? 'Hide sidebar' : 'Show sidebar'}
          onClick={() => {
            sidebarOpen.value = !open;
          }}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect
              x="1.5"
              y="2.5"
              width="13"
              height="11"
              rx="1.5"
              fill="none"
              stroke="currentColor"
            />
            <path d="M6 3v10" stroke="currentColor" />
          </svg>
        </button>
        <h1 class={styles.title}>PlantUML</h1>
        <div class={styles.spacer} />
        {readOnly.value && (
          <span
            class={styles.badge}
            title="The server was started with --read-only: diagrams can be viewed but not changed."
          >
            Read-only
          </span>
        )}
        <LiveStatus />
        <button
          type="button"
          class={styles.iconButton}
          aria-label="Keyboard shortcuts"
          aria-haspopup="dialog"
          aria-keyshortcuts="Shift+?"
          title={`Keyboard shortcuts (${keyLabel(SHOW_SHORTCUTS.keys[0] ?? [])})`}
          onClick={() => {
            shortcutsOpen.value = true;
          }}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <rect
              x="1.5"
              y="4"
              width="13"
              height="8.5"
              rx="1.5"
              fill="none"
              stroke="currentColor"
            />
            <path
              d="M4 6.5h1M7.5 6.5h1M11 6.5h1M4 9h.01M5.5 10h5M11 9h1"
              stroke="currentColor"
              stroke-linecap="round"
            />
          </svg>
        </button>
        <ThemeToggle />
      </header>
      <ShortcutsDialog />
      <NewDiagramDialog />
      <ChoiceDialog />
      <aside id="sidebar" class={styles.sidebar} hidden={!open}>
        {sidebar}
      </aside>
      <main class={styles.main}>{children}</main>
    </div>
  );
}
