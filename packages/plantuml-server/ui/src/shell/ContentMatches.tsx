import { matchedText, type SearchMatch } from '../documents/types';
import { hrefFor, openAtLine } from '../workspace';
import type { ContentSearch } from './content-search';
import styles from './Sidebar.module.css';

function Snippet({ match }: { match: SearchMatch }) {
  const { text, start, length } = match;
  return (
    <span class={styles.snippet}>
      {text.slice(0, start)}
      <mark class={styles.mark}>{matchedText(match)}</mark>
      {text.slice(start + length)}
    </span>
  );
}

interface ContentMatchesProps {
  search: ContentSearch;
  /** Position of the first match among all filter results. */
  firstIndex: number;
  /** Filter result Enter would open. */
  highlighted: number;
  rowId: (index: number) => string;
}

/** "In files": lines containing the filter text, grouped by file. */
export function ContentMatches({
  search: { files, truncated, failed, pending },
  firstIndex,
  highlighted,
  rowId,
}: ContentMatchesProps) {
  if (files.length === 0 && !failed) {
    return null;
  }
  let index = firstIndex;
  return (
    <section aria-label="In files" aria-busy={pending}>
      <h3 class={styles.sectionHeading}>In files</h3>
      {failed && <p class={styles.hint}>Searching in the files failed.</p>}
      {files.map(({ path, matches, total }) => (
        <div key={path} class={styles.matchGroup}>
          <p class={styles.matchFile} title={path}>
            {path}
          </p>
          <ul class={styles.list}>
            {matches.map((match) => {
              const row = index++;
              return (
                <li
                  key={match.line}
                  class={styles.item}
                  data-highlighted={!pending && row === highlighted}
                >
                  <a
                    id={rowId(row)}
                    class={styles.match}
                    href={hrefFor(path)}
                    data-row="match"
                    title={`${path}, line ${match.line}`}
                    onClick={(event) => {
                      // Cmd/Ctrl/Shift+click: a new tab, as for any link.
                      if (event.metaKey || event.ctrlKey || event.shiftKey) {
                        return;
                      }
                      event.preventDefault();
                      void openAtLine(path, match.line, matchedText(match));
                    }}
                  >
                    <span class={styles.lineNumber}>{match.line}</span>
                    <Snippet match={match} />
                  </a>
                </li>
              );
            })}
          </ul>
          {total > matches.length && (
            <p class={styles.more}>+{total - matches.length} more lines</p>
          )}
        </div>
      ))}
      {truncated && (
        <p class={styles.hint}>
          More files may match. Type more to narrow down.
        </p>
      )}
    </section>
  );
}
