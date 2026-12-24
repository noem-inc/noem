import { useEffect, useState } from 'preact/hooks';

import type { SearchResult } from '../documents/types';
import { documents, searchContents } from '../workspace';

const DELAY_MS = 200;
/** As on the server (src/search.ts): shorter queries match everything. */
const MIN_QUERY_LENGTH = 2;

const NONE: SearchResult = { files: [], truncated: false };

export interface ContentSearch extends SearchResult {
  /** The results are still those of an earlier query. */
  pending: boolean;
  failed: boolean;
}

/** Searches inside the files as the query is typed; the last query wins. */
export function useContentSearch(query: string): ContentSearch {
  const [done, setDone] = useState({ query: '', result: NONE, failed: false });
  const enabled = query.length >= MIN_QUERY_LENGTH;
  // Searched again when the list changes (files added, saved or removed).
  const list = documents.value;

  useEffect(() => {
    if (!enabled) {
      setDone({ query: '', result: NONE, failed: false });
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await searchContents(query, abort.signal);
        if (!abort.signal.aborted) {
          setDone({ query, result, failed: false });
        }
      } catch {
        if (!abort.signal.aborted) {
          setDone({ query, result: NONE, failed: true });
        }
      }
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, enabled, list]);

  return enabled
    ? { ...done.result, failed: done.failed, pending: done.query !== query }
    : { ...NONE, failed: false, pending: false };
}
