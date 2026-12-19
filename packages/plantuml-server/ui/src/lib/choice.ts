import { signal } from '@preact/signals';

/**
 * Promise-based replacement for confirm() with more than two answers,
 * rendered by shell/ChoiceDialog.tsx. One question at a time.
 */

export interface ChoiceOption {
  id: string;
  label: string;
  /** primary: the recommended answer (highlighted); danger: destructive. */
  variant?: 'primary' | 'danger' | 'default';
}

export interface ChoiceRequest {
  title: string;
  message: string;
  options: ChoiceOption[];
  /** Option focused on open (Enter picks it). Default: the first, which
   * should be the safe one. */
  focus?: string;
}

interface PendingChoice extends ChoiceRequest {
  resolve: (id: string | null) => void;
}

export const pendingChoice = signal<PendingChoice | null>(null);

/** Resolves with the chosen option id, or null when dismissed (Esc). */
export function choose(request: ChoiceRequest): Promise<string | null> {
  pendingChoice.value?.resolve(null);
  return new Promise((resolve) => {
    pendingChoice.value = { ...request, resolve };
  });
}

export function answerChoice(id: string | null): void {
  const pending = pendingChoice.value;
  pendingChoice.value = null;
  pending?.resolve(id);
}
