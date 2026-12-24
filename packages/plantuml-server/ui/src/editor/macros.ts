/**
 * The macros a diagram can call: `!procedure`, `!function` and `!define` with
 * arguments, from its own text and everything it includes. Reads definitions
 * as text, without running the preprocessor.
 */

export interface Parameter {
  /** As shown: without the `$` or `e_` that only matter in the definition. */
  name: string;
  optional: boolean;
}

export interface Macro {
  name: string;
  /** null = used without brackets (`!definelong LAYOUT_AS_SKETCH`). */
  parameters: Parameter[] | null;
  /** Returns a value; a function can also stand on a line of its own. */
  isFunction: boolean;
}

/** Text of what can be included; undefined = not loaded (yet). */
export interface MacroSources {
  /** `lib/path`, lower case and without extension, like `c4/c4_context`. */
  library: (path: string) => readonly string[] | undefined;
  /** A local file, by the path written in a file with the given id. */
  local: (
    path: string,
    from: string | null,
  ) => { id: string; lines: readonly string[] } | undefined;
}

interface Definitions {
  macros: Map<string, Macro>;
  includes: string[];
}

const DEFINITION =
  /^\s*!(?:(?:unquoted|final)\s+)*(procedure|function|define|definelong)\s+(\$?[\p{L}_][\p{L}\p{N}_]*)\s*(\()?/u;
const INCLUDE = /^\s*!include(?:_once|_many|sub)?\s+(.+?)\s*$/;

/** Splits `a, "b, c", $d=%f(1, 2)) rest` at its commas, up to the last `)`. */
function splitArguments(text: string): string[] {
  const parts = [''];
  let depth = 0;
  let quote = '';
  for (const char of text) {
    if (quote) {
      quote = char === quote ? '' : quote;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(') {
      depth++;
    } else if (char === ')' && depth-- === 0) {
      break;
    } else if (char === ',' && depth === 0) {
      parts.push('');
      continue;
    }
    parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

function readParameters(text: string): Parameter[] {
  const written = splitArguments(text).map((part) => {
    const equals = part.indexOf('=');
    return {
      raw: (equals < 0 ? part : part.slice(0, equals)).trim(),
      optional: equals >= 0,
    };
  });
  const short = written.map(({ raw }) => raw.replace(/^(?:\$|_|[a-z]_)+/, ''));
  const usable = short.every(Boolean) && new Set(short).size === short.length;
  return written.map(({ raw, optional }, index) => ({
    name: usable ? (short[index] ?? raw) : raw,
    optional,
  }));
}

/**
 * Two definitions of one name with more and fewer arguments: the longer one,
 * with what the shorter one lacks optional.
 */
function mergeOverloads(a: Macro, b: Macro): Macro {
  const [long, short] =
    (a.parameters?.length ?? 0) > (b.parameters?.length ?? 0) ? [a, b] : [b, a];
  const enough = short.parameters?.length ?? 0;
  return {
    ...long,
    parameters:
      long.parameters?.map((parameter, index) => ({
        ...parameter,
        optional: parameter.optional || index >= enough,
      })) ?? null,
  };
}

function readDefinitions(lines: Iterable<string>): Definitions {
  const macros = new Map<string, Macro>();
  const includes: string[] = [];
  for (const line of lines) {
    // Library files are mostly image data: skip quickly.
    if (!/^\s*!/.test(line)) {
      continue;
    }
    const include = INCLUDE.exec(line)?.[1];
    if (include) {
      includes.push(include);
      continue;
    }
    const match = DEFINITION.exec(line);
    const [all, kind, name, bracket] = match ?? [];
    // `!define NAME value` is a constant.
    if (!all || !name || (!bracket && kind !== 'definelong')) {
      continue;
    }
    const macro: Macro = {
      name,
      isFunction: kind === 'function',
      parameters: bracket
        ? readParameters(line.slice(line.indexOf(all) + all.length))
        : null,
    };
    const known = macros.get(name);
    macros.set(name, known ? mergeOverloads(known, macro) : macro);
  }
  return { macros, includes };
}

/**
 * Leaves out a library's helpers: `Thing__part`, and names with `$` where
 * those are the exception. Some libraries have only such names, or mostly
 * such procedures: then that is how they are used.
 */
function readLibrary(lines: Iterable<string>): Definitions {
  const { macros, includes } = readDefinitions(lines);
  const usable = [...macros.values()].filter(({ name }) => !/__/.test(name));
  const plain = usable.filter(({ name }) => !name.startsWith('$'));
  const special = usable.filter(({ name }) => name.startsWith('$'));
  const procedures = special.filter(({ isFunction }) => !isFunction);
  let offered = plain;
  if (plain.length === 0) {
    offered = special;
  } else if (procedures.length > plain.length) {
    offered = [...plain, ...procedures];
  }
  return {
    macros: new Map(offered.map((macro) => [macro.name, macro])),
    includes,
  };
}

// Library text never changes; local text is a new array when it does.
const read = new WeakMap<object, Definitions>();
function remember(
  lines: readonly string[],
  reader: (lines: Iterable<string>) => Definitions,
): Definitions {
  const known = read.get(lines) ?? reader(lines);
  read.set(lines, known);
  return known;
}

const libraryPath = (path: string) =>
  path.toLowerCase().replace(/\.(?:puml|iuml|plantuml)$/, '');

/** `base` is a library folder, `path` may start with `./` or `../`. */
function besideLibrary(base: string, path: string): string {
  const segments = base.split('/').slice(0, -1);
  for (const segment of path.split('/')) {
    if (segment === '..') {
      segments.pop();
    } else if (segment !== '.') {
      segments.push(segment);
    }
  }
  return segments.join('/');
}

/** All macros by name; a later definition replaces an earlier one. */
export const findMacros = (
  lines: Iterable<string>,
  sources: MacroSources,
): Map<string, Macro> => followIncludes(lines, sources).macros;

/** Library files (`c4/c4_context`) that a text includes, also indirectly. */
export const includedLibraries = (
  lines: Iterable<string>,
  sources: MacroSources,
): Set<string> => followIncludes(lines, sources).libraries;

function followIncludes(
  lines: Iterable<string>,
  sources: MacroSources,
): { macros: Map<string, Macro>; libraries: Set<string> } {
  const libraries = new Set<string>();
  const found = new Map<string, Macro>();
  const seen = new Set<string>();

  const addLibrary = (path: string) => {
    const text = libraries.has(path) ? undefined : sources.library(path);
    if (text) {
      libraries.add(path);
      add(remember(text, readLibrary), (include) =>
        addLibrary(besideLibrary(path, libraryPath(include))),
      );
    }
  };
  const addLocal = (from: string | null) => (include: string) => {
    const file = sources.local(include, from);
    if (file && !seen.has(file.id)) {
      seen.add(file.id);
      add(remember(file.lines, readDefinitions), addLocal(file.id));
    }
  };
  function add(
    { macros, includes }: Definitions,
    addRelative: (include: string) => void,
  ) {
    for (const include of includes) {
      const library = /^<([^>]+)>/.exec(include)?.[1];
      if (library) {
        addLibrary(libraryPath(library));
      } else if (!/^https?:|\$/i.test(include)) {
        // Without the `!selector` of one diagram or part.
        addRelative(include.replace(/!.*$/, '').trim());
      }
    }
    for (const [name, macro] of macros) {
      found.set(name, macro);
    }
  }

  add(readDefinitions(lines), addLocal(null));
  return { macros: found, libraries };
}

const isText = (name: string) =>
  /label|title|text|desc|tech/i.test(name) && !/colou?r|size/i.test(name);

/** Arguments by parameter name; others get the parameter's name. */
type Values = Readonly<Record<string, string>>;

function call(
  { name, parameters }: Macro,
  values: Values,
  field: (text: string) => string,
): string {
  if (!parameters) {
    return name;
  }
  const written = parameters
    .filter(({ optional }) => !optional)
    .map((parameter) => {
      const value = field(values[parameter.name] ?? parameter.name);
      return isText(parameter.name) ? `"${value}"` : value;
    });
  return `${name}(${written.join(', ')})`;
}

/** A call with the required arguments. */
export const callText = (macro: Macro, values: Values = {}): string =>
  call(macro, values, (text) => text);

/** CodeMirror snippet for a call with the required arguments as fields. */
export function callSnippet(macro: Macro, values: Values = {}): string {
  const text = call(
    macro,
    values,
    (value) => `\${${value.replace(/[{}]/g, '')}}`,
  );
  // A C4 boundary is a box around other elements.
  if (/Boundary$/.test(macro.name)) {
    return `${text} {\n\t\${}\n}`;
  }
  return /\$\{/.test(text) ? `${text}\${}` : text;
}

export interface OpenCall {
  name: string;
  /** Where the name starts in the line. */
  start: number;
  /** The argument the end of the text is in, from 0, and its text so far. */
  index: number;
  argument: string;
}

/** Calls still open at the end of a text, innermost first. */
export function openCalls(before: string): OpenCall[] {
  const open: { at: number; index: number; from: number }[] = [];
  let quoted = false;
  for (let at = 0; at < before.length; at++) {
    const char = before[at];
    const call = open.at(-1);
    if (char === '"') {
      quoted = !quoted;
    } else if (quoted) {
      // Brackets and commas in a text mean nothing.
    } else if (char === '(') {
      open.push({ at, index: 0, from: at + 1 });
    } else if (char === ')') {
      open.pop();
    } else if (char === ',' && call) {
      call.index++;
      call.from = at + 1;
    }
  }
  return open.reverse().flatMap(({ at, index, from }) => {
    const name = /\$?[\p{L}_][\p{L}\p{N}_]*$/u.exec(before.slice(0, at))?.[0];
    return name
      ? [{ name, start: at - name.length, index, argument: before.slice(from) }]
      : [];
  });
}

/** Which parameter the argument being typed is for; -1 = none. */
export function currentParameter(
  parameters: readonly Parameter[],
  { index, argument }: Pick<OpenCall, 'index' | 'argument'>,
): number {
  // `$tags="x"` names its parameter.
  const named = /^\s*\$([\p{L}\p{N}_]+)\s*=/u.exec(argument)?.[1];
  if (named) {
    return parameters.findIndex(({ name }) => name === named);
  }
  return index < parameters.length ? index : -1;
}
