import { snippet } from '@codemirror/autocomplete';
import type {
  EditorState,
  Transaction,
  TransactionSpec,
} from '@codemirror/state';

import {
  callSnippet,
  findMacros,
  includedLibraries,
  type MacroSources,
} from '../editor/macros';
import { findNames } from '../editor/names';
import type { Icon } from './catalog';

const START = /^\s*@start/;
const END = /^\s*@end/;
const INCLUDE = /^\s*!include/;

/** `Simple Storage Service` -> `simpleStorageService`, or with a number. */
function freeAlias(title: string, taken: ReadonlySet<string>): string {
  const words = title.replace(/[^\p{L}\p{N} ]/gu, '').split(' ');
  const name = words
    .map((word, index) => {
      const rest = /^[^a-z]+$/.test(word)
        ? word.slice(1).toLowerCase()
        : word.slice(1);
      const first = word.slice(0, 1);
      return (index ? first.toUpperCase() : first.toLowerCase()) + rest;
    })
    .join('');
  const base = /^\p{L}/u.test(name) ? name : `icon${name}`;
  let alias = base;
  for (let n = 2; taken.has(alias); n++) {
    alias = `${base}${n}`;
  }
  return alias;
}

/**
 * Adds an icon to the diagram at the cursor, with the includes it needs, as
 * one change: one undo removes all of it.
 */
export function insertIcon(
  state: EditorState,
  icon: Icon,
  sources: MacroSources,
): TransactionSpec {
  const { doc } = state;
  const line = (number: number) => doc.line(number);
  const cursor = doc.lineAt(state.selection.main.head).number;

  // The diagram the cursor is in (a file can hold several).
  let start = cursor;
  while (start > 1 && !START.test(line(start).text)) {
    start--;
  }
  const hasStart = START.test(line(start).text);
  let end = hasStart ? start + 1 : 1;
  let lastInclude = 0;
  const lines: string[] = [];
  for (; end <= doc.lines && !END.test(line(end).text); end++) {
    lines.push(line(end).text);
    if (INCLUDE.test(line(end).text)) {
      lastInclude = end;
    }
  }

  // `awslib/compute/all` brings the macro too, from another file.
  const libraries = includedLibraries(lines, sources);
  const defined = [...libraries].some(
    (path) =>
      path === icon.path.toLowerCase() ||
      (path.startsWith(`${icon.provider.id}/`) &&
        findMacros([`!include <${path}>`], sources).has(icon.macro.name)),
  );
  const needed = [
    ...(libraries.has(icon.provider.common.toLowerCase())
      ? []
      : [icon.provider.common]),
    ...(defined ? [] : [icon.path]),
  ].map((path) => `!include <${path}>`);

  // Above the diagram's content, or never placed: at the end instead.
  const top = Math.max(hasStart ? start : 0, lastInclude);
  const atCursor = cursor > top && cursor < end;
  const after = line(atCursor ? cursor : Math.max(1, end - 1));
  const blank = after.text.trim() === '' && after.number > top;
  const indent = blank
    ? after.text
    : `${/^\s*/.exec(atCursor ? after.text : '')?.[0] ?? ''}${
        atCursor && /\{\s*$/.test(after.text) ? '  ' : ''
      }`;

  const includeAt = top > 0 ? line(top).to : 0;
  const includeText = needed.length
    ? top > 0
      ? `\n${needed.join('\n')}`
      : `${needed.join('\n')}\n`
    : '';
  const prepared = state.update({
    changes: [
      { from: includeAt, insert: includeText },
      { from: after.to, insert: blank ? '' : `\n${indent}` },
    ],
  });

  const taken = new Set(findNames(lines).map(({ name }) => name));
  const template = callSnippet(icon.macro, {
    alias: freeAlias(icon.title, taken),
    label: icon.title,
  });
  let inserted: Transaction | undefined;
  const at = prepared.changes.mapPos(after.to, 1);
  snippet(template)(
    {
      state: prepared.state,
      dispatch: (transaction) => {
        inserted = transaction;
      },
    },
    null,
    at,
    at,
  );
  if (!inserted) {
    return {};
  }
  return {
    changes: prepared.changes.compose(inserted.changes),
    selection: inserted.newSelection,
    effects: inserted.effects,
    scrollIntoView: true,
    userEvent: 'input.icon',
  };
}
