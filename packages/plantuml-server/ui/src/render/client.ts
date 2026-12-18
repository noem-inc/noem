import type { Engine } from './engine';

export type RenderResult =
  | { ok: true; svg: string; ms: number }
  | { ok: false; error: string; ms: number };

/**
 * Renders PlantUML source to SVG. Latest-wins: one render runs at a time;
 * while it runs, a newer request replaces the waiting one, and every
 * superseded request resolves with `null`.
 *
 * The engine is loaded lazily on first use. It needs the DOM, so it runs on
 * the main thread; this class is the seam if it ever moves into an iframe.
 */
export class Renderer {
  #engine: Promise<Engine> | undefined;
  #running = false;
  #waiting:
    | {
        source: string;
        dark: boolean;
        resolve: (r: RenderResult | null) => void;
      }
    | undefined;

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

  #loadEngine(): Promise<Engine> {
    if (!this.#engine) {
      this.#engine = import('./engine').then((m) => m.loadEngine());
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
      while (this.#waiting) {
        const { source, dark, resolve } = this.#waiting;
        this.#waiting = undefined;
        const start = performance.now();
        try {
          const engine = await this.#loadEngine();
          resolve(await renderOnce(engine, source, dark, start));
        } catch (error) {
          resolve({
            ok: false,
            error: String(error),
            ms: performance.now() - start,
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
  start: number,
): Promise<RenderResult> {
  return new Promise((resolve) => {
    engine.renderToString(
      source.split(/\r?\n/),
      (svg) => resolve({ ok: true, svg, ms: performance.now() - start }),
      (error) => resolve({ ok: false, error, ms: performance.now() - start }),
      { dark },
    );
  });
}
