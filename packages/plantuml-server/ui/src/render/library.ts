/** Standard-library text that the engine has loaded for a render. */

interface LibraryGlobals {
  /** Library -> file (lower case, no extension) -> lines. */
  PLANTUML_STDLIB?: Record<string, Record<string, readonly string[]>>;
  /** `link`: the library an alias like `awslib` stands for. */
  PLANTUML_STDLIB_INFO?: Record<string, { link?: string }>;
}

/** Files of a library; undefined = unknown, or no diagram used it yet. */
export function libraryFiles(
  name: string,
): Record<string, readonly string[]> | undefined {
  const {
    PLANTUML_STDLIB: libraries,
    PLANTUML_STDLIB_INFO: info,
  }: LibraryGlobals = globalThis as LibraryGlobals;
  return libraries?.[info?.[name]?.link || name];
}

/** Lines of `lib/path`; undefined as for `libraryFiles`. */
export function libraryLines(path: string): readonly string[] | undefined {
  const slash = path.indexOf('/');
  return libraryFiles(path.slice(0, slash))?.[path.slice(slash + 1)];
}
