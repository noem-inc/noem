/** Standard-library text that the engine has loaded for a render. */

interface LibraryGlobals {
  /** Library -> file (lower case, no extension) -> lines. */
  PLANTUML_STDLIB?: Record<string, Record<string, readonly string[]>>;
  /** `link`: the library an alias like `awslib` stands for. */
  PLANTUML_STDLIB_INFO?: Record<string, { link?: string }>;
}

/** Lines of `lib/path`; undefined = unknown, or no diagram used it yet. */
export function libraryLines(path: string): readonly string[] | undefined {
  const {
    PLANTUML_STDLIB: libraries,
    PLANTUML_STDLIB_INFO: info,
  }: LibraryGlobals = globalThis as LibraryGlobals;
  const slash = path.indexOf('/');
  const name = path.slice(0, slash);
  const library = libraries?.[info?.[name]?.link || name];
  return library?.[path.slice(slash + 1)];
}
