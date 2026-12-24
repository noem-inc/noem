import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

// Every color is a CSS custom property (src/styles/global.css), so one theme
// serves light and dark; only EditorView.darkTheme is toggled.

const base = EditorView.theme({
  '&': {
    height: '100%',
    color: 'var(--fg)',
    backgroundColor: 'var(--bg)',
    fontSize: '13px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.5',
  },
  '.cm-content': { caretColor: 'var(--accent)', padding: 'var(--space-2) 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
    { backgroundColor: 'var(--editor-selection)' },
  '.cm-activeLine': { backgroundColor: 'var(--editor-active-line)' },
  '.cm-gutters': {
    backgroundColor: 'var(--bg)',
    color: 'var(--fg-muted)',
    border: 'none',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--editor-active-line)',
    color: 'var(--fg)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 12px' },
  '.cm-matchingBracket, .cm-nonmatchingBracket': {
    backgroundColor: 'var(--editor-match)',
    outline: 'none',
  },
  '.cm-searchMatch': {
    backgroundColor: 'var(--editor-search)',
    outline: '1px solid var(--editor-search-border)',
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'var(--editor-match)',
  },
  // Other occurrences of the selected text: quieter than the selection.
  '.cm-selectionMatch': { backgroundColor: 'var(--editor-search)' },
  '.cm-panels': {
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--fg)',
  },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
  '.cm-tooltip': {
    border: '1px solid var(--border)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--fg)',
    borderRadius: 'var(--radius)',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--accent)',
    color: 'var(--accent-fg)',
  },
  '.cm-parameters': {
    maxWidth: '60ch',
    padding: '2px var(--space-2)',
    fontFamily: 'var(--font-mono)',
    color: 'var(--fg-muted)',
  },
  '.cm-parameters strong': { color: 'var(--fg)' },
  '.cm-include-link:hover': { textDecoration: 'underline' },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--bg-muted)',
    border: 'none',
    color: 'var(--fg-muted)',
  },
});

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  {
    tag: tags.processingInstruction,
    color: 'var(--syn-directive)',
    fontWeight: '600',
  },
  { tag: tags.keyword, color: 'var(--syn-keyword)' },
  { tag: tags.string, color: 'var(--syn-string)' },
  { tag: tags.annotation, color: 'var(--syn-stereotype)' },
  {
    tag: tags.link,
    color: 'var(--syn-link)',
    textDecoration: 'underline',
  },
  { tag: tags.color, color: 'var(--syn-color)' },
  { tag: tags.operator, color: 'var(--syn-operator)' },
  { tag: tags.special(tags.variableName), color: 'var(--syn-variable)' },
  { tag: tags.number, color: 'var(--syn-number)' },
  { tag: tags.propertyName, color: 'var(--syn-property)' },
  { tag: tags.function(tags.variableName), color: 'var(--syn-function)' },
]);

export const editorTheme = [base, syntaxHighlighting(highlight)];
