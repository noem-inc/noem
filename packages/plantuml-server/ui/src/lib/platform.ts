export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export const saveShortcut = isMac ? '⌘S' : 'Ctrl+S';
/** Cmd/Ctrl+N is reserved by browsers (new window), so Ctrl+Alt+N. */
export const newShortcut = isMac ? '⌃⌥N' : 'Ctrl+Alt+N';
