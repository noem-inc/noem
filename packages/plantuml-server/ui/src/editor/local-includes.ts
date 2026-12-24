import type {
  CompletionContext,
  CompletionResult,
} from '@codemirror/autocomplete';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';

import { isMac, keyLabel } from '../lib/platform';
import { relativeIncludePath } from '../render/includes';
import { plantumlLanguage } from './plantuml-language';

/** Local `!include` paths in the editor: completion and Cmd/Ctrl+click. */

export interface IncludeFiles {
  /** Paths of all files, relative to the root. */
  paths: readonly string[];
  /** Path of the open file: not offered, and its folder is the base. */
  open: string;
}

const DIRECTIVE = String.raw`^\s*!include(?:_once|_many|sub)?\s+`;
const TYPED_PATH = new RegExp(`${DIRECTIVE}([^<!]*)$`);
const INCLUDE_LINE = new RegExp(`${DIRECTIVE}([^<!]+)`, 'g');

/**
 * The local path an include line names, without its `!selector`, and where it
 * starts. null = no include, a library or URL, or a path with variables,
 * which only the preprocessor can resolve.
 */
export function localInclude(
  line: string,
): { path: string; start: number } | null {
  const match = new RegExp(INCLUDE_LINE.source).exec(line);
  const written = match?.[1]?.replace(/\/'.*$/, '').trimEnd();
  if (!match || !written || /^https?:|\$/i.test(written)) {
    return null;
  }
  return { path: written, start: match[0].length - (match[1]?.length ?? 0) };
}

/** Completes local include paths, written relative to the open file. */
export function includeCompletion(files: () => IncludeFiles | null) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const typed = TYPED_PATH.exec(before)?.[1];
    const available = typed === undefined ? null : files();
    if (typed === undefined || !available) {
      return null;
    }
    const { paths, open } = available;
    const folder = open.slice(0, Math.max(0, open.lastIndexOf('/')));
    // Typed "./": keep it, or no suggestion would match.
    const dotted = typed.startsWith('./');
    return {
      from: context.pos - typed.length,
      options: paths
        // "!" would be read as the start of a selector.
        .filter((path) => path !== open && !path.includes('!'))
        .map((path) => ({ path, relative: relativeIncludePath(folder, path) }))
        .filter(({ relative }) => !dotted || !relative.startsWith('../'))
        .map(({ path, relative }) => ({
          label: dotted ? `./${relative}` : relative,
          type: 'text',
          // Fragments made for including come first.
          boost: /\.iuml$/i.test(path) ? 1 : 0,
        })),
      validFor: (text) =>
        /^[^<!]*$/.test(text) && text.startsWith('./') === dotted,
    };
  };
}

const LINK_CLASS = 'cm-include-link';
const link = Decoration.mark({
  class: LINK_CLASS,
  attributes: { title: `${keyLabel(['Mod'])}${isMac ? '' : '+'}click to open` },
});

const matcher = new MatchDecorator({
  regexp: INCLUDE_LINE,
  decorate: (add, from, _to, match) => {
    const include = localInclude(match[0]);
    if (include) {
      const start = from + include.start;
      add(start, start + include.path.length, link);
    }
  },
});

const links = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = matcher.createDeco(view);
    }
    update(update: ViewUpdate) {
      this.decorations = matcher.updateDeco(update, this.decorations);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Editor extension; `files` returns null when there are no local files. */
export function localIncludes(options: {
  files: () => IncludeFiles | null;
  open: (path: string) => void;
}) {
  return [
    plantumlLanguage.data.of({
      autocomplete: includeCompletion(options.files),
    }),
    links,
    EditorView.domEventHandlers({
      mousedown(event, view) {
        // Ctrl+click is the context menu on Mac.
        const mod = isMac ? event.metaKey : event.ctrlKey;
        const target = (event.target as Element).closest(`.${LINK_CLASS}`);
        if (!mod || event.button !== 0 || !target) {
          return false;
        }
        const line = view.state.doc.lineAt(view.posAtDOM(target));
        const include = localInclude(line.text);
        if (!include) {
          return false;
        }
        event.preventDefault();
        options.open(include.path);
        return true;
      },
    }),
  ];
}
