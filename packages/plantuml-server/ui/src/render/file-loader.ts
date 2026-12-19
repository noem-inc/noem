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
