import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import styles from './RenameInput.module.css';

interface RenameInputProps {
  name: string;
  /** Class of the <input>. */
  class?: string;
  /** Class of the wrapper (width constraints). */
  wrapperClass?: string;
  /**
   * Called with the trimmed new name when it changed and is non-empty.
   * May resolve with an error message: the input then stays open and shows
   * it, so the name can be corrected.
   */
  onRename: (name: string) => Promise<string | null> | undefined;
  /** Called when editing ends (successful commit or cancel). */
  onDone: () => void;
}

/**
 * Inline name editor: focused and selected on mount. Enter or blur commits,
 * Escape cancels. A failed rename keeps it open with the reason below.
 */
export function RenameInput({
  name,
  class: className,
  wrapperClass,
  onRename,
  onDone,
}: RenameInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const busy = useRef(false);
  const error = useSignal<string | null>(null);
  /** Value that failed: blurring away from it cancels instead of retrying. */
  const failedValue = useRef<string | null>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const end = () => {
    finished.current = true;
    onDone();
  };

  const finish = async (commit: boolean, fromBlur = false) => {
    if (finished.current || busy.current) {
      return;
    }
    const next = input.current?.value.trim() ?? '';
    if (!commit || !next || next === name) {
      end();
      return;
    }
    if (fromBlur && next === failedValue.current) {
      end(); // leaving a name that already failed: give up quietly
      return;
    }
    busy.current = true;
    const message = await onRename(next);
    busy.current = false;
    if (message) {
      failedValue.current = next;
      error.value = message;
      input.current?.focus();
      input.current?.select();
      return;
    }
    end();
  };

  return (
    <span class={`${styles.wrapper} ${wrapperClass ?? ''}`}>
      <input
        ref={input}
        class={className}
        aria-label={`Rename ${name}`}
        aria-invalid={error.value ? true : undefined}
        aria-describedby={error.value ? 'rename-error' : undefined}
        defaultValue={name}
        onInput={() => {
          error.value = null;
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void finish(true);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            void finish(false);
          }
        }}
        onBlur={() => void finish(true, true)}
      />
      {error.value && (
        <span id="rename-error" class={styles.error} role="alert">
          {error.value}
        </span>
      )}
    </span>
  );
}
