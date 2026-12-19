import { useEffect, useRef } from 'preact/hooks';

import { answerChoice, pendingChoice } from '../lib/choice';
import styles from './Dialog.module.css';

/** Renders the pending `choose()` question (lib/choice.ts). */
export function ChoiceDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = pendingChoice.value;

  useEffect(() => {
    const el = dialog.current;
    if (pending && el && !el.open) {
      el.showModal();
      // Focus the safe answer, not the highlighted one: a quick Enter must
      // not overwrite or discard anything.
      const id = pending.focus ?? pending.options[0]?.id;
      el.querySelector<HTMLButtonElement>(`[data-choice="${id}"]`)?.focus();
    } else if (!pending && el?.open) {
      el.close();
    }
  }, [pending]);

  return (
    <dialog
      ref={dialog}
      class={styles.dialog}
      aria-labelledby="choice-title"
      aria-describedby="choice-message"
      // Esc (cancel) and any other close: "no answer".
      onClose={() => answerChoice(null)}
    >
      {pending && (
        <div class={styles.body}>
          <h2 id="choice-title" class={styles.title}>
            {pending.title}
          </h2>
          <p id="choice-message" class={styles.message}>
            {pending.message}
          </p>
          <div class={styles.actions}>
            {pending.options.map((option) => (
              <button
                key={option.id}
                type="button"
                class={styles.button}
                data-variant={option.variant ?? 'default'}
                data-choice={option.id}
                onClick={() => answerChoice(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
