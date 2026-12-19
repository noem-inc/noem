import {
  LanguageSupport,
  StreamLanguage,
  type StringStream,
} from '@codemirror/language';
import { tags } from '@lezer/highlight';

import { plantumlCompletion } from './completion';
import { KEYWORDS } from './vocabulary';

/**
 * Lightweight PlantUML highlighter. PlantUML is a dozen sub-languages, so this
 * is deliberately approximate: it colors the shared surface (directives,
 * comments, keywords, arrows, strings, colors, stereotypes) rather than
 * parsing each diagram type.
 */

const keywordSet = new Set<string>(KEYWORDS);

interface State {
  blockComment: boolean;
  /** Next word is a skinparam name (`skinparam <Name> value`). */
  afterSkinparam: boolean;
  /** Inside `skinparam x { ... }`: first word of each line is a name. */
  skinparamBlock: boolean;
}

// Arrows: optional head, line of - . = ~, optional [style] or direction,
// optional head. E.g. -> --> ..> <|-- *-- -[#red]-> -up-> <-->
const ARROW =
  /^(?:<<|<\|?|\*|\}|\+|\^|#|\\\\|\/\/)?[-.=~]+(?:\[[^\]\n]*\]|(?:up|down|left|right|u|d|l|r)(?=[-.=~]))?[-.=~]*(?:\|?>>?|\*|\{|\+|\^|#|\\\\|\/\/)?/;

function skipBlockComment(stream: StringStream, state: State): string {
  if (stream.skipTo("'/")) {
    stream.match("'/");
    state.blockComment = false;
  } else {
    stream.skipToEnd();
  }
  return 'comment';
}

/** Stream parser (exported for tests; the editor uses `plantuml()`). */
export const parser = {
  name: 'plantuml',

  startState: (): State => ({
    blockComment: false,
    afterSkinparam: false,
    skinparamBlock: false,
  }),

  copyState: (s: State): State => ({ ...s }),

  token(stream: StringStream, state: State): string | null {
    if (state.blockComment) {
      return skipBlockComment(stream, state);
    }
    if (stream.sol()) {
      state.afterSkinparam = false;
    }
    if (stream.eatSpace()) {
      return null;
    }

    const atLineStart = stream.string.slice(0, stream.start).trim() === '';

    if (stream.match("/'")) {
      state.blockComment = true;
      return skipBlockComment(stream, state);
    }
    // `'` only starts a comment at the beginning of a line ("Bob's" is text).
    if (atLineStart && stream.peek() === "'") {
      stream.skipToEnd();
      return 'comment';
    }
    if (atLineStart && stream.match(/^@(?:start|end)\w*/i)) {
      return 'meta';
    }
    if (stream.match(/^!\w+/)) {
      return 'meta';
    }
    if (stream.match(/^<[\w-]+\/[^>\s]*>/)) {
      return 'string'; // stdlib include: <C4/C4_Context>
    }
    if (stream.match(/^<<[^>\n]*>>/)) {
      return 'stereotype';
    }
    if (stream.match(/^\[\[[^\]\n]*\]\]/)) {
      return 'link';
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/)) {
      return 'string';
    }
    if (
      stream.match(/^#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/) ||
      stream.match(/^#[A-Za-z]+\b/)
    ) {
      return 'color';
    }
    if (state.skinparamBlock && stream.peek() === '}') {
      stream.next();
      state.skinparamBlock = false;
      return 'bracket';
    }
    if (stream.peek() === '{' && state.afterSkinparam === false) {
      // `skinparam class {` -> block; the param word was already consumed.
      const before = stream.string.slice(0, stream.start).trim();
      if (/^skinparam\s+\w+$/i.test(before)) {
        stream.next();
        state.skinparamBlock = true;
        return 'bracket';
      }
    }
    const arrow = stream.match(ARROW, false) as RegExpMatchArray | null;
    if (arrow && arrow[0].length >= 2) {
      stream.pos += arrow[0].length;
      return 'operator';
    }
    if (stream.match(/^\$\w+/)) {
      return 'variable';
    }
    if (stream.match(/^\d+(?:\.\d+)?/)) {
      return 'number';
    }
    const word = stream.match(/^[A-Za-z_]\w*/) as RegExpMatchArray | null;
    if (word) {
      const lower = word[0].toLowerCase();
      if (state.afterSkinparam || (state.skinparamBlock && atLineStart)) {
        state.afterSkinparam = false;
        return 'property';
      }
      if (lower === 'skinparam') {
        state.afterSkinparam = true;
        return 'keyword';
      }
      // Macro / procedure call wins over keywords: Person(...), Lambda(...)
      if (stream.peek() === '(') {
        return 'function';
      }
      if (keywordSet.has(lower)) {
        return 'keyword';
      }
      return null;
    }
    stream.next();
    return null;
  },

  blockCommentStart: "/'",
  languageData: {
    commentTokens: { line: "'", block: { open: "/'", close: "'/" } },
  },

  tokenTable: {
    comment: tags.comment,
    meta: tags.processingInstruction,
    string: tags.string,
    stereotype: tags.annotation,
    link: tags.link,
    color: tags.color,
    operator: tags.operator,
    variable: tags.special(tags.variableName),
    number: tags.number,
    keyword: tags.keyword,
    property: tags.propertyName,
    function: tags.function(tags.variableName),
    bracket: tags.brace,
  },
};

export const plantumlLanguage = StreamLanguage.define(parser);

export function plantuml(): LanguageSupport {
  return new LanguageSupport(plantumlLanguage, [
    plantumlLanguage.data.of({ autocomplete: plantumlCompletion }),
  ]);
}
