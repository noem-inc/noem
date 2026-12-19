/**
 * Where diagrams live. Standalone mode stores drafts in the browser
 * (LocalDraftSource); server mode (Phase 5) lists and saves files under the
 * server's root directory through the same interface.
 */

export interface DocumentMeta {
  /** Stable id; also used in the URL hash (`#/<id>`). */
  id: string;
  name: string;
  /** Folder relative to the root (server mode only). */
  folder?: string;
  /** Last modification, ms since epoch. */
  updatedAt: number;
}

export interface LoadedDocument {
  meta: DocumentMeta;
  content: string;
  /** Opaque token for optimistic concurrency (pass back to `save`). */
  version: string;
}

export interface DocumentSource {
  readonly kind: 'drafts' | 'server';
  /** Short description for the UI, e.g. "Saved in this browser". */
  readonly description: string;

  list(): Promise<DocumentMeta[]>;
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
  rename(id: string, name: string): Promise<DocumentMeta>;
  delete(id: string): Promise<void>;
  /** Notifies when documents change elsewhere (other tab, file watcher). */
  subscribe(listener: () => void): () => void;
}

/** The document changed since it was opened. */
export class ConflictError extends Error {
  constructor(message = 'The document was changed elsewhere.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  constructor(id: string) {
    super(`Document "${id}" does not exist.`);
    this.name = 'NotFoundError';
  }
}
