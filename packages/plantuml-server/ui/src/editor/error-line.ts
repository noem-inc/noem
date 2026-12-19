import { type Extension, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';

/** Highlight one line (1-based) as the diagram's error line; null clears. */
export const setErrorLine = StateEffect.define<number | null>();

const errorLineDecoration = Decoration.line({ class: 'cm-plantuml-error' });

const errorLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setErrorLine)) {
        const n = effect.value;
        next =
          n !== null && n >= 1 && n <= tr.state.doc.lines
            ? Decoration.set([
                errorLineDecoration.range(tr.state.doc.line(n).from),
              ])
            : Decoration.none;
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function errorLine(): Extension {
  return [
    errorLineField,
    EditorView.baseTheme({
      '.cm-plantuml-error': {
        backgroundColor: 'var(--editor-error-line)',
        textDecoration: 'underline wavy var(--danger)',
        textDecorationSkipInk: 'none',
        textUnderlineOffset: '3px',
      },
    }),
  ];
}
