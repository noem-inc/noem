import wasmUrl from '@plantuml/core/plantuml.wasm?url';

// The engine needs a real DOM (canvas text metrics, SVG getBBox,
// createElementNS), so it runs on the main thread, not in a Web Worker.
// This module is loaded lazily by the Renderer.

export type Engine = typeof import('@plantuml/core/plantuml-wasm.js');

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
    err(`PlantUML library "${name.replace(/\.min\.js$/, '')}" is not bundled`);
    return;
  }
  load().then(
    () => ok(),
    (error: unknown) => err(String(error)),
  );
};

// Local !include needs file access: provided by server mode (Phase 4).
g.PLANTUML_FILE_LOADER = (
  path: string,
  _from: string | null,
  _ok: (id: string, text: string) => void,
  err: (message: string) => void,
): void => {
  err(`cannot include "${path}": local includes need server mode`);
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
