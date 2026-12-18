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

g.PLANTUML_STDLIB_LOADER = (
  url: string,
  ok: () => void,
  err: (message: string) => void,
): void => {
  const name = url.split('/').pop() ?? url;
  const load = bundles[name];
  if (!load) {
    // Standard-library packs (c4.min.js, ...) are not in the npm package.
    err(`PlantUML library bundle "${name}" is not available`);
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
