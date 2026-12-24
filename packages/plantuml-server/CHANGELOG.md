# @noem/plantuml-server

## 0.2.0

### Minor Changes

- fe148c0: Add many workbench features:
  - **Icon browser**: search the AWS, Azure, Google Cloud and Kubernetes icons and insert one with its includes.
  - **Autocomplete**: names used in the diagram, macros from included files (with a parameter hint), and local include paths.
  - **Diagram and editor linked**: click a shape to jump to its line, or put the cursor on a line to highlight its shape.
  - **Includes**: open an included file from the editor, see which diagrams use a file, and get a warning on files with broken includes.
  - **Search**: the sidebar search also looks inside files and highlights the matches in the editor.
  - **Copy**: copy the diagram as an image, or its code with local includes expanded.
  - **Presentation mode**: show diagrams full screen.
  - **`--read-only`**: share a folder of diagrams without allowing changes.

  Also fixes horizontal scrolling.

## 0.1.0

### Minor Changes

- 622f805: First release of the PlantUML workbench: `noem-plantuml --root-dir <dir>` serves a local UI that lists the PlantUML diagrams under a folder, with an editor, live in-browser rendering (offline, bundled standard library), save / create / rename / trash, local includes, and live updates when files change on disk.
