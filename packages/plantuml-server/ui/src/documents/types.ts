/**
 * Where diagrams live. Standalone mode stores drafts in the browser
 * (LocalDraftSource); server mode (Phase 5) lists and saves files under the
 * server's root directory through the same interface.
 */

export interface DocumentMeta {
  /**
   * Stable id; also the URL hash (`#/<id>`). Server mode: the file path
   * relative to the root, so it changes on rename.
   */
  id: string;
  /** Display name (server mode: file name without extension). */
  name: string;
  /** Folder relative to the root, "" = root (server mode only). */
  folder?: string;
  /** Lowercase extension with dot (server mode only). */
  ext?: string;
  /** `.iuml` fragments meant for `!include` (server mode only). */
  kind?: 'diagram' | 'include';
  /** Last modification, ms since epoch. */
  updatedAt: number;
}

export interface LoadedDocument {
  meta: DocumentMeta;
  content: string;
  /** Opaque token for optimistic concurrency (pass back to `save`). */
  version: string;
}

/** A line containing the searched text (see src/search.ts). */
export interface SearchMatch {
  /** 1-based. */
  line: number;
  text: string;
  /** Position of the match in `text`. */
  start: number;
  length: number;
}

/** The matched text as written in the file. */
export const matchedText = ({ text, start, length }: SearchMatch) =>
  text.slice(start, start + length);

export interface SearchResult {
  files: { path: string; matches: SearchMatch[]; total: number }[];
  /** More files may match than are listed. */
  truncated: boolean;
}

/** Who includes whom, from the saved files (see src/includes.ts). */
export interface IncludeGraph {
  /** Id -> ids of the documents that include it directly. */
  usedBy: Record<string, string[]>;
  /** Id -> its include paths, as written, that lead to no file. */
  broken: Record<string, string[]>;
}

export interface DocumentSource {
  readonly kind: 'drafts' | 'server';
  /** Sidebar heading, e.g. "Drafts" or the root folder's name. */
  readonly title: string;
  /** Short description for the UI, e.g. "Saved in this browser". */
  readonly description: string;

  list(): Promise<DocumentMeta[]>;
  /** Folders new documents can go in ("" = root); server mode only. */
  folders?(): Promise<string[]>;
  /** Finds text inside the documents; server mode only. */
  search?(query: string, signal: AbortSignal): Promise<SearchResult>;
  /** Server mode only. */
  includes?(): Promise<IncludeGraph>;
  read(id: string): Promise<LoadedDocument>;
  /**
   * Overwrites the document. Rejects with ConflictError when it changed
   * since `baseVersion` (omit `baseVersion` to overwrite unconditionally).
   */
  save(
    id: string,
    content: string,
    baseVersion?: string,
  ): Promise<{ meta: DocumentMeta; version: string }>;
  create(input: {
    name: string;
    folder?: string;
    content: string;
  }): Promise<DocumentMeta>;
  /** May return a new id (server mode: the renamed path). */
  rename(id: string, name: string): Promise<DocumentMeta>;
  /** `version`: delete only if unchanged since loaded (server mode). */
  delete(id: string, version?: string): Promise<void>;
  /** Notifies when documents change elsewhere (other tab, file watcher). */
  subscribe(listener: (change: StoreChange) => void): () => void;
}

/** What changed elsewhere (documents/server-events.ts, other tabs). */
export type StoreChange =
  /** The list may differ (folder changes, other tab's drafts). */
  | { kind: 'list' }
  /** A document now has this content version (null: unknown, differs). */
  | { kind: 'changed'; id: string; version: string | null }
  | { kind: 'removed'; id: string }
  /** Changes may have been missed: re-check the list and the open one. */
  | { kind: 'resync' };

/** The document changed since it was opened. */
export class ConflictError extends Error {
  constructor(message = 'The document was changed elsewhere.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  constructor(id: string, message = `Document "${id}" does not exist.`) {
    super(message);
    this.name = 'NotFoundError';
  }
}
