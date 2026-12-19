// @plantuml/core ships no type declarations. These cover the parts we use;
// see node_modules/@plantuml/core/README.md and GITHUB_INTEGRATION.md.

declare module '@plantuml/core/plantuml-wasm.js' {
  export interface RenderOptions {
    /** Dark-mode SVG. Default `false`. */
    dark?: boolean;
    /** Max width/height in px before failing; `0` disables. Default 8192. */
    maxSvgSize?: number;
  }

  type WasmSource =
    | string
    | URL
    | ArrayBuffer
    | ArrayBufferView
    | Blob
    | Response;

  export interface ReadyOptions {
    wasm?: WasmSource | Promise<WasmSource>;
    integrity?: string;
  }

  export function isWasmGCSupported(): boolean;
  export function ready(options?: ReadyOptions): Promise<void>;
  export function renderToString(
    lines: string[],
    onSuccess: (svg: string) => void,
    onError: (message: string) => void,
    options?: RenderOptions | null,
  ): void;
}

// Side-effect bundles that populate PLANTUML_* globals.
declare module '@plantuml/core/themes.js' {}
declare module '@plantuml/core/emoji.js' {}
declare module '@plantuml/core/openiconic.js' {}
