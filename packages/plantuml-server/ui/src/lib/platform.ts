export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Key tokens: `Mod` (Cmd on Mac, Ctrl elsewhere), `Ctrl`, `Alt`, `Shift`, or a
 * literal key ("S", "?", "↑", "Space", ...).
 */
export type KeyCombo = readonly string[];

const MAC_SYMBOLS: Record<string, string> = {
  Mod: '⌘',
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
};
const OTHER_NAMES: Record<string, string> = { Mod: 'Ctrl' };

/** Display tokens for this platform, e.g. ['Mod','S'] -> ['⌘','S']. */
export function keyTokens(combo: KeyCombo): string[] {
  return combo.map((key) =>
    isMac ? (MAC_SYMBOLS[key] ?? key) : (OTHER_NAMES[key] ?? key),
  );
}

/** One-line label, e.g. "⌘S" on Mac, "Ctrl+S" elsewhere. */
export function keyLabel(combo: KeyCombo): string {
  return keyTokens(combo).join(isMac ? '' : '+');
}
