import { useRef } from 'preact/hooks';

import { hrefFor, usersOf } from '../workspace';
import styles from './EditorPane.module.css';

/** "Used by N": lists the files that include the open one. */
export function UsedBy({ id }: { id: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const users = usersOf(id);
  if (users.length === 0) {
    return null;
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        class={styles.copy}
        title="Files that include this one"
        onClick={() => {
          const box = button.current?.getBoundingClientRect();
          const el = list.current;
          if (box && el) {
            el.style.top = `${box.bottom + 4}px`;
            el.style.left = `${box.left}px`;
          }
        }}
        popovertarget="used-by"
      >
        Used by {users.length}
      </button>
      <nav
        ref={list}
        id="used-by"
        popover="auto"
        class={styles.usedBy}
        aria-label="Files that include this one"
      >
        {users.map((user) => (
          <a
            key={user}
            class={styles.usedByLink}
            href={hrefFor(user)}
            onClick={() => list.current?.hidePopover()}
          >
            {user}
          </a>
        ))}
      </nav>
    </>
  );
}
