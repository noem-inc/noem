# @noem/plantuml-server

Local PlantUML workbench. Start it from the command line, point it at a
directory, and it serves a localhost UI that lists every PlantUML diagram
found under that directory (recursively). Pick a diagram to open a split pane:
PlantUML source on the left, rendered diagram on the right.

> Status: scaffold only — not functional yet.

## Planned usage

```sh
noem-plantuml --root-dir="$HOME/diagrams"
```

## Static deploy (no server)

The UI also works as plain static files: no diagram list, but the editor and
preview work and drafts are saved in the browser (localStorage).

```sh
pnpm --filter @noem/plantuml-server build:ui
cd packages/plantuml-server/dist/ui && zip -r ../plantuml-ui.zip .
```

Upload the contents of `dist/ui` (about 18 MB: engine, Graphviz and the
bundled stdlib packs, loaded only when a diagram needs them) to any static
host, at the root or under a sub-path; all URLs are relative.

- Recommended cache headers: `assets/*` are content-hashed, so
  `Cache-Control: public, max-age=31536000, immutable`; `index.html` should be
  `no-cache`.
- The host must serve `.wasm` as `application/wasm` (most do).
- On startup the UI requests `./api/health`; on a static host that is a 404
  (or an SPA fallback page) and the UI stays in drafts mode.

## License

Licensed under either of [Apache License, Version 2.0](./LICENSE-APACHE) or
[MIT license](./LICENSE-MIT) at your option.
