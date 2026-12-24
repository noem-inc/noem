import { readTextFile } from './files.js';
import { scanRoot } from './scan.js';

export interface SearchMatch {
  /** 1-based. */
  line: number;
  /** The line without indentation, cut around the match if long. */
  text: string;
  /** Position of the match in `text`. */
  start: number;
  length: number;
}

export interface SearchFile {
  /** "/"-separated, relative to the root. */
  path: string;
  /** The first matching lines. */
  matches: SearchMatch[];
  /** Number of matching lines, including those not in `matches`. */
  total: number;
}

export interface SearchResult {
  files: SearchFile[];
  /** More files may match than are listed. */
  truncated: boolean;
}

export interface SearchOptions {
  maxFiles?: number;
  maxPerFile?: number;
  /** Stops reading files (the client asked for something else). */
  signal?: AbortSignal;
}

/** Shorter queries match nearly every line. */
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 200;

/** Files read at the same time. */
const BATCH = 32;
const MAX_TEXT = 160;
/** Characters kept before the match when a long line is cut. */
const CONTEXT = 30;

function snippet(line: string, index: number, length: number) {
  const indent = line.length - line.trimStart().length;
  const text = line.trim();
  const start = index - indent;
  if (text.length <= MAX_TEXT) {
    return { text, start, length };
  }
  const from = Math.max(0, start - CONTEXT);
  const prefix = from > 0 ? '…' : '';
  const to = Math.max(from + MAX_TEXT, start + length);
  return {
    text: `${prefix}${text.slice(from, to)}${to < text.length ? '…' : ''}`,
    start: start - from + prefix.length,
    length,
  };
}

function searchText(
  content: string,
  pattern: RegExp,
  maxMatches: number,
): Pick<SearchFile, 'matches' | 'total'> {
  const matches: SearchMatch[] = [];
  let total = 0;
  // Most files do not match: skip splitting those.
  if (pattern.test(content)) {
    // Line breaks as the editor counts them.
    for (const [index, line] of content.split(/\r\n?|\n/).entries()) {
      const match = pattern.exec(line);
      if (match) {
        total++;
        if (matches.length < maxMatches) {
          matches.push({
            line: index + 1,
            ...snippet(line, match.index, match[0].length),
          });
        }
      }
    }
  }
  return { matches, total };
}

/**
 * Finds `query` (literal text, case-insensitive, within one line) in every
 * listed diagram, in list order. Files that cannot be read (deleted meanwhile,
 * too large, not UTF-8) are skipped.
 */
export async function searchFiles(
  rootDir: string,
  query: string,
  { maxFiles = 50, maxPerFile = 5, signal }: SearchOptions = {},
): Promise<SearchResult> {
  const needle = query.trim();
  if (needle.length < MIN_QUERY_LENGTH) {
    return { files: [], truncated: false };
  }
  const pattern = new RegExp(
    needle.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'),
    'iu',
  );
  const { diagrams, truncated } = await scanRoot(rootDir);
  const files: SearchFile[] = [];
  for (let i = 0; i < diagrams.length; i += BATCH) {
    if (signal?.aborted) {
      break;
    }
    const found = await Promise.all(
      diagrams.slice(i, i + BATCH).map(async ({ path }) => {
        const file = await readTextFile(rootDir, path).catch(() => null);
        return file
          ? { path, ...searchText(file.content, pattern, maxPerFile) }
          : null;
      }),
    );
    for (const file of found) {
      if (file?.total) {
        if (files.length === maxFiles) {
          return { files, truncated: true };
        }
        files.push(file);
      }
    }
  }
  return { files, truncated };
}
