# @noem/plantuml-server

[![Release](https://github.com/noem-inc/noem/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/noem-inc/noem/actions/workflows/release.yml)
[![npm version](https://img.shields.io/npm/v/@noem/plantuml-server.svg)](https://www.npmjs.com/package/@noem/plantuml-server)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/License-MIT%20OR%20Apache--2.0-blue.svg)](https://github.com/noem-inc/noem#MIT-2-ov-file)

A local PlantUML workbench. Point it at a folder and it serves a page on
localhost that lists every PlantUML diagram under it; pick one to edit the
source on the left with a live-rendered diagram on the right. Everything
renders in the browser and works offline: no Java, no Graphviz install, no
diagram ever leaves your machine.

## Quick start

Requires Node.js 22.12 or later.

```sh
npx @noem/plantuml-server --root-dir ~/diagrams --open
```

Or install it once and use the `noem-plantuml` command:

```sh
npm install --global @noem/plantuml-server
noem-plantuml --root-dir ~/diagrams --open
```

Ctrl+C stops the server (press it twice to force).

## Features

- **Diagram list**: every `.puml`, `.plantuml`, `.pu`, `.wsd` and `.iuml`
  file under the folder, as a folder tree. `.iuml` files are tagged as
  includes.
- **Search**: type in the filter box to find diagrams by name or folder, and
  lines inside the saved files (from 2 characters); pick a line to jump to it.
- **Editor**: syntax highlighting, autocomplete for keywords, directives,
  the names used in the diagram, macros it includes (with their parameters),
  and include paths (local files and the standard library), find / replace, and
  the usual editing shortcuts. Cmd/Ctrl+click a local include to open it.
- **Icons**: search the bundled AWS, Azure, Google Cloud and Kubernetes icons
  and click one to add it, with the includes it needs.
- **Preview**: renders as you type, keeps the last good diagram while the
  source has an error and links to the failing line; zoom, pan, fit, copy as
  an image, and download as SVG or PNG. (Browsers only allow copying images
  on `localhost` or HTTPS; the button is hidden elsewhere.)
- **Click to source**: click an element or arrow in the diagram to jump to its
  line in the editor. Works for sequence, class, component, use case, state
  and object diagrams, and for library macros such as C4 and AWS; activity
  diagrams and mind maps have no line information. The other way around, the
  elements drawn by the editor's current line are highlighted and scrolled into
  view.
- **Present**: only the diagram, enlarged and full screen; the controls hide
  while the mouse rests. Esc returns to the editor.
- **Copy code**: copies the editor's text (unsaved edits too) with local
  includes and themes inlined, so it renders in any PlantUML editor.
  Standard-library and URL includes are kept as they are.
- **Files**: save (Cmd/Ctrl+S, no autosave), create in any folder from a
  template, rename, delete (moves to the system trash).
- **Includes**: local `!include` paths resolve relative to the including
  file; standard-library includes (`<C4/C4_Context>`, `<awslib14/...>`, ...)
  are bundled. "Used by" above the editor lists the files that include the
  open one, renaming or deleting such a file asks first, and files with an
  include that leads nowhere are marked in the list. (Paths built from
  variables, and includes inside `!if` or procedures, are never marked.)
- **Live updates**: changes made by other programs show up immediately (see
  below).
- Light, dark or system theme; diagrams always render on a light card so
  libraries with fixed colors stay readable.

## Options

| Option | Default | |
| --- | --- | --- |
| `-r, --root-dir <dir>` | (required) | Folder with your diagrams, searched recursively |
| `-p, --port <n>` | `4321` | Port to listen on; `0` picks a free one |
| `--host <addr>` | `127.0.0.1` | Interface to listen on; `0.0.0.0` = all (prints a warning, see Security) |
| `--allowed-host <name>` | | Extra hostname the server answers to, e.g. `mac.local` (repeatable) |
| `--read-only` | off | View only: nothing can be saved, created, renamed or deleted (see Security) |
| `-o, --open` | off | Open the page in the default browser (`BROWSER` picks another command; `BROWSER=none` disables) |
| `-h, --help` | | Show help |
| `-v, --version` | | Show the version |

## Working with files

- Dot-files, dot-folders and `node_modules` are not listed. Up to 10,000 files
  and 20 folder levels are scanned.
- **Saving never overwrites changes you have not seen.** If the file changed
  on disk since you opened it, you choose: reload the disk version, overwrite
  it with yours, or keep editing.
- File names may not contain `/ \ : * ? " < > |`; new files get `.puml`
  unless you type another PlantUML extension. Creating a file in a folder
  that does not exist yet creates the folder.
- Local includes must stay inside the root folder (`../` above it is
  refused). Symlinks are followed only when they point inside the root.
- Files are read and written as UTF-8 (a byte-order mark is kept); files
  larger than 5 MB are not opened.

### Standard library

The PlantUML standard library ships with the package (offline), matching the
engine's PlantUML version: `adaml`, `archimate`, `awslib`, `awslib14`,
`azure`, `c4`, `classy`, `classy-c4`, `cloudinsight`, `cloudogu`,
`domainstory`, `edgy`, `eip`, `elastic`, `gcp`, `k8s`, `kubernetes`, `osa2`.
A pack is loaded only when a diagram includes it, or (AWS, Azure, Google Cloud
and Kubernetes) when you open the icon panel.

### Live updates

The server watches the root folder:

- The diagram list follows files and folders created, renamed or deleted by
  other programs.
- The open diagram reloads in place (cursor kept) when it changes on disk. If
  you have unsaved edits, a banner lets you reload or keep yours; if it was
  deleted, you can save it again or close it.
- A diagram re-renders when a file it includes changes.

The header shows the state. All open tabs share one connection to the server:
**Live · this tab** marks the tab holding it, the others show **Live · via
other tab**; if that tab closes, another takes over. **Disconnected** means
the server is not responding: saving fails until it is back, and the page
reconnects on its own.

Limits: changes inside symlinked folders are not watched (reload the page to
see them). On Linux, very large trees can exceed the system's inotify watch
limit; the server then prints a warning and everything works except live
updates.

## Keyboard shortcuts

Press `?` (outside the editor) for the full list. The main ones:

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Save | Cmd+S | Ctrl+S |
| New diagram | Ctrl+Option+N | Ctrl+Alt+N |
| Present the diagram | Ctrl+Option+P | Ctrl+Alt+P |
| Autocomplete | Ctrl+Space | Ctrl+Space |
| Open an included file | Cmd+click its path | Ctrl+click its path |
| Toggle comment | Cmd+/ | Ctrl+/ |
| Find | Cmd+F | Ctrl+F |
| Rename (list item or title) | F2 or double-click | F2 or double-click |
| Zoom the diagram | Cmd+scroll or pinch | Ctrl+scroll or pinch |

## Security

There is no login: anyone who can reach the server can read and change the
files under the root folder. So by default it only listens on `127.0.0.1`
(this machine).

- Requests are only answered for `localhost` names, IP addresses and
  `--allowed-host` names, which blocks DNS-rebinding attacks from web pages.
- The API refuses cross-site requests and non-JSON writes, so other sites
  you visit cannot use it, and its responses cannot be framed or embedded.
- File access is confined to the root folder, symlinks included.

`--host 0.0.0.0` makes your diagrams readable and writable by everyone on
the network; only use it on networks you trust. To share diagrams for viewing,
add `--read-only`: the server then refuses every change, whatever client sends
it. Everyone can still read all diagrams under the root folder.

## Static deploy (no server)

The page also works as plain static files, without the diagram list: the
editor and preview work, and diagrams are kept as drafts in the browser
(localStorage).

```sh
pnpm --filter @noem/plantuml-server build:ui
cd packages/plantuml-server/dist/ui && zip -r ../plantuml-ui.zip .
```

Upload the contents of `dist/ui` (about 18 MB, mostly the engine and the
standard library, loaded only when needed) to any static host, at the root or
under a sub-path; all URLs are relative.

- Cache headers: `assets/*` are content-hashed, so
  `Cache-Control: public, max-age=31536000, immutable`; `index.html` should be
  `no-cache`.
- The host must serve `.wasm` as `application/wasm` (most do).
- On start the page requests `./api/health`; on a static host that fails and
  the page stays in drafts mode.

## Troubleshooting

- **"Port 4321 is already in use"**: another copy is running; stop it, or
  pick another port with `--port` (`--port 0` for any free one).
- **"Blocked request: host ... is not allowed"**: the page was opened through
  a name other than localhost or an IP; restart with `--allowed-host <name>`.
- **"File watching stopped"** (Linux): raise `fs.inotify.max_user_watches`,
  or point `--root-dir` at a smaller folder.
- **An include is not found**: local paths are relative to the file that
  contains the `!include`, not to the root folder.

## Development

From the repository root:

```sh
pnpm install
pnpm --filter @noem/plantuml-server dev          # API + UI with hot reload, serves examples/
pnpm --filter @noem/plantuml-server dev -- --root-dir ~/diagrams
pnpm --filter @noem/plantuml-server test
pnpm --filter @noem/plantuml-server build
```

The standard-library packs are downloaded into `vendor/` on the first UI
build and checked against `stdlib.manifest.json`. After upgrading
`@plantuml/core`, run `pnpm --filter @noem/plantuml-server stdlib:pin` and
commit the manifest.

## License

Licensed under either of [Apache License, Version 2.0](./LICENSE-APACHE) or
[MIT license](./LICENSE-MIT) at your option.
