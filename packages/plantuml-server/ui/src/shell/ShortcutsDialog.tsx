import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { keyTokens } from '../lib/platform';
import { SHORTCUT_GROUPS, type Shortcut } from '../lib/shortcuts';
import styles from './ShortcutsDialog.module.css';

export const shortcutsOpen = signal(false);

/** Typing somewhere: inputs, textareas, selects, contenteditable (editor). */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    !!el &&
    (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
  );
}

// `?` opens the dialog when not typing (Shift+/ on most layouts).
window.addEventListener('keydown', (event) => {
  if (
    event.key === '?' &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !isTyping(event.target)
  ) {
    event.preventDefault();
    shortcutsOpen.value = true;
  }
});

function Keys({ shortcut }: { shortcut: Shortcut }) {
  return (
    <span class={styles.keys}>
      {shortcut.keys.map((combo, i) => (
        <span key={combo.join('+')} class={styles.combo}>
          {i > 0 && <span class={styles.or}>or</span>}
          {keyTokens(combo).map((token) => (
            <kbd key={token} class={styles.kbd}>
              {token}
            </kbd>
          ))}
        </span>
      ))}
      {shortcut.note && <span class={styles.note}>{shortcut.note}</span>}
    </span>
  );
}

/** Modal list of keyboard shortcuts (native <dialog>: focus trap, Esc). */
export function ShortcutsDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const open = shortcutsOpen.value;

  // A click on the backdrop lands on the <dialog> element itself: close.
  // (Keyboard users close with Esc, built into <dialog>.)
  useEffect(() => {
    const el = dialog.current;
    const onClick = (event: MouseEvent) => {
      if (event.target === el) {
        shortcutsOpen.value = false;
      }
    };
    el?.addEventListener('click', onClick);
    return () => el?.removeEventListener('click', onClick);
  }, []);

  useEffect(() => {
    const el = dialog.current;
    if (!el) {
      return;
    }
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      class={styles.dialog}
      aria-labelledby="shortcuts-title"
      onClose={() => {
        shortcutsOpen.value = false;
      }}
    >
      <div class={styles.content}>
        <header class={styles.header}>
          <h2 id="shortcuts-title" class={styles.title}>
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            class={styles.close}
            aria-label="Close"
            onClick={() => {
              shortcutsOpen.value = false;
            }}
          >
            ×
          </button>
        </header>
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} class={styles.group}>
            <h3 class={styles.groupTitle}>{group.title}</h3>
            <dl class={styles.list}>
              {group.items.map((item) => (
                <div key={item.description} class={styles.row}>
                  <dt>{item.description}</dt>
                  <dd>
                    <Keys shortcut={item} />
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </dialog>
  );
}
