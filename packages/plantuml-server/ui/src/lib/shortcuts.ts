import type { KeyCombo } from './platform';

/**
 * Every keyboard shortcut the app supports: the shortcuts dialog and button
 * tooltips both read this list. Editor entries are CodeMirror's defaults
 * (basicSetup) plus ours; keep them in sync with what is actually bound.
 */

export interface Shortcut {
  description: string;
  /** Alternative combos (any of them works). */
  keys: readonly KeyCombo[];
  /** Free-text instead of / after keys, e.g. "scroll" or "then Tab". */
  note?: string;
}

export interface ShortcutGroup {
  title: string;
  items: readonly Shortcut[];
}

export const SAVE: Shortcut = { description: 'Save', keys: [['Mod', 'S']] };
export const NEW_DRAFT: Shortcut = {
  description: 'New diagram',
  // Cmd/Ctrl+N is reserved by browsers (new window).
  keys: [['Ctrl', 'Alt', 'N']],
};
export const PRESENT: Shortcut = {
  description: 'Present the diagram',
  // Cmd/Ctrl+P prints.
  keys: [['Ctrl', 'Alt', 'P']],
  note: 'Esc to leave',
};
export const SHOW_SHORTCUTS: Shortcut = {
  description: 'Show keyboard shortcuts',
  keys: [['?']],
  note: 'outside the editor',
};

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'General',
    items: [SAVE, NEW_DRAFT, SHOW_SHORTCUTS],
  },
  {
    title: 'Editor',
    items: [
      { description: 'Autocomplete', keys: [['Ctrl', 'Space']] },
      {
        description: 'Open an included file',
        keys: [['Mod']],
        note: '+ click its path',
      },
      { description: 'Toggle comment', keys: [['Mod', '/']] },
      { description: 'Find', keys: [['Mod', 'F']] },
      {
        description: 'Find next / previous',
        keys: [
          ['Mod', 'G'],
          ['Mod', 'Shift', 'G'],
        ],
      },
      { description: 'Go to line', keys: [['Mod', 'Alt', 'G']] },
      { description: 'Select next match', keys: [['Mod', 'D']] },
      { description: 'Undo', keys: [['Mod', 'Z']] },
      { description: 'Redo', keys: [['Mod', 'Shift', 'Z']] },
      { description: 'Indent / outdent', keys: [['Tab'], ['Shift', 'Tab']] },
      {
        description: 'Move line up / down',
        keys: [
          ['Alt', '↑'],
          ['Alt', '↓'],
        ],
      },
      {
        description: 'Copy line up / down',
        keys: [
          ['Shift', 'Alt', '↑'],
          ['Shift', 'Alt', '↓'],
        ],
      },
      { description: 'Leave the editor', keys: [['Esc']], note: 'then Tab' },
    ],
  },
  {
    title: 'Preview',
    items: [
      PRESENT,
      { description: 'Zoom', keys: [['Mod']], note: '+ scroll, or pinch' },
      { description: 'Pan', keys: [], note: 'Drag the diagram' },
      { description: 'Go to source line', keys: [], note: 'Click an element' },
    ],
  },
  {
    title: 'Diagram list',
    items: [
      {
        description: 'Rename',
        keys: [['F2']],
        note: 'on a list item, or double-click',
      },
      {
        description: 'Move in the list',
        keys: [['↑'], ['↓']],
        note: '← → fold folders',
      },
      {
        description: 'Open the highlighted match',
        keys: [['Enter']],
        note: 'in the filter',
      },
      {
        description: 'Rename the open diagram',
        keys: [['F2'], ['Enter']],
        note: 'on the title',
      },
    ],
  },
];
