import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

const COPIED_MS = 2000;

/** State of a copy button: `copied` is true for a moment after `show()`. */
export function useCopied(): { copied: boolean; show: () => void } {
  /** Time of the last copy while "Copied" is shown, else 0. */
  const copiedAt = useSignal(0);
  useEffect(() => {
    if (!copiedAt.value) {
      return;
    }
    const timer = setTimeout(() => {
      copiedAt.value = 0;
    }, COPIED_MS);
    return () => clearTimeout(timer);
  }, [copiedAt.value]);

  return {
    copied: copiedAt.value !== 0,
    show: () => {
      copiedAt.value = Date.now();
    },
  };
}
