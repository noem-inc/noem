import type { Engine } from './engine';

export type RenderResult =
  | { ok: true; svg: string; ms: number; notes: string[] }
  | { ok: false; error: string; ms: number; notes: string[] };

interface Job {
  source: string;
  dark: boolean;
  /** null = superseded. */
  resolve: (result: RenderResult | null) => void;
}

interface LoadedEngine {
  engine: Engine;
  takeLoaderNotes: () => string[];
}

/**
 * Renders PlantUML source to SVG. Latest-wins: one render runs at a time;
 * while it runs, a newer request replaces the waiting one, and every
 * superseded request resolves with `null`.
 *
 * `ok: true` means the engine produced an SVG, which may still be PlantUML's
 * error image (see error-image.ts). `ok: false` is an engine failure.
 * `notes` are include/library loader failures seen during the render.
 *
 * The engine is loaded lazily on first use. It needs the DOM, so it runs on
 * the main thread; this class is the seam if it ever moves into an iframe.
 */
export class Renderer {
  #engine: Promise<LoadedEngine> | undefined;
  #running = false;
  #waiting: Job | undefined;
  readonly #background: Job[] = [];

  render(
    source: string,
    options: { dark?: boolean } = {},
  ): Promise<RenderResult | null> {
    this.#waiting?.resolve(null);
    return new Promise((resolve) => {
      this.#waiting = { source, dark: options.dark ?? false, resolve };
      void this.#pump();
    });
  }

  /**
   * Renders something other than the open diagram, whenever no diagram is
   * waiting. Nothing supersedes it.
   */
  renderInBackground(source: string): Promise<RenderResult> {
    return new Promise((resolve) => {
      this.#background.push({
        source,
        dark: false,
        resolve: (result) => result && resolve(result),
      });
      void this.#pump();
    });
  }

  #loadEngine(): Promise<LoadedEngine> {
    if (!this.#engine) {
      this.#engine = import('./engine').then(async (m) => ({
        engine: await m.loadEngine(),
        takeLoaderNotes: m.takeLoaderNotes,
      }));
      this.#engine.catch(() => {
        this.#engine = undefined; // allow a retry
      });
    }
    return this.#engine;
  }

  async #pump(): Promise<void> {
    if (this.#running) {
      return;
    }
    this.#running = true;
    try {
      for (;;) {
        const job = this.#waiting ?? this.#background.shift();
        if (!job) {
          break;
        }
        if (job === this.#waiting) {
          this.#waiting = undefined;
        }
        const { source, dark, resolve } = job;
        const start = performance.now();
        try {
          const { engine, takeLoaderNotes } = await this.#loadEngine();
          takeLoaderNotes(); // drop notes from earlier renders
          const result = await renderOnce(engine, source, dark);
          resolve({
            ...result,
            ms: performance.now() - start,
            notes: takeLoaderNotes(),
          });
        } catch (error) {
          resolve({
            ok: false,
            error: String(error),
            ms: performance.now() - start,
            notes: [],
          });
        }
      }
    } finally {
      this.#running = false;
    }
  }
}

function renderOnce(
  engine: Engine,
  source: string,
  dark: boolean,
): Promise<{ ok: true; svg: string } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    engine.renderToString(
      source.split(/\r?\n/),
      (svg) => resolve({ ok: true, svg }),
      (error) => resolve({ ok: false, error }),
      { dark },
    );
  });
}
