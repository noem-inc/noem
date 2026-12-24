import { stat } from 'node:fs/promises';
import { posix } from 'node:path';

import { readTextFile } from './files.js';
import { resolveInRoot, toRootRelative } from './paths.js';
import { scanRoot } from './scan.js';

/** Who includes whom among the listed files, from their text on disk. */
export interface IncludeGraph {
  /** File -> the files that include it directly, in list order. */
  usedBy: Record<string, string[]>;
  /** File -> its include paths, as written, that lead to no file. */
  broken: Record<string, string[]>;
}

interface IncludeRef {
  /** Path as written, without its `!selector`. */
  path: string;
  /** Inside an !if, a loop or a procedure: it may never run. */
  conditional: boolean;
}

export interface ParsedFile {
  includes: IncludeRef[];
  /** Names given a value, which may stand for (part of) a path. */
  names: string[];
}

const INCLUDE = /^\s*!include(?:_once|_many|sub)?\s+(.+)$/;
const LOCAL_THEME = /^\s*!theme\s+(\S+)\s+from\s+(.+)$/;
const DEFINITION =
  /^\s*!(?:define(?:long)?\s+|(?:(?:global|local)\s+)?(?=\$?[\p{L}_][\p{L}\p{N}_]*\s*\??=))(\$?[\p{L}_][\p{L}\p{N}_]*)/u;
const BLOCK_START =
  /^\s*!(?:unquoted\s+|final\s+)*(?:if|ifdef|ifndef|procedure|function|definelong|while|foreach)\b/;
const BLOCK_END =
  /^\s*!(?:endif|endprocedure|endfunction|enddefinelong|endwhile|endfor)\b/;
/** `!function $f() !return 1` has no body. */
const ONE_LINE_FUNCTION = /^\s*!(?:\w+\s+)*function\b.*\)\s*!?return\b/;

/** Finds the local includes of a file without running the preprocessor. */
export function parseIncludes(text: string): ParsedFile {
  const includes: IncludeRef[] = [];
  const names: string[] = [];
  let depth = 0;
  let inComment = false;
  for (const line of text.split(/\r\n?|\n/)) {
    if (inComment || /^\s*\/'/.test(line)) {
      inComment = !line.includes("'/");
      continue;
    }
    if (!/^\s*!/.test(line)) {
      continue;
    }
    const code = line.replace(/\/'.*?'\//g, '');
    const name = DEFINITION.exec(code)?.[1];
    if (name) {
      names.push(name);
    }
    if (BLOCK_END.test(code)) {
      depth = Math.max(0, depth - 1);
    } else if (BLOCK_START.test(code) && !ONE_LINE_FUNCTION.test(code)) {
      depth++;
    }
    const theme = LOCAL_THEME.exec(code);
    const written = (theme?.[2] ?? INCLUDE.exec(code)?.[1])?.trim();
    // Libraries and URLs are not files here; $variables and %functions() are
    // only known when the diagram is rendered.
    if (!written || /^<|^https?:|[$%]/i.test(written)) {
      continue;
    }
    const bang = written.lastIndexOf('!');
    const path = theme
      ? `${written.replace(/\/+$/, '')}/puml-theme-${theme[1]}.puml`
      : written.slice(0, bang < 0 ? undefined : bang).trim();
    if (path && !path.includes('$')) {
      includes.push({ path, conditional: depth > 0 });
    }
  }
  return { includes, names };
}

/** Path under the root, or null if it cannot be one. */
function resolveFrom(file: string, written: string): string | null {
  const path = written.replaceAll('\\', '/');
  if (path.startsWith('/') || /^[a-z]:/i.test(path)) {
    return null;
  }
  const resolved = posix.join(posix.dirname(file), path);
  return resolved === '..' || resolved.startsWith('../') ? null : resolved;
}

/** The file at `path` (real spelling, links followed), or null. */
async function existingFile(
  rootDir: string,
  path: string,
): Promise<string | null> {
  try {
    const real = await resolveInRoot(rootDir, path);
    return (await stat(real)).isFile() ? toRootRelative(rootDir, real) : null;
  } catch {
    return null;
  }
}

/** Files read at the same time. */
const BATCH = 32;

/**
 * Returns a function that builds the graph of `rootDir`. It remembers what it
 * parsed, so later calls only read files whose size or time changed.
 */
export function includeGraphReader(
  rootDir: string,
): () => Promise<IncludeGraph> {
  let cache = new Map<string, { version: string; parsed: ParsedFile }>();

  return async () => {
    const { diagrams } = await scanRoot(rootDir);
    const known = cache;
    const next: typeof cache = new Map();
    for (let i = 0; i < diagrams.length; i += BATCH) {
      await Promise.all(
        diagrams.slice(i, i + BATCH).map(async ({ path, size, mtime }) => {
          const version = `${size}:${mtime}`;
          const cached = known.get(path);
          if (cached?.version === version) {
            next.set(path, cached);
            return;
          }
          const file = await readTextFile(rootDir, path).catch(() => null);
          if (file) {
            next.set(path, { version, parsed: parseIncludes(file.content) });
          }
        }),
      );
    }
    cache = next;

    const names = new Set<string>();
    for (const { parsed } of next.values()) {
      for (const name of parsed.names) {
        names.add(name);
      }
    }
    // Names may come from any included file, so a path using one is unknown.
    const usesName = (path: string) =>
      path.match(/[\p{L}_][\p{L}\p{N}_]*/gu)?.some((word) => names.has(word));

    const listed = new Set(diagrams.map(({ path }) => path));
    const lookups = new Map<string, Promise<string | null>>();
    const find = (path: string) => {
      if (listed.has(path)) {
        return path;
      }
      const lookup = lookups.get(path) ?? existingFile(rootDir, path);
      lookups.set(path, lookup);
      return lookup;
    };

    const usedBy = new Map<string, Set<string>>();
    const broken = new Map<string, Set<string>>();
    const add = (map: typeof usedBy, key: string, value: string) =>
      map.set(key, (map.get(key) ?? new Set()).add(value));
    for (const { path: file } of diagrams) {
      // Includes in a theme are relative to the diagram using the theme.
      const isTheme = /(?:^|\/)puml-theme-[^/]*$/.test(file);
      for (const ref of next.get(file)?.parsed.includes ?? []) {
        const resolved = resolveFrom(file, ref.path);
        const target = resolved && (await find(resolved));
        if (target) {
          if (target !== file) {
            add(usedBy, target, file);
          }
        } else if (!ref.conditional && !isTheme && !usesName(ref.path)) {
          add(broken, file, ref.path);
        }
      }
    }
    const toRecord = (map: typeof usedBy) =>
      Object.fromEntries([...map].map(([key, set]) => [key, [...set]]));
    return { usedBy: toRecord(usedBy), broken: toRecord(broken) };
  };
}
