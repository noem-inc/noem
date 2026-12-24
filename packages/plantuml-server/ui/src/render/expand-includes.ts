import type { FileLoader } from './file-loader';

/**
 * Makes a diagram self-contained for pasting into another PlantUML editor:
 * local `!include`, `!include_once`, `!include_many`, `!includesub` and
 * `!theme ... from <folder>` are replaced by the text they pull in, following
 * the engine's rules (see @plantuml/core GITHUB_INTEGRATION.md, "Local
 * Files"). Standard-library (`<C4/...>`) and URL includes stay: they work in
 * any editor.
 *
 * This works on the text without running the preprocessor, so an include it
 * cannot settle (a computed path, a missing file, one inside a procedure or a
 * loop) is left as written and listed in `unresolved`.
 */
export interface ExpandedSource {
  text: string;
  /** Directives left in place that another editor cannot resolve. */
  unresolved: string[];
}

/** Same include depth limit as the engine. */
const MAX_DEPTH = 20;

const INCLUDE = /^\s*!(include|include_once|include_many|includesub)\s+(.+)$/;
const LOCAL_THEME = /^\s*!theme\s+(\S+)\s+from\s+(.+)$/;
const ASSIGNMENT =
  /^\s*!(?:(?:global|local)\s+)?(\$?[\p{L}_][\p{L}\p{N}_]*)\s*(\?)?=\s*(.+)$/u;
const DEFINE = /^\s*!define\s+([\p{L}_][\p{L}\p{N}_]*)(?:\s+(.*))?$/u;
const NAME = /\$?[\p{L}_][\p{L}\p{N}_]*/gu;
const START = /^\s*@start\w+/;
const END = /^\s*@end\w+/;

const splitLines = (text: string) => text.replace(/^\uFEFF/, '').split(/\r?\n/);

/** Text lines of a file; a final newline does not add an empty line. */
function fileLines(text: string): string[] {
  const lines = splitLines(text);
  if (lines.at(-1) === '') {
    lines.pop();
  }
  return lines;
}

/**
 * What `!include file` / `file!selector` contributes: the inside of the first
 * diagram / the one with that index (from 0) or `(id=...)`, or everything if
 * the file has no diagram. null = no match.
 */
function selectDiagram(lines: string[], selector: string): string[] | null {
  const diagrams: { id: string | undefined; body: string[] }[] = [];
  let open: string[] | null = null;
  for (const line of lines) {
    if (START.test(line)) {
      open = [];
      diagrams.push({
        id: /\(\s*id\s*=\s*([^)\s]+)\s*\)/.exec(line)?.[1],
        body: open,
      });
    } else if (END.test(line)) {
      open = null;
    } else {
      open?.push(line);
    }
  }
  if (!selector) {
    return diagrams[0]?.body ?? lines;
  }
  const match = /^\d+$/.test(selector)
    ? diagrams[Number(selector)]
    : diagrams.find(({ id }) => id === selector);
  return match?.body ?? null;
}

/** The `!startsub name` sections of a file, joined. null = none. */
function selectSub(lines: string[], name: string): string[] | null {
  let found = false;
  let inside = false;
  const body: string[] = [];
  for (const line of lines) {
    const start = /^\s*!startsub\s+(\S+)/.exec(line);
    if (start) {
      inside = start[1] === name;
      found ||= inside;
    } else if (/^\s*!endsub\b/.test(line)) {
      inside = false;
    } else if (inside) {
      body.push(line);
    }
  }
  return found ? body : null;
}

/** Theme files may start with a `---` delimited metadata block. */
function withoutFrontMatter(lines: string[]): string[] {
  const end = lines[0]?.trim() === '---' ? lines.indexOf('---', 1) : -1;
  return end > 0 ? lines.slice(end + 1) : lines;
}

export async function expandIncludes(
  source: string,
  load: FileLoader,
): Promise<ExpandedSource> {
  const unresolved = new Set<string>();
  // Preprocessor state, which carries on through included files.
  /** Included `id!selector`s: a repeated `!include` is skipped. */
  let included = new Set<string>();
  /** Values usable in paths; null = assigned, but not known statically. */
  let variables = new Map<string, string | null>();
  let conditions = 0;
  /** Inside procedures, functions and loops, whose lines run 0-n times. */
  let repeated = 0;

  /** Replaces variables in a path. null = depends on an unknown value. */
  function substitute(text: string): string | null {
    let known = true;
    const result = text.replace(NAME, (name) => {
      const value = variables.get(name);
      if (value === null) {
        known = false;
      }
      return value ?? name;
    });
    return known ? result : null;
  }

  /** Value of `"literal" + $variable + ...`, else null. */
  function evaluate(expression: string): string | null {
    let result = '';
    for (const part of expression.split('+')) {
      const term = part.trim();
      const value =
        /^"([^"]*)"$/.exec(term)?.[1] ??
        /^'([^']*)'$/.exec(term)?.[1] ??
        variables.get(term);
      if (value == null) {
        return null;
      }
      result += value;
    }
    return result;
  }

  function assign(name: string, value: string | null): void {
    variables.set(name, conditions || repeated ? null : value);
  }

  function trackState(line: string): void {
    const keyword = /^\s*!(?:unquoted\s+|final\s+)*(\w+)/.exec(line)?.[1];
    switch (keyword) {
      case 'if':
      case 'ifdef':
      case 'ifndef':
        conditions++;
        return;
      case 'endif':
        conditions = Math.max(0, conditions - 1);
        return;
      case 'function':
        // `!function $f() !return 1` has no body.
        if (!/\)\s*!?return\b/.test(line)) {
          repeated++;
        }
        return;
      case 'procedure':
      case 'definelong':
      case 'while':
      case 'foreach':
        repeated++;
        return;
      case 'endfunction':
      case 'endprocedure':
      case 'enddefinelong':
      case 'endwhile':
      case 'endfor':
        repeated = Math.max(0, repeated - 1);
        return;
    }
    const define = DEFINE.exec(line);
    if (define?.[1]) {
      assign(define[1], substitute(define[2]?.trim() ?? ''));
      return;
    }
    const assignment = ASSIGNMENT.exec(line);
    if (assignment?.[1] && assignment[3]) {
      const [, name, ifUnset, expression] = assignment;
      if (!ifUnset || !variables.has(name)) {
        assign(name, evaluate(expression));
      }
    }
  }

  /**
   * Lines replacing a directive; null = not a local include, or one to leave
   * in place (then listed in `unresolved`).
   */
  async function expandDirective(
    line: string,
    from: string | null,
    stack: readonly string[],
  ): Promise<string[] | null> {
    const code = line.replace(/\/'.*?'\//g, '');
    const include = INCLUDE.exec(code);
    const theme = LOCAL_THEME.exec(code);
    const written = include?.[2] ?? theme?.[2];
    if (!written) {
      return null;
    }
    const giveUp = () => {
      unresolved.add(line.trim());
      return null;
    };
    const target = substitute(written.trim());
    if (target === null) {
      return giveUp();
    }
    if (target.startsWith('<') || /^https?:\/\//i.test(target)) {
      return null;
    }
    if (repeated || stack.length >= MAX_DEPTH) {
      return giveUp();
    }

    if (theme) {
      const name = substitute(theme[1] ?? '');
      if (name === null) {
        return giveUp();
      }
      try {
        const path = `${target.replace(/\/+$/, '')}/puml-theme-${name}.puml`;
        const file = await load(path, from);
        // A theme's own includes resolve like those of the file using it.
        return await expandLines(
          withoutFrontMatter(fileLines(file.text)),
          from,
          [...stack, file.id],
        );
      } catch {
        return giveUp();
      }
    }

    const kind = include?.[1];
    const bang = target.lastIndexOf('!');
    const path = bang < 0 ? target : target.slice(0, bang);
    const selector = bang < 0 ? '' : target.slice(bang + 1).trim();
    let file: { id: string; text: string };
    try {
      file = await load(path, from);
    } catch {
      return giveUp();
    }
    const lines = fileLines(file.text);
    if (kind === 'includesub') {
      const body = selectSub(lines, selector);
      return body ? expandLines(body, file.id, [...stack, file.id]) : giveUp();
    }
    const key = `${file.id}!${selector}`;
    if (kind !== 'include_many' && (included.has(key) || stack.includes(key))) {
      return [];
    }
    const body = selectDiagram(lines, selector);
    if (!body) {
      return giveUp();
    }
    // Inside an !if the include may not happen, so a later one has to stay.
    if (!conditions) {
      included.add(key);
    }
    return expandLines(body, file.id, [...stack, key]);
  }

  async function expandLines(
    lines: string[],
    from: string | null,
    stack: readonly string[],
  ): Promise<string[]> {
    const out: string[] = [];
    let inComment = false;
    for (const line of lines) {
      const comment = inComment || /^\s*\/'/.test(line);
      if (comment) {
        inComment = !line.includes("'/");
        out.push(line);
        continue;
      }
      if (START.test(line)) {
        // Every diagram is preprocessed on its own.
        included = new Set();
        variables = new Map();
        conditions = 0;
        repeated = 0;
      }
      const replacement = await expandDirective(line, from, stack);
      if (replacement) {
        // Not push(...): large files would overflow the argument limit.
        for (const text of replacement) {
          out.push(text);
        }
      } else {
        trackState(line);
        out.push(line);
      }
    }
    return out;
  }

  const text = (await expandLines(splitLines(source), null, [])).join('\n');
  return { text, unresolved: [...unresolved] };
}
