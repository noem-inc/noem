/**
 * Copies text that may still be loading. Call it directly from the click
 * handler: Safari only allows clipboard access that starts within the click,
 * so the pending text is handed over as a promise.
 */
export async function copyText(text: Promise<string>): Promise<void> {
  // Missing on plain http other than localhost (`--host 0.0.0.0`).
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard && typeof ClipboardItem !== 'undefined') {
    try {
      const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
      await clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      return;
    } catch {
      // No support for promised content, or not allowed: try the older ways.
    }
  }
  const value = await text;
  try {
    if (clipboard) {
      await clipboard.writeText(value);
      return;
    }
  } catch {
    // Fall through.
  }
  copyWithSelection(value);
}

/**
 * Whether images can be copied. Not on plain http other than localhost
 * (`--host 0.0.0.0`), and unlike text there is no older way to fall back to.
 */
export function canCopyImage(): boolean {
  return (
    !!(navigator.clipboard as Clipboard | undefined) &&
    typeof ClipboardItem !== 'undefined'
  );
}

/** Copies a PNG that may still be encoding; call it like `copyText`. */
export async function copyPng(png: Promise<Blob>): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch {
    // No support for promised content: retry with the finished image. If
    // encoding was what failed, this throws the actual reason.
    const blob = await png;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  }
}

function copyWithSelection(value: string): void {
  const focused = document.activeElement;
  const area = document.createElement('textarea');
  area.value = value;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (focused instanceof HTMLElement) {
    focused.focus();
  }
  if (!copied) {
    throw new Error('The browser did not allow copying.');
  }
}
