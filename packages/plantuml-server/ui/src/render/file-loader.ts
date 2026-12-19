/**
 * Delivers a local `!include` (see @plantuml/core GITHUB_INTEGRATION.md):
 * `from` is null for an include in the diagram itself, else the id returned
 * for the including file. Rejects to fail the include.
 *
 * Kept apart from engine.ts so the app can install a loader without pulling
 * the (lazily loaded) engine module into the main bundle.
 */
export type FileLoader = (
  path: string,
  from: string | null,
) => Promise<{ id: string; text: string }>;

let fileLoader: FileLoader | null = null;

/** Server mode installs a loader; without one, local includes fail. */
export function setFileLoader(loader: FileLoader | null): void {
  fileLoader = loader;
}

export function getFileLoader(): FileLoader | null {
  return fileLoader;
}

// --- Dependencies of the current diagram -------------------------------
// Every file a render asks the loader for (found or not: a missing include
// that appears later matters too), so live updates can re-render when one
// of them changes on disk.

let collecting = new Set<string>();
let lastRendered: ReadonlySet<string> = new Set();

/** Called by loaders with the resolved id of each requested file. */
export function recordInclude(id: string): void {
  collecting.add(id);
}

/**
 * Starts collecting for a render; call the returned function when that
 * render finished (and was not superseded) to publish its set. Overlapping
 * renders may share entries: at worst one extra re-render.
 */
export function beginIncludeTracking(): () => void {
  const mine = new Set<string>();
  collecting = mine;
  return () => {
    lastRendered = mine;
  };
}

/** Files the shown diagram was rendered from (besides its own source). */
export function renderedIncludes(): ReadonlySet<string> {
  return lastRendered;
}
