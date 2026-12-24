import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { effect } from '@preact/signals';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'preact/hooks';

import {
  cursor,
  errorLine,
  revealLine,
  setSource,
  source,
  status,
  takeKeepView,
} from '../document';
import { iconToInsert } from '../icons/icons';
import { insertIcon } from '../icons/insert';
import { minimalChange } from '../lib/text-diff';
import { theme } from '../theme';
import {
  includeFiles,
  macroSources,
  openInclude,
  readOnly,
} from '../workspace';
import styles from './Editor.module.css';
import { editorTheme } from './editor-theme';
import { errorLine as errorLineExtension, setErrorLine } from './error-line';
import { indentKeymap } from './indent';
import { localIncludes } from './local-includes';
import { macroHelp } from './macro-help';
import { plantuml } from './plantuml-language';

/**
 * CodeMirror editor bound to the current document's source. Cmd/Ctrl+S is
 * handled page-wide (workspace.ts), not here.
 */
export function Editor() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = host.current;
    if (!parent) {
      return;
    }
    const darkMode = new Compartment();
    const editing = new Compartment();
    // A fresh state per opened document: no undo history across files.
    const createState = (doc: string) =>
      EditorState.create({
        doc,
        extensions: [
          basicSetup,
          // Tab indents; Esc then Tab moves focus out (CodeMirror default).
          keymap.of(indentKeymap),
          plantuml(),
          localIncludes({
            files: includeFiles,
            open: (path) => void openInclude(path),
          }),
          macroHelp(macroSources),
          errorLineExtension(),
          editorTheme,
          darkMode.of(EditorView.darkTheme.of(theme.peek() === 'dark')),
          editing.of(EditorState.readOnly.of(readOnly.peek())),
          EditorView.contentAttributes.of({ 'aria-label': 'PlantUML source' }),
          EditorView.updateListener.of((update) => {
            const text = update.state.doc.toString();
            // Changes pushed in from `source` already match: no re-render.
            if (update.docChanged && text !== source.peek()) {
              setSource(text);
            }
            const { doc, selection } = update.state;
            const { line, typing } = cursor.peek();
            const now = doc.lineAt(selection.main.head).number;
            if (update.docChanged) {
              if (now !== line || !typing) {
                cursor.value = { line: now, typing: true };
              }
            } else if (update.selectionSet) {
              cursor.value = { line: now, typing: false };
            }
          }),
        ],
      });
    const view = new EditorView({ parent, state: createState(source.peek()) });

    const disposeTheme = effect(() => {
      view.dispatch({
        effects: darkMode.reconfigure(
          EditorView.darkTheme.of(theme.value === 'dark'),
        ),
      });
    });
    // Known only once the server has answered. The cursor keeps working.
    const disposeEditing = effect(() => {
      view.dispatch({
        effects: editing.reconfigure(EditorState.readOnly.of(readOnly.value)),
      });
    });
    // External document changes replace the editor content; our own edits
    // already match and are skipped. Opening another document resets the
    // view; a reload of the same file (changed on disk) is applied as the
    // smallest edit, so CodeMirror keeps the cursor and scroll position.
    const disposeSource = effect(() => {
      const text = source.value;
      const current = view.state.doc.toString();
      const keep = takeKeepView();
      if (text === current) {
        return;
      }
      if (keep) {
        view.dispatch({ changes: minimalChange(current, text) });
      } else {
        const hadFocus = view.hasFocus;
        view.setState(createState(text));
        cursor.value = { line: 1, typing: false };
        view.dispatch({ effects: setErrorLine.of(errorLine.peek() ?? null) });
        if (hadFocus) {
          view.focus();
        }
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
      const { text = '', column = 0 } = request;
      // -1: the line changed since it was searched (unsaved edits).
      const index = line.text.startsWith(text, column)
        ? column
        : line.text.indexOf(text);
      const from = line.from + Math.max(0, index);
      const range = EditorSelection.range(
        from,
        index === -1 ? from : from + text.length,
      );
      view.dispatch({
        selection: range,
        effects: EditorView.scrollIntoView(range, { y: 'center' }),
      });
      view.focus();
    });

    const disposeIcon = effect(() => {
      const request = iconToInsert.value;
      if (request && !view.state.readOnly) {
        view.dispatch(insertIcon(view.state, request.icon, macroSources));
        view.focus();
      }
    });

    return () => {
      disposeIcon();
      disposeTheme();
      disposeEditing();
      disposeSource();
      disposeErrorLine();
      disposeReveal();
      view.destroy();
    };
  }, []);

  return <div ref={host} class={styles.editor} />;
}
