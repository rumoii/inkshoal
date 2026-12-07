# Changelog

All notable changes are recorded here, following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow [Semantic Versioning](https://semver.org/); while the version is 0.x, minor versions may change behavior, and the recipe format keeps its own version (`"inkshoal": 1`).

## [Unreleased]

## [0.1.0]

First public release. See [docs/releases/0.1.0.md](docs/releases/0.1.0.md).

### Added

- Agent skill (`skill/SKILL.md`) that turns one sentence into dot, halftone or ASCII art and delivers a web component in frontend projects, a single-file page elsewhere, or PNG, SVG or terminal text on request.
- CLI commands `ingest`, `gen`, `text`, `render` and `options`, with `--help` for each and `gen <type> --help` for source parameters.
- Sources: images (PNG, JPEG through ffmpeg; SVG without it), ASCII titles, generated `wave`, `helix`, `rain`, `sphere`, `torus`, `loader`, and safe math expressions (`gen expr`).
- Styles: `dots`, `squares`, `ascii`, `ascii-outline`, `microdot` (U+2800 braille), `text`.
- Exports: zero-dependency `<inkshoal-art>` web component (`.js`), single-file page (`.html`, `--lang en|zh`), PNG, SVG (including a two-theme `--theme auto` SVG) and terminal text.
- Named motion and interaction presets, applied only when asked for. On touch screens the page keeps scrolling over interactive components; a tap still triggers ripples.
- Photos are decoded upright according to their orientation metadata.
- Exported `.js` and `.html` files carry the full MIT license text, so a copied file keeps its license.
- `ingest --paper-ink keep|invert` choosing where the paper theme puts ink.
- Recipe format v1, documented in `docs/recipe-v1.md`; component reference in `docs/component.md`.
- Release zip for the skill (`pnpm pack:skill`) and an npm package for the CLI.

[Unreleased]: https://github.com/rumoii/inkshoal/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/rumoii/inkshoal/releases/tag/v0.1.0
