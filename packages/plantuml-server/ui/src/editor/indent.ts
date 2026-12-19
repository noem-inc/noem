import { indentUnit } from '@codemirror/language';
import { EditorSelection } from '@codemirror/state';
import type { Command, KeyBinding } from '@codemirror/view';

// Tab / Shift-Tab indentation (equivalent of @codemirror/commands'
// indentWithTab, without the extra dependency). Esc then Tab still moves
// focus out of the editor (CodeMirror's tab-focus escape hatch).

/** Tab: insert an indent unit at a caret, or indent every selected line. */
const indentMore: Command = (view) => {
  const { state } = view;
  const unit = state.facet(indentUnit);
  if (state.selection.ranges.every((r) => r.empty)) {
    view.dispatch(state.replaceSelection(unit), {
      scrollIntoView: true,
      userEvent: 'input.indent',
    });
    return true;
  }
  const changes = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    for (
      let pos = range.from;
      pos <= range.to;
      pos = state.doc.lineAt(pos).to + 1
    ) {
      const line = state.doc.lineAt(pos);
      if (!seen.has(line.number)) {
        seen.add(line.number);
        changes.push({ from: line.from, insert: unit });
      }
    }
  }
  view.dispatch({ changes, userEvent: 'input.indent' });
  return true;
};

/** Shift-Tab: remove up to one indent unit from every touched line. */
const indentLess: Command = (view) => {
  const { state } = view;
  const size = state.facet(indentUnit).length;
  const changes = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    for (
      let pos = range.from;
      pos <= range.to;
      pos = state.doc.lineAt(pos).to + 1
    ) {
      const line = state.doc.lineAt(pos);
      if (seen.has(line.number)) {
        continue;
      }
      seen.add(line.number);
      const lead = /^[ \t]*/.exec(line.text)?.[0] ?? '';
      const remove = lead.startsWith('\t') ? 1 : Math.min(lead.length, size);
      if (remove) {
        changes.push({ from: line.from, to: line.from + remove });
      }
    }
  }
  if (changes.length) {
    view.dispatch({
      changes,
      selection: EditorSelection.create(state.selection.ranges).map(
        state.changes(changes),
      ),
      userEvent: 'delete.dedent',
    });
  }
  return true;
};

export const indentKeymap: readonly KeyBinding[] = [
  { key: 'Tab', run: indentMore, shift: indentLess },
];
