import { STORAGE_PREFIX } from '../lib/persisted';
import {
  ConflictError,
  type DocumentMeta,
  type DocumentSource,
  type LoadedDocument,
  NotFoundError,
  type StoreChange,
} from './types';

/**
 * Drafts in localStorage: an index (`drafts`) of `{ id, name, updatedAt }`
 * plus one key per draft body (`draft:<id>`). `updatedAt` doubles as the
 * version, so saving from two tabs is detected as a conflict.
 */

const INDEX_KEY = `${STORAGE_PREFIX}drafts`;
const bodyKey = (id: string) => `${STORAGE_PREFIX}draft:${id}`;

function isMeta(value: unknown): value is DocumentMeta {
  const v = value as DocumentMeta;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.updatedAt === 'number'
  );
}

function newId(): string {
  // randomUUID needs a secure context (https / localhost); static hosts on
  // plain http still get a reasonably unique id.
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  );
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    throw new Error(
      `Could not save to browser storage (${(error as Error).name}). It may be full or disabled.`,
    );
  }
}

export class LocalDraftSource implements DocumentSource {
  readonly kind = 'drafts';
  readonly title = 'Drafts';
  readonly description = 'Saved in this browser';

  #readIndex(): DocumentMeta[] {
    try {
      const parsed: unknown = JSON.parse(
        localStorage.getItem(INDEX_KEY) ?? '[]',
      );
      return Array.isArray(parsed) ? parsed.filter(isMeta) : [];
    } catch {
      return [];
    }
  }

  #writeIndex(index: DocumentMeta[]): void {
    write(INDEX_KEY, JSON.stringify(index));
  }

  #entry(index: DocumentMeta[], id: string): DocumentMeta {
    const entry = index.find((d) => d.id === id);
    if (!entry) {
      throw new NotFoundError(id);
    }
    return entry;
  }

  /** Strictly increasing, so two quick saves never share a version. */
  #stamp(previous: number): number {
    return Math.max(Date.now(), previous + 1);
  }

  async list(): Promise<DocumentMeta[]> {
    return this.#readIndex().sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async read(id: string): Promise<LoadedDocument> {
    const meta = this.#entry(this.#readIndex(), id);
    return {
      meta,
      content: localStorage.getItem(bodyKey(id)) ?? '',
      version: String(meta.updatedAt),
    };
  }

  async save(id: string, content: string, baseVersion?: string) {
    const index = this.#readIndex();
    const entry = this.#entry(index, id);
    if (baseVersion !== undefined && String(entry.updatedAt) !== baseVersion) {
      throw new ConflictError(
        `"${entry.name}" was changed in another tab since you opened it.`,
      );
    }
    write(bodyKey(id), content);
    entry.updatedAt = this.#stamp(entry.updatedAt);
    this.#writeIndex(index);
    return { meta: { ...entry }, version: String(entry.updatedAt) };
  }

  async create(input: { name: string; content: string }) {
    const index = this.#readIndex();
    const meta: DocumentMeta = {
      id: newId(),
      name: input.name.trim() || 'Untitled',
      updatedAt: Date.now(),
    };
    write(bodyKey(meta.id), input.content);
    this.#writeIndex([...index, meta]);
    return { ...meta };
  }

  async rename(id: string, name: string) {
    const index = this.#readIndex();
    const entry = this.#entry(index, id);
    entry.name = name.trim() || entry.name;
    this.#writeIndex(index);
    return { ...entry };
  }

  async delete(id: string): Promise<void> {
    this.#writeIndex(this.#readIndex().filter((d) => d.id !== id));
    localStorage.removeItem(bodyKey(id));
  }

  subscribe(listener: (change: StoreChange) => void): () => void {
    // `storage` fires in *other* tabs of the same origin.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(INDEX_KEY)) {
        listener({ kind: 'list' });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }
}
