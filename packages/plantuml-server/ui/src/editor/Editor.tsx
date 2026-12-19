import { Compartment, EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { effect } from '@preact/signals';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'preact/hooks';

import { errorLine, revealLine, setSource, source, status } from '../document';
import { theme } from '../theme';
import styles from './Editor.module.css';
import { editorTheme } from './editor-theme';
import { errorLine as errorLineExtension, setErrorLine } from './error-line';
import { indentKeymap } from './indent';
import { plantuml } from './plantuml-language';

interface EditorProps {
  /** Cmd/Ctrl+S. The browser's "save page" is always suppressed. */
  onSave?: () => void;
}

/** CodeMirror editor bound to the current document's source. */
export function Editor({ onSave }: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  useEffect(() => {
    const parent = host.current;
    if (!parent) {
      return;
    }
    const darkMode = new Compartment();
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: source.peek(),
        extensions: [
          Prec.high(
            keymap.of([
              {
                key: 'Mod-s',
                preventDefault: true,
                run: () => {
                  onSaveRef.current?.();
                  return true;
                },
              },
            ]),
          ),
          basicSetup,
          // Tab indents; Esc then Tab moves focus out (CodeMirror default).
          keymap.of(indentKeymap),
          plantuml(),
          errorLineExtension(),
          editorTheme,
          darkMode.of(EditorView.darkTheme.of(theme.peek() === 'dark')),
          EditorView.contentAttributes.of({ 'aria-label': 'PlantUML source' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              setSource(update.state.doc.toString());
            }
          }),
        ],
      }),
    });

    const disposeTheme = effect(() => {
      view.dispatch({
        effects: darkMode.reconfigure(
          EditorView.darkTheme.of(theme.value === 'dark'),
        ),
      });
    });
    // External document changes (opening another draft / file) replace the
    // editor content; our own edits already match and are skipped.
    const disposeSource = effect(() => {
      const text = source.value;
      if (text !== view.state.doc.toString()) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
        });
      }
    });

    // Re-applied after every render (status changes each time), not only when
    // the line number changes: replacing the text drops the old decoration.
    const disposeErrorLine = effect(() => {
      status.value;
      view.dispatch({ effects: setErrorLine.of(errorLine.peek() ?? null) });
    });
    const disposeReveal = effect(() => {
      const request = revealLine.value;
      if (!request || request.line > view.state.doc.lines) {
        return;
      }
      const line = view.state.doc.line(request.line);
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
      });
      view.focus();
    });

    return () => {
      disposeTheme();
      disposeSource();
      disposeErrorLine();
      disposeReveal();
      view.destroy();
    };
  }, []);

  return <div ref={host} class={styles.editor} />;
}
