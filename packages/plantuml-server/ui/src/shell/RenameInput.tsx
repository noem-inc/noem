import { useEffect, useRef } from 'preact/hooks';

interface RenameInputProps {
  name: string;
  class?: string;
  /** Called with the trimmed new name when it changed and is non-empty. */
  onRename: (name: string) => void;
  /** Always called when editing ends (commit or cancel). */
  onDone: () => void;
}

/**
 * Inline name editor: focused and selected on mount. Enter or blur commits,
 * Escape cancels.
 */
export function RenameInput({
  name,
  class: className,
  onRename,
  onDone,
}: RenameInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (finished.current) {
      return;
    }
    finished.current = true;
    const next = input.current?.value.trim() ?? '';
    if (commit && next && next !== name) {
      onRename(next);
    }
    onDone();
  };

  return (
    <input
      ref={input}
      class={className}
      aria-label={`Rename ${name}`}
      defaultValue={name}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(true);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        }
      }}
      onBlur={() => finish(true)}
    />
  );
}
