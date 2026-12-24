import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  snippet,
} from '@codemirror/autocomplete';
import {
  type EditorState,
  Prec,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import { keymap, showTooltip, type Tooltip } from '@codemirror/view';

import {
  callSnippet,
  currentParameter,
  findMacros,
  type Macro,
  type MacroSources,
  openCalls,
} from './macros';
import { plantumlLanguage } from './plantuml-language';

/** Editor help for calling macros: completion and a parameter hint. */

function* linesOf(doc: Text): Generator<string> {
  yield* doc.iterLines();
}

function signature({ parameters }: Macro): string {
  if (!parameters) {
    return '';
  }
  const required = parameters.filter(({ optional }) => !optional);
  const names = required.map(({ name }) => name);
  return `(${[...names, ...(names.length < parameters.length ? ['…'] : [])].join(', ')})`;
}

/** Offers macros at the start of a line, where a call can stand. */
export function macroCompletion(sources: MacroSources) {
  return (context: CompletionContext): CompletionResult | null => {
    const { doc } = context.state;
    const line = doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const typed = /^\s*(\$?[\p{L}\p{N}_]*)$/u.exec(before)?.[1];
    if (typed === undefined || (!typed && !context.explicit)) {
      return null;
    }
    // Changing the name of an existing call keeps its arguments.
    const called = /^[\p{L}\p{N}_]*\(/u.test(line.text.slice(before.length));
    const options = [...findMacros(linesOf(doc), sources).values()].map(
      (macro): Completion => ({
        label: macro.name,
        type: 'function',
        detail: signature(macro),
        boost: 1,
        ...(called ? {} : { apply: snippet(callSnippet(macro)) }),
      }),
    );
    return options.length > 0
      ? {
          from: context.pos - typed.length,
          options,
          validFor: /^\$?[\p{L}\p{N}_]*$/u,
        }
      : null;
  };
}

const dismissHint = StateEffect.define<number>();

interface Hint {
  tooltip: Tooltip | null;
  /** Start of the call whose hint was closed with Esc. */
  dismissed: number | null;
}

function renderHint(macro: Macro, current: number): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'cm-parameters';
  dom.append(`${macro.name}(`);
  macro.parameters?.forEach(({ name, optional }, index) => {
    const part = document.createElement(index === current ? 'strong' : 'span');
    part.textContent = optional ? `[${name}]` : name;
    dom.append(index > 0 ? ', ' : '', part);
  });
  dom.append(')');
  return dom;
}

function findHint(
  state: EditorState,
  sources: MacroSources,
  dismissed: number | null,
): Hint {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  const none = { tooltip: null, dismissed: null };
  if (state.readOnly || !before.includes('(') || /^\s*['!]/.test(before)) {
    return none;
  }
  const calls = openCalls(before);
  if (calls.length === 0) {
    return none;
  }
  const macros = findMacros(linesOf(state.doc), sources);
  for (const call of calls) {
    const macro = macros.get(call.name);
    if (macro?.parameters?.length) {
      const pos = line.from + call.start;
      if (pos === dismissed) {
        return { tooltip: null, dismissed };
      }
      const current = currentParameter(macro.parameters, call);
      return {
        tooltip: {
          pos,
          above: true,
          create: () => ({ dom: renderHint(macro, current) }),
        },
        dismissed: null,
      };
    }
  }
  return none;
}

function parameterHint(sources: MacroSources) {
  const field = StateField.define<Hint>({
    create: () => ({ tooltip: null, dismissed: null }),
    update(hint, transaction) {
      for (const effect of transaction.effects) {
        if (effect.is(dismissHint)) {
          return { tooltip: null, dismissed: effect.value };
        }
      }
      if (!transaction.docChanged && !transaction.selection) {
        return hint;
      }
      const dismissed =
        hint.dismissed === null
          ? null
          : transaction.changes.mapPos(hint.dismissed);
      return findHint(transaction.state, sources, dismissed);
    },
    provide: (self) => showTooltip.from(self, ({ tooltip }) => tooltip),
  });
  return [
    field,
    // Before the default Esc, which only unselects.
    Prec.high(
      keymap.of([
        {
          key: 'Escape',
          run: (view) => {
            const { tooltip } = view.state.field(field);
            if (!tooltip) {
              return false;
            }
            view.dispatch({ effects: dismissHint.of(tooltip.pos) });
            return true;
          },
        },
      ]),
    ),
  ];
}

export function macroHelp(sources: MacroSources) {
  return [
    plantumlLanguage.data.of({ autocomplete: macroCompletion(sources) }),
    parameterHint(sources),
  ];
}
