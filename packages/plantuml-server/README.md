# @noem/plantuml-server

Local PlantUML workbench. Start it from the command line, point it at a
directory, and it serves a localhost UI that lists every PlantUML diagram
found under that directory (recursively). Pick a diagram to open a split pane:
PlantUML source on the left, rendered diagram on the right.

> Status: work in progress. The server starts and serves the UI; the diagram
> list and file editing land in the next phases.

## Usage

```sh
noem-plantuml --root-dir "$HOME/diagrams" --open
```

| Option | Default | |
| --- | --- | --- |
| `-r, --root-dir <dir>` | (required) | Diagrams directory, searched recursively |
| `-p, --port <n>` | `4321` | `0` picks a random free port |
| `--host <addr>` | `127.0.0.1` | Interface to bind; `0.0.0.0` = all (prints a warning) |
| `--allowed-host <name>` | | Extra hostname to answer to, e.g. `mac.local` (repeatable) |
| `-o, --open` | off | Open the UI in the default browser (`BROWSER` overrides; `BROWSER=none` disables) |

Ctrl+C stops the server (twice to force).

### Security

There is no authentication: anyone who can reach the server can read and
change files under the root directory. By default it only listens on
`127.0.0.1`. Requests are only answered for `localhost` names, IP addresses
and `--allowed-host` names (DNS-rebinding protection); the API rejects
cross-site requests and non-JSON writes; file paths are confined to the root
directory, symlinks included.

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
