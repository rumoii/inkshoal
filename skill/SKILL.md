---
name: inkshoal
description: Turns a sentence or an image into dot-matrix, halftone, ASCII, U+2800 braille-style and code-filled art, still or animated, delivered as a web component, a single-file web page, PNG, SVG or terminal text. Use when the user asks for dot art, halftone art, ASCII art or ASCII animation, braille dots, a dot-matrix logo or icon, a dot loading spinner, a flowing character background, a spinning ASCII sphere, or a shape spelled out in code (点阵图, 半调图, ASCII 字符画, 字符动画, 盲文点阵, 点阵 logo 或图标, 点阵加载动画, 流动的字符背景, 旋转的 ASCII 球, 用代码拼出形状). Do not use it to hand-write character art, to convert ordinary image formats, or to draw charts.
---

# inkshoal

The user says one sentence; you use inkshoal to deliver a demo they can use right away, then offer what could come next. **Make only what was asked for**: add no motion, interaction, format or decoration the user did not mention.

Everything starts from a recipe file (`*.recipe.json`). `ingest`, `gen` and `text` create recipes; `render` exports by file extension. To change a result, change options and export again; never edit exported files by hand.

## Running

```
node <this skill's directory>/bin/inkshoal.mjs <command>
```

Needs Node 22 or later. Ingesting bitmaps such as photos also needs ffmpeg and ffprobe, either on PATH or in the directory named by the `INKSHOAL_FFMPEG` environment variable; SVG, `gen` and `text` do not. When something is missing the CLI prints one line of error: pass it on to the user as is and do not install anything yourself. Below, `inkshoal` means the command above. `inkshoal options` lists every option and its words, and every command has `--help`.

## Workflow

1. **Decide what to deliver.**
   - The user named a format (PNG, SVG, web page, terminal, for a README): deliver that. For a README, deliver an SVG with `--theme auto`.
   - No format named, and the current directory is a frontend project (a `package.json` using React, Vue, Svelte, Next, Vite and the like, or an HTML site): deliver a **web component**; see "Delivering a component".
   - No format named and no frontend project: deliver a **single-file page** `x.html` and tell the user to open it by double-clicking. Its buttons and labels follow `render --lang`: pass `--lang zh` to `render` when the user writes in Chinese; the default is English.
2. **Pick the source and style** from the table below. Things not in the table still work: objects and characters go through "draw an SVG"; textures, backgrounds, geometric animation and small 3D objects go through `gen expr`.
3. **Pick the theme from where the art will live.** On a light page use `--theme paper`; on a dark page use `--theme dark` (the default); use `--theme auto` only when the page itself follows the system setting or the user asks for it. Read the host project's background color rather than guessing.
4. **Create the recipe**, carrying the user's look, motion and interaction words as options (see "Words → options"). New recipes are still, non-interactive and dark unless told otherwise.
5. **Check it yourself** (at most three rounds): render a PNG in the same style and theme (`render x.json -o check.png`) and **look at it**. If the subject is unrecognizable, key parts are lost, or it is too dark or too dense, change the source or options and try again. If you cannot read images, render `check.txt` and read the characters, and say at delivery that only a text check was done. When the `text` style is filled with Chinese or other non-ASCII text, PNG export fails: check with `check.txt` instead, export the page or component as usual, and keep the user's text. After three rounds, deliver the best version and say what falls short.
6. **Export** the one format the user needs. For a component or page placed into a project, open the page in a browser once and confirm the art is visible on that background.
7. **Offer 2–3 next steps** that fit the use, such as making it move, scattering on hover, switching to the project's theme color, another style, or a component or transparent PNG. Only offer; do them when the user picks one.

## Sources and default styles

| The user wants | Command | Default style |
| --- | --- | --- |
| A photo or an image they supply | `ingest <image> -o x.json` | `dots` |
| An icon, logo, object, creature or mascot | Draw an SVG first (read `references/svg.md`), then `ingest x.svg -o x.json` | `dots`; icons such as locks and shields use `squares`; ASCII mascots use `--outline --style ascii-outline`, but below 60 columns (small cards, corner art) use `--style ascii`, because edge line characters look noisy when small |
| A title or wordmark | `text "INKSHOAL" -o x.json` (ASCII only) | `dots` |
| Flowing characters, a ripple background | `gen wave -o x.json` | `ascii` |
| DNA, a helix | `gen helix` | `microdot` |
| Digital rain, a code waterfall | `gen rain` | `text` |
| A sphere or planet | `gen sphere` | `ascii` |
| A donut or torus | `gen torus` | `ascii-outline` |
| A loading animation, a spinner in a button | `gen loader`; give it at least 24px, since at 16px only 2–3 columns remain | `microdot` |
| Any other texture, background, geometric animation or small 3D object | `gen expr --lum "<expression>"` (read `references/expressions.md` first) | `ascii` |

Tune `gen` with `--param name=value`; `inkshoal gen <type> --help` lists that type's parameters and defaults. Set size with `--cols`, `--rows` or `--size WxH`.

## Words → options

`ingest`, `gen`, `text` and `render` all accept these options. Options given to `render` change only that one export and leave the recipe as it was. To change an existing piece for good, run the `ingest`, `gen` or `text` command that made its recipe again with the new options, then export again. Two exceptions: export options (`--size`, `--fit`, `--transparent`, `--cell-px`, `--t`, `--text`, `--title`, `--lang`, `--name`) belong to `render`, so keep passing them there (`gen --size` instead sets the grid from a pixel size); and when that command used `--patch`, the patch is applied last and wins over options that set the same fields, so edit the patch file instead.

| The user says | Options |
| --- | --- |
| dots / square pixels / ASCII / line-art ASCII / braille or fine dots / filled with code or text (点阵 / 方块像素 / ASCII / 线条感的 ASCII / 盲文或细点阵 / 用代码或文字填) | `--style dots` / `squares` / `ascii` / `ascii-outline` / `microdot` / `text` |
| fill it with this text or poem (用这段文字或这首诗填) | `--style text --fill-text "..."`, or `--fill-file <file>` |
| make it move, flow, spin, for gen sources (动起来、流动、旋转) | `--motion-preset flow` |
| breathing / slow breathing / gentle rise and fall (会呼吸 / 慢慢呼吸 / 轻轻起伏) | `--motion-preset breathe` / `breathe-slow` / `breathe-subtle` |
| gathers from scattered dots (从散点聚拢出来) | add `assemble`, as in `--motion-preset breathe-slow,assemble` |
| swirls / pushes away / scatters / magnifies under the mouse (鼠标经过时旋转 / 推开 / 散开 / 像放大镜) | `--interact vortex` / `repel` / `scatter` / `lens` |
| ripples on click (点一下有波纹) | `--ripple` |
| weaker / stronger interaction (交互弱一点 / 强一点) | `--interact-strength gentle` / `strong` |
| light, paper / follow the system (浅色、纸色 / 跟随系统) | `--theme paper` / `--theme auto` |
| another ink, background or highlight color (换墨色、背景色、高光色) | `--theme dark\|paper --ink '#RRGGBB'`; `--bg` and `--hl` work the same way |
| black eyes and dark parts should carry ink on paper, photo-like; SVG by default inks bright parts on both themes (纸色下黑眼睛、深色部位也要有墨) | `ingest --paper-ink invert` |
| outline and body in two colors (轮廓和身体两种颜色) | `ingest --outline`, then `--patch` with `{"palette":{"dark":{"regions":["#000000","<body color>","<outline color>"]}}}` |
| bigger / smaller dots (点大一点 / 小一点) | `--dot-size large` / `small` |
| a clean background (背景干净) | `--texture off` |
| a transparent background (透明背景) | `--transparent` (PNG and SVG only) |
| an exact size (指定尺寸) | `--size 512x512`; add `--fit cover` to fill and crop |
| no buttons on the page; only when the user says so, components have none anyway (网页里不要按钮) | `--controls off` |
| local motion such as waving hair or tears (头发飘动、流泪这类局部动作) | `ingest --motion <file>`; see `references/svg.md` |

For anything not in the table, check `inkshoal options` first; failing that, change recipe fields with `--patch`. If something cannot be done, say so plainly rather than substituting another effect.

## Delivering a component

1. `inkshoal render x.json -o <project's static directory>/<name>.js`. The file name is the component name (lowercase letters, digits, hyphens), or set it with `--name`.
2. Load it once on the page: `<script src="/<name>.js"></script>`. In React and Vue projects, put it in `public/` and load it from `index.html` or the root layout.
3. Place `<inkshoal-art name="<name>"></inkshoal-art>` where it should appear. With React and TypeScript, add a JSX intrinsic element declaration for `inkshoal-art`.
4. The component scales with its container and, with no height given, takes the art's aspect ratio. Character styles pick columns from the container width (about 7px per cell, at most 80 while animating); dots and squares keep the recipe's columns. Set `cols="N"` for a fixed density. Given both width and height, the art fits inside with a 2% margin and centers rather than filling; for a background, create the recipe at the box's aspect ratio (`gen wave --size 1920x600`) so no extra space is left beyond that margin. Other attributes: `theme="dark|paper|auto"`, `paused`, `interactive="false"`, `label="<accessible name>"`; the CSS variable `--inkshoal-bg` sets the background. For the React declaration, Vue settings, deployment under a subpath and troubleshooting, read `references/component.md`.
5. Run the project's own build or dev server once and confirm the page opens and the art is visible.

## Limits

- Chinese works only as fill text in the `text` style, and only in components, pages and `.txt`; titles made with the `text` command are ASCII only.
- One subject per delivery.
- Video input is not supported yet. When the user wants a video turned into dot animation, say so; do not pass off a single frame.

## Do not

- Add motion, interaction, formats or decoration the user did not ask for, or turn off page buttons on their behalf. Offering is fine; act only when they choose.
- Hand-write character art, or hand-edit exported SVG, page or component files.
- Use sources of unclear origin, such as other products' images, trademarks, or fonts with unclear licenses. Material the user supplies is the user's responsibility.
