import { effect, type Signal, signal } from '@preact/signals';

/** Prefix for every localStorage key the app owns. */
export const STORAGE_PREFIX = '@noem/plantuml:';

/**
 * A signal backed by localStorage (JSON). Invalid or missing stored values
 * fall back to `initial`; storage errors (private mode, quota) are ignored.
 */
export function persistedSignal<T>(
  key: string,
  initial: T,
  isValid: (value: unknown) => value is T,
): Signal<T> {
  const storageKey = STORAGE_PREFIX + key;
  let start = initial;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (isValid(parsed)) {
        start = parsed;
      }
    }
  } catch {
    // ignore: unreadable storage or malformed JSON
  }

  const s = signal(start);
  effect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(s.value));
    } catch {
      // ignore: storage unavailable or full
    }
  });
  return s;
}
