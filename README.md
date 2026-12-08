<div align="center">

# inkshoal

**Dot-matrix, halftone and ASCII art from one sentence, as an agent skill.**

[![CI](https://github.com/rumoii/inkshoal/actions/workflows/ci.yml/badge.svg)](https://github.com/rumoii/inkshoal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[中文](README.zh-CN.md) · [Component docs](docs/component.md) · [Recipe format](docs/recipe-v1.md) · [Skill instructions](skill/SKILL.md)

</div>

| ![A nun's portrait in halftone dots](docs/showcase/nun.png) | ![A lit torus turning in ASCII characters](docs/showcase/torus.gif) | ![A ringed planet in braille dots](docs/showcase/planet.png) |
| --- | --- | --- |
| From a photo: a breathing portrait that swirls under the mouse. Delivered as a single-file page. | "A spinning ASCII donut." A lit 3D torus, shaded character by character as it turns. One command, delivered as a web component. | "A ringed planet in braille dots." No preset for this one: the agent writes it as a math expression from a lit sphere and a tilted torus. |

Install inkshoal into a coding agent such as Claude Code or Codex, then ask for dot art in plain words. The agent picks a source and a style, checks the result by eye, and hands back something you can use right away: a zero-dependency web component inside a frontend project, a single-file page elsewhere, or PNG, SVG or terminal text when you ask for them. Ink dots gather into shapes like a shoal of fish, which is where the name comes from.

- **Sources**: photos and images, SVGs the agent draws, ASCII titles, and generated patterns (waves, helix, digital rain, sphere, torus, loader, or your own math expression).
- **Styles**: halftone dots, dithered squares, ASCII, line-art ASCII, U+2800 braille dots, and text fill.
- **Motion and interaction, only when asked**: breathing, assembling from scattered dots, flowing sources, and pointer effects such as swirl, repel, scatter and lens.

## Install

### As a skill

Download `inkshoal-skill-v<version>.zip` from [Releases](https://github.com/rumoii/inkshoal/releases) and unzip it into your agent's skills folder. It contains a single `inkshoal/` folder with everything the skill needs, including the CLI.

| Agent | Unzip into |
| --- | --- |
| Claude Code | `~/.claude/skills/` |
| Codex | `~/.codex/skills/` |

Then ask, for example: *"Make a dot-matrix owl logo for this site"*, *"ASCII sphere that spins, as a web page"*, or *"Turn this photo into halftone dots, PNG, 512x512"*.

### As a command-line tool

```sh
npm install -g inkshoal
```

The CLI needs Node 22 or later. Ingesting photos and other bitmaps also needs `ffmpeg` and `ffprobe` on `PATH`; SVG, titles and generated sources do not.

## Try it without an agent

No ffmpeg needed:

```sh
inkshoal gen wave --motion-preset flow -o wave.json
inkshoal render wave.json -o wave.html      # open it in a browser
inkshoal render wave.json -o wave.js        # or embed it in your own page:
# <script src="wave.js"></script> <inkshoal-art name="wave"></inkshoal-art>
```

`inkshoal --help` lists the commands, `inkshoal options` every option, and `inkshoal gen <type> --help` the parameters of each generated source.

## Typical sizes

| What | Output | Size (gzipped) |
| --- | --- | --- |
| Generated wave, 100 columns | `.js` component | 54 KB (24 KB) |
| SVG icon, 40 columns | `.js` component | 73 KB (25 KB) |
| Photo portrait, 140 columns | `.js` component / `.html` page | 368 KB (113 KB) / 372 KB (114 KB) |

The component runtime is about 52 KB of that; the rest is the recipe. Photos carry their sampled image, so fewer columns make smaller files.

## How it works

Everything starts from a recipe, a JSON file that holds either the sampled brightness of an image or a generated source, plus style, palette, motion and interaction. `ingest`, `gen` and `text` create recipes; `render` exports them by file extension. Changing a result means changing options and rendering again, so exported files are never edited by hand. The recipe format is versioned and documented in [docs/recipe-v1.md](docs/recipe-v1.md).

## Roadmap

- Video input: turning a short clip into dot animation.
- Faster glyph drawing, so wide animated character backgrounds can use more than 80 columns.
- Chinese titles in the `text` command, and Chinese fill text in SVG and PNG.

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as described in [SECURITY.md](SECURITY.md).

```sh
pnpm install
pnpm verify    # build, typecheck and test
```

## License

MIT, see [LICENSE](LICENSE). JetBrains Mono, bundled for rendering characters, is under the SIL Open Font License 1.1 ([assets/fonts/OFL.txt](assets/fonts/OFL.txt)); the built skill lists every bundled third-party component in `bin/THIRD_PARTY_NOTICES.txt`.
