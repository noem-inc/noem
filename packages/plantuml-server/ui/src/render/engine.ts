import wasmUrl from '@plantuml/core/plantuml.wasm?url';

import { getFileLoader } from './file-loader';

// The engine needs a real DOM (canvas text metrics, SVG getBBox,
// createElementNS), so it runs on the main thread, not in a Web Worker.
// This module is loaded lazily by the Renderer.

export type Engine = typeof import('@plantuml/core/plantuml-wasm.js');

// Why an include failed only reaches the console from inside the engine (the
// error image just says "cannot include ..."). Loader failures are recorded
// here and handed to the UI with the next render result.
const loaderNotes = new Set<string>();

/** Returns and clears the loader failures recorded since the last call. */
export function takeLoaderNotes(): string[] {
  const notes = [...loaderNotes];
  loaderNotes.clear();
  return notes;
}

function fail(err: (message: string) => void, message: string): void {
  loaderNotes.add(message);
  err(message);
}

// The engine and its companion bundles talk through PLANTUML_* globals.
const g = globalThis as unknown as Record<string, unknown>;

// Companion bundles would otherwise be loaded with a <script> tag relative to
// the page, which misses Vite's hashed file names. Serve the ones shipped in
// @plantuml/core as lazy, hashed chunks instead.
const bundles: Record<string, () => Promise<unknown>> = {
  'themes.js': () => import('@plantuml/core/themes.js'),
  'emoji.js': () => import('@plantuml/core/emoji.js'),
  'openiconic.js': () => import('@plantuml/core/openiconic.js'),
};

// Standard-library packs (`!include <C4/...>`), vendored by
// scripts/fetch-stdlib.mts. Only their hashed URLs are bundled here; a pack is
// downloaded the first time a diagram includes it.
const stdlibPacks = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>('../../../vendor/stdlib/*.min.js', {
      query: '?url',
      import: 'default',
      eager: true,
    }),
  ).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
);

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`failed to load ${src}`));
    document.head.append(script);
  });
}

g.PLANTUML_STDLIB_LOADER = (
  url: string,
  ok: () => void,
  err: (message: string) => void,
): void => {
  const name = url.slice(url.lastIndexOf('/') + 1);
  const pack = stdlibPacks[name];
  const load = bundles[name] ?? (pack ? () => loadScript(pack) : undefined);
  if (!load) {
    const lib = name.replace(/\.min\.js$/, '');
    fail(err, `The PlantUML library "${lib}" is not bundled with this app.`);
    return;
  }
  load().then(
    () => ok(),
    (error: unknown) => fail(err, `Could not load ${name}: ${String(error)}`),
  );
};

g.PLANTUML_FILE_LOADER = (
  path: string,
  from: string | null,
  ok: (id: string, text: string) => void,
  err: (message: string) => void,
): void => {
  const fileLoader = getFileLoader();
  if (!fileLoader) {
    fail(
      err,
      `Cannot include "${path}": local files are only available when running the server.`,
    );
    return;
  }
  fileLoader(path, from).then(
    ({ id, text }) => ok(id, text),
    (error: unknown) =>
      fail(
        err,
        `Cannot include "${path}": ${error instanceof Error ? error.message : String(error)}.`,
      ),
  );
};

export async function loadEngine(): Promise<Engine> {
  const [viz, engine] = await Promise.all([
    import('@viz-js/viz'),
    import('@plantuml/core/plantuml-wasm.js'),
  ]);
  g.PLANTUML_VIZ = viz;
  await engine.ready({ wasm: new URL(wasmUrl, import.meta.url) });
  return engine;
}
