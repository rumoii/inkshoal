# inkshoal recipe v1

A v1 recipe stores either an image's brightness, mask and highlight, or a generated source that produces those samples. Both kinds can switch theme, tone and drawing style. Raising an image's sampling resolution requires re-reading the original image; a generated source is simply evaluated on the new grid.

## Fields

| Field | Type and meaning | `ingest` default |
| --- | --- | --- |
| `inkshoal` | Integer format version; v1 accepts only `1` | `1` |
| `seed` | Safe integer; random streams use unsigned 32-bit arithmetic | `7` |
| `grid.cols`, `grid.rows` | Positive integers, cells across and down | `140` columns; rows follow the image's aspect ratio, rounded, at least 4 |
| `field.w`, `field.h` | Equal to `2 × cols` and `2 × rows` | Set by the grid |
| `field.lum`, `field.mask`, `field.hl` | Brightness, foreground coverage and highlight base, in that order. Each channel is row-major, one byte per sample; `0` to `255` maps to `0` to `1`, encoded as standard padded Base64 | Sampled from the image |
| `field.region` | Optional Base64 channel of exactly `w × h` bytes. Each byte is a region number: `0` none, `1` body, `2` outline, `3–255` free for your own use | Omitted; when sampling, masked pixels count as `1` and the rest as `0` |
| `tone` | `black` and `white` in `[0, 1]`, white above black; `gamma` positive. The CLI's `--black`, `--white` and `--gamma` write here | `black=0.06, white=0.9, gamma=1.2` |
| `skin.kind`, `skin.thr` | Style name and the ink threshold for the subject, in `[0, 1]` | `dots`, `0.015` |
| `skin.dotScale`, `skin.alphaCurve` | Scale for dot radius and square side, and the exponent turning ink into opacity for dots and fill text; both positive | `1`, `0.7` |
| `skin.ramp` | Characters from light to dark used inside `ascii` and `ascii-outline`. At least one printable character, taken by Unicode code point | ` .:-=+*#%@`, starting with a space |
| `skin.text` | Non-empty string that the `text` style repeats; may contain Chinese | `const ink = sample(x, y); draw(ink); ` with one trailing space |
| `palette.dark`, `palette.paper` | Each palette has `bg`, `ink` and `hl` as `#RRGGBB` and a boolean `invert`. With `invert=true`, dark parts of the source get ink | Dark `#17151c / #ece6f5 / #b49cff`, `invert=false`. Paper `#ece8df / #1d1a24 / #6b45d6`, `invert=true` for photos and `invert=false` for SVG (see `--paper-ink` below) |
| `tone` inside a palette | Overrides `black`, `white` or `gamma` for that theme. The merged values follow the same ranges and ordering as the top-level `tone` | Each falls back to the top-level `tone` |
| `dotScale`, `alphaCurve` inside a palette | Dot radius scale and opacity exponent for that theme; both positive | Fall back to the fields of the same name in `skin` |
| `detail`, `edge` inside a palette | Non-negative; local contrast and extra ink along edges | Both `0` |
| `palette.<theme>.regions` | Optional array of `#RRGGBB` strings indexed by region number; a missing color falls back to that theme's `ink` | Omitted |
| `theme` | `dark`, `paper` or `auto` | `dark` |
| `controls` | Optional boolean for the HTML page's buttons. `parseRecipe` treats a missing value as `true` | `true` |
| `hlAmt` | Highlight strength, non-negative | `0.7` |
| `texture.on`, `texture.amt` | Faint texture below the subject threshold: switch and opacity, the latter in `[0, 1]` | `true`, `0.12` |
| `source.name` | Name of the source, for display only | Input file name |
| `source.gen` | A generated source; exactly one of this and the top-level `field` must be present | Omitted for images |

`buildField(image, {cols})` first checks the alpha of the image's four corner pixels, then scales the longest side down to at most 512 pixels, keeping each side at least 8. SVG, PNG and WebP keep the input's transparency.

- When all four corners have alpha below `0.05` (8-bit values 0 to 12), the foreground mask `MASK` is the alpha itself. Scaling interpolates premultiplied RGB and alpha bilinearly, then un-premultiplies, and brightness and saturation `SAT` come from the foreground color. Each cell's brightness is the alpha-weighted mean; fully transparent pixels have no weight. A fully transparent cell has all three channels at zero.
- When any corner reaches alpha `0.05`, pixels are first composited onto white, and the mean color of the four corner regions becomes the background. `MASK` follows each pixel's color distance from that background, and each cell's brightness is the plain mean. JPEG and SVGs with an opaque full-size background take this path.

On both paths the per-pixel highlight base is `smooth(0.14, 0.38, SAT) × MASK`. Mask and highlight are plain means per grid cell, and all three channels are finally quantized to bytes. Existing callers may still pass `opts.tone`; the stored channels depend only on the source and the column count.

`ingest --outline` (the core option `buildField(image, {cols, outline: true})`) adds `field.region`. Pixels whose quantized mask is zero get `0`. Other pixels get `2` when, within a Manhattan distance of 2 field pixels, they meet the outside of the canvas or a pixel with coverage below `0.5`, and `1` otherwise. Two field pixels make one recipe cell, so both the outer edge and holes get a ring of outline. Without the switch only the original three channels are written.

`ingest --paper-ink keep|invert` sets `palette.paper.invert` in the new recipe: `keep` writes `false`, so paper puts ink where the source is bright, as the dark theme does; `invert` writes `true`, so paper puts ink where the source is dark. SVG input defaults to `keep`, so icons drawn light on transparent stay whole on paper; PNG and JPEG default to `invert`.

`createScene(recipe, {theme})` accepts `dark` or `paper`. Without the option it uses the recipe's theme, and `auto` means `dark` in the single-scene API. `scene.look` holds the `tone`, `dotScale`, `alphaCurve`, `detail` and `edge` actually used by the current theme. After decoding the three channels, let `span = max(0.02, white - black)`. A normal palette uses `u = (lum - black) / span`, an inverted one `u = (white - lum) / span`. Scene ink is `clamp(u, 0, 1) ** gamma × mask`, and the Sobel gradient is computed from this ink field too. The highlight base is shared by both themes.

## Generated sources

`source.gen.type` is one of the six built-in sources below, or `expr` for your own expressions. `params` is an optional dictionary of finite numbers. `speed` is the source's time multiplier; a hand-written recipe that omits it gets `1`. The `gen` command writes `0` explicitly so new pieces start still. `--motion-preset flow` sets it to `1`; negative values can be set with `--patch`. Cell motion such as breathing and assembly uses raw seconds.

| Source | Numeric parameters and defaults | Pattern |
| --- | --- | --- |
| `wave` | `freq=3` frequency, `amp=0.85` contrast amplitude, `layers=3` layer count | Sine waves over seeded noise. The base layer always applies; a second and third layer are added at 2 and 3 |
| `helix` | `turns=1.75` turns across the width, `amp=0.60` vertical amplitude, `thickness=0.12` strand half-width, `rungs=19` rungs across the width, `spin=1.6` radians per second | Two sine strands run horizontally, and a depth cosine makes the front strand brighter. The strands are regions 1 and 2, the rungs between them region 3 |
| `rain` | `lanes=23` lanes, `fall=0.32` base fall speed (frame heights per second), `trail=0.58` trail length (fraction of height), `offset=0` lane hash offset | `hash` picks each lane's start and speed. Heads loop downward and drag a fading trail upward. Heads are region 2, trails region 1 |
| `sphere` | `radius=0.86` sphere radius, `spin=0.8` radians per second, `bands=6` longitude bands | Light fixed at the top left; `sphere(px,py,radius,0)` multiplied by longitude bands turning with `spin*t`, so the surface visibly spins |
| `torus` | `major=0.60` radius of the ring's center line, `tube=0.26` tube radius, `tilt=0.52` base tilt (radians), `spin=0.85` radians per second | Calls `torus` turning about the Y axis while the X tilt swings sinusoidally by ±0.35 radians |
| `loader` | `radius=0.64` ring radius, `thickness=0.23` ring half-width, `spin=3.4` radians per second, `tail=0.84` trail as a fraction of a turn | A bright head travels round the ring with a tail fading by angular distance. 16 × 8 cells by default |

Radii, half-widths and amplitudes use the isotropic `px`, `py` coordinates, where half the frame height is 1. `trail`, `tail` and half-widths should be positive. All presets use the same expression whitelist as below.

`expr` is evaluated at the centers of field pixels, `2 × cols` across and `2 × rows` down. `lum` is required; `mask` defaults to `lum > 0`; both are clamped to `[0, 1]`. `region` defaults to `1`; explicit results are rounded and clamped to `[0, 255]`. The region channel is independent of the mask. Generated fields use the same tone and Sobel computation, with a zero highlight base. A scene caches the most recent source time and updates the field when the time changes; each returned `Frame` and `Marks` holds its own results.

| Expression name | Meaning |
| --- | --- |
| `x`, `y` | Normalized pixel centers with the origin at the top left, increasing right and down |
| `px`, `py` | `py = 2*y - 1`, `px = (2*x - 1) * cols/rows`. Both axes share one spatial scale |
| `t`, `cols`, `rows` | Seconds times `speed`, and the recipe's column and row counts |
| `PI`, `TAU`, `E` | π, 2π, and the base of the natural logarithm |
| Keys of `params` | Written directly by name, such as `freq*x`. Keys use English letters, digits and underscores, start with a letter or underscore, and must differ from built-in names |

Decimal numbers, fractions, scientific notation and parentheses are supported. Precedence from high to low: power `^`, unary `- !`, `* / %`, `+ -`, `< > <= >=`, `== !=`, `&&`, `||`, `condition ? then : else`. Power and the conditional associate right, so `-2^2` is `-4`. Comparisons and logic return `0` or `1`, and any non-zero value is true. Logic and the conditional evaluate branches only as needed.

| Function | Arguments and result |
| --- | --- |
| `sin cos tan asin acos atan`, `atan2(y,x)` | Trigonometry in radians |
| `abs sign floor ceil round fract sqrt exp log`, `pow(a,b)` | One-argument math functions and power. `log` is the natural logarithm; `fract(x) = x - floor(x)` |
| `min(...)`, `max(...)`, `mod(x,y)` | Extremes take at least one argument. `mod` is `x-y*floor(x/y)`; `%` is the remainder with the dividend's sign |
| `clamp(x,lo,hi)`, `mix(a,b,u)`, `step(edge,x)`, `smoothstep(lo,hi,x)` | Clamp, linear interpolation, step, smooth step |
| `length(x,y[,z])`, `hash(n)`, `noise(x,y[,z])` | Euclidean length, a deterministic `[0,1)` hash, and 2D or 3D value noise fixed by `recipe.seed` |
| `sphere(px,py,r,rotY)` | An orthographic sphere of radius `r`; `rotY` turns the light about the Y axis |
| `torus(px,py,R,r,rotX,rotY)` | `R` is the radius of the ring's center line, `r` the tube radius. At zero angles the ring lies in the XY plane; it turns about X, then Y |

For the sphere and torus the camera is on the positive Z axis and light comes from the top left of the frame. Both return Lambert brightness with ambient light, and zero outside the object. The torus is first intersected with a bounding sphere, then marched along the view ray by signed distance, at most 64 steps. A torus facing the camera is open in the middle; turned sideways, its body can cover the center.

Each channel's expression is limited to 2000 characters, 2000 syntax-tree nodes and 64 levels of depth. The parser caches syntax trees by source text and compiles them into numeric closures for the current parameters. Identifiers are limited to the names above and the recipe's parameters, and commas only separate function arguments. Property access, brackets, strings, assignment and function definitions raise a `RecipeError` whose `path` is the full path of `source.gen.lum`, `mask` or `region`. A NaN or infinite result makes that channel zero.

### From the command line

```sh
inkshoal gen wave --cols 100 --param freq=4 --param layers=2 -o wave.json
inkshoal gen expr --size 800x400 --lum "sphere(px,py,.8,t)" --motion-preset flow -o sphere.json
inkshoal render sphere.json --style ascii --t 1 -o sphere.txt
inkshoal gen helix --param turns=2 --motion-preset flow -o helix.json
inkshoal render helix.json --t 0.5 --size 640x320 -o helix.png
```

`gen --cols` and `--rows` may be given alone or together. `loader` defaults to 16 columns and other sources to 100; rows default to `round(cols/2)`. `--size WIDTHxHEIGHT` alone sets a pixel size, dividing each axis by 8 and rounding, at least one cell; it cannot be combined with `--cols` or `--rows`. `--param k=v` is repeatable, and the last value for a name wins. Only `gen expr` accepts `--lum`, `--mask` and `--region`, and it requires `--lum`.

| Command | Default style | black | white | gamma |
| --- | --- | ---: | ---: | ---: |
| `gen wave`, `gen expr` | `ascii` | 0 | 1 | 1 |
| `gen helix` | `microdot` | 0 | 1 | 1 |
| `gen sphere` | `ascii` | 0 | 1 | 0.8 |
| `gen torus` | `ascii-outline` | 0 | 1 | 0.8 |
| `gen rain` | `text` | 0 | 1 | 0.8 |
| `gen loader` | `microdot` | 0 | 1 | 0.8 |
| `text`, `ingest` | `dots` | 0.06 | 0.9 | 1.2 |

`--style` picks the recipe's style at creation; passed to `render` it overrides only that export. The default seed is `7`. `--seed`, tone, colors, texture, interaction, named motion and `--patch` follow the merge order below. The CLI sets `palette.paper.invert=false` for `helix`, `rain`, `loader`, titles and, by default, SVG input, so both themes keep the strands' depth, the rain heads, the letterforms and drawn icons.

### Titles and fill text

`inkshoal text "INKSHOAL" -o title.json` draws printable ASCII (space to `~`) in JetBrains Mono on a transparent canvas, then builds an image recipe through `buildField`. `--weight regular|bold` picks the weight, `bold` by default. `--cols` defaults to 140, and rows follow the title's aspect ratio. Appearance options such as `--style`, `--theme`, `--ink`, tone and texture work as for `ingest`. Empty titles, control characters and Chinese titles fail with a one-line error; Chinese titles are left for a later version.

`--fill-text` and `--fill-file` supply the `text` style's fill; use one or the other. Files are read as UTF-8, with or without a BOM. Each Unicode code point takes one cell; CRLF counts as one space, and other line breaks, tabs and control characters take one space each. `skin.text` keeps the original text, and filling starts over from its first character when it runs out.

```sh
inkshoal text "INKSHOAL" --weight regular --cols 96 -o title.json
inkshoal render title.json --style squares --transparent -o title.png
inkshoal gen rain --fill-file code.js -o rain.json
inkshoal render rain.json --fill-text "墨群" -o rain.txt
```

## Motion

Coordinates `u`, `v` have the origin at the top left and `(1, 1)` at the bottom right. Durations are in seconds. `ingest` starts from a still, dark recipe: breathing amplitude, assembly duration and spread are zero, and the sway and drip arrays are empty. The root object of a `--motion` file maps to `motion`, so it may supply only a veil's sway band or a tear's position.

| Field | Meaning | Default when reading older recipes |
| --- | --- | --- |
| `motion.breath` | `amp` is a non-negative amplitude and `period` a positive period. `cx`, `cy` are the scaling center. The lift weight rises smoothly from `liftV0` to `liftV1` | `amp=1, period=10, cx=0.5, cy=0.42, liftV0=0.6, liftV1=0.97` |
| `motion.sway[]` | The sway weight rises smoothly as the horizontal distance from `cx` goes from `r0` to `r1` and the vertical position from `v0` to `v1`. Displacements add up | `[]` by default. Each item defaults to `amp=1, cx=0.5, r0=0.17, r1=0.33, v0=0.25, v1=0.8` |
| `motion.drip[]` | Each emitter needs `u` and `v`. `len` is a positive fall distance as a fraction of the height. `rate` is the mean drops per second; `0` turns the emitter off | `[]` by default. Each item defaults to `len=0.19, rate=0.4` |
| `motion.assemble` | `dur` is how long one cell takes to settle, `spread` how widely start times are spread; both may be zero | `dur=1.6, spread=0.55` |

Counting from zero, emitter `i` uses its own random stream seeded with `seed + 99 + i`. Each drop locates its random numbers by its own index, so its emission time and initial speed are fixed. Fall distance is `initial speed × τ + 0.005 × τ²`. Each cell a drop passes decays by `exp(−Δt / 1.3)` from the moment the drop leaves it. Any seek, backward frame request or scene rebuild reproduces the same frame.

## Pointer interaction

The optional `interaction` object is read by interactive previews. New recipes use `mode=none, ripple=false, radius=14, strength=1, spring=6`. When reading older recipes, `parseRecipe` fills missing fields from the table below. Static sampling depends only on the scene and time.

| Field | Meaning | Default when reading older recipes |
| --- | --- | --- |
| `mode` | Pointer mode: `none`, `repel`, `vortex`, `scatter` or `lens` | `vortex` |
| `ripple` | Whether clicks make ripples; boolean | `true` |
| `radius` | Reach in cells; positive | `16` |
| `strength` | Force; non-negative | `1` |
| `spring` | Spring-back rate; positive | `4` |

## Named presets and switches

`inkshoal options` lists options, their words and English descriptions in four groups: Motion, Interaction, Appearance and Export. `inkshoal options --json` prints the same catalog: every option has a `description`, and options with fixed words also have `values` keyed by word.

`ingest`, `text`, `gen` and `render` all accept the named presets below. Motion presets change only the fields listed, keeping motion centers, local motion and extension fields.

| `--motion-preset` | Motion written |
| --- | --- |
| `still` | `breath.amp=0`, `assemble.dur=0, spread=0`, empties `sway` and `drip`. Generated recipes also get `source.gen.speed=0` |
| `flow` | `source.gen.speed=1`. Image recipes reject this word |
| `breathe` | `breath.amp=1, period=10` |
| `breathe-slow` | `breath.amp=1, period=16` |
| `breathe-subtle` | `breath.amp=0.5, period=10` |
| `assemble` | `assemble.dur=1.6, spread=0.55` |

Combine source flow, breathing and entrance with commas, as in `--motion-preset flow,breathe-slow,assemble`. Pick at most one breathing word; `still` stands alone.

| `--interact` | Pointer effect | `radius / strength / spring` |
| --- | --- | --- |
| `none` | Still | `14 / 1 / 6` |
| `vortex` | Swirl | `16 / 1 / 4` |
| `repel` | Push away | `14 / 1 / 6` |
| `scatter` | Scatter | `18 / 1 / 2.5` |
| `lens` | Lens | `16 / 1 / 6` |

`--interact-strength gentle|normal|strong` sets strength to `0.5 / 1 / 1.6`, overriding the mode's standard strength. Pointer mode and click ripples are independent: `--interact` alone keeps the existing ripple setting, and `--ripple` or `--no-ripple` alone keeps the existing mode. Only one of the two ripple switches may be given.

| Appearance option | Behavior |
| --- | --- |
| `--theme dark\|paper\|auto` | Sets the recipe theme |
| `--ink`, `--bg`, `--hl` | Set ink, background or highlight as `#RRGGBB`. The target palette is the explicit `--theme`, or the recipe's theme when omitted. With `auto`, give `--theme dark` or `--theme paper`, or name the palette in `--patch` |
| `--dot-size small\|normal\|large` | Sets the global `skin.dotScale` to `0.75 / 1 / 1.3`. A theme with its own scale gets `its scale / old global scale × new global scale`. Applying the same size twice gives the same result |
| `--texture on\|off` | Sets `texture.on`, the faint background texture |
| `--controls on\|off` | Writes `controls` explicitly as `true` or `false`. When the CLI saves a recipe or embeds it in HTML, an implicit on may be omitted; an explicit boolean is saved with the recipe |

## Reading and export

`parseRecipe` accepts JSON text or a parsed object. Errors throw a `RecipeError` whose message includes the field path, such as `motion.drip[0].u`, with `$` as the root. Missing `tone` values, palette `invert`, motion items, `texture`, `hlAmt` and `source` take their defaults. A v1 file without a source name reads `source.name` as an empty string. Unknown fields at every level survive a round trip. `serializeRecipe` writes JSON indented by two spaces.

Recipes are merged in a fixed order, regardless of where options appear on the command line:

1. `ingest`, `text` and `gen` start from a still, non-interactive dark recipe with controls on. `render` starts from the input recipe.
2. `ingest --motion <file.json>` merges the motion file.
3. Named motion and pointer mode apply, then explicit switches for strength, ripple, colors, dot size and so on.
4. `--patch <file.json>` merges a JSON object into the final recipe. Objects merge by key and arrays are replaced whole; `{"motion":{"drip":[]}}`, for example, removes every drip emitter.

The merged result is validated by `parseRecipe` before the output file is written. `render` settings apply only to that export. When rebuilding the nun recipe, the motion file supplies the veil's sway, presets add breathing and entrance, and the patch restores the paper tone, vortex and ripples.

```sh
inkshoal ingest fixtures/nun-d01-512.jpg -o out/nun.recipe.json --motion fixtures/nun.motion.json --motion-preset breathe,assemble --patch fixtures/nun.patch.json
```

`sample(scene, t)` returns a frame of independent arrays. `Float32Array`s `V` and `H` are the frame's ink and highlight, and `GX`, `GY` the gradient. `x`, `y` are centers in cells, and `a` is assembly progress. `R: Uint8Array` holds the region number of each cell's nearest field pixel. Negative time counts as `0`. Assembly finishes by `dur + spread` at the latest, and `stillTime(recipe)` is `1/60` second after that, used for still exports and reduced motion.

`sampleSub(scene, t, gridCols, gridRows, sx, sy)` samples the whole field at sub-cell centers; all four size arguments are positive integers. It returns `{ cols: gridCols*sx, rows: gridRows*sy, V: Float32Array, R: Uint8Array }`, row-major, with ink interpolated bilinearly and regions taken from the nearest pixel. For example, six zones per character use `sx=2, sy=3`, and braille uses `sx=2, sy=4`.

For outlines, pass `true` as a seventh argument and the result also carries `mask: Float32Array`, foreground coverage interpolated bilinearly at the same positions as `V`, which keeps mask edges where toned ink is nearly uniform.

### Unified drawing output

`marks(scene, t, opts?: { glyphTable?: GlyphTable }): Marks` returns a tagged result according to `skin.kind`. Arrays pair up by index; `a` is opacity in `[0,1]`, and `region` maps to the current palette's `palette.regions?.[id] ?? palette.ink`. Dots without a region color keep the original highlight or ink color. Terminal text outputs characters only.

| `Marks.kind` | Fields and units |
| --- | --- |
| `dots` | Cell counts `cols, rows`, mark count `n`. `x, y, r, a: Float32Array`, `hl, region: Uint8Array`. `x, y` in cells, `r` the radius, `hl` a highlight flag |
| `squares` | Cell counts `cols, rows`, mark count `n`. `x, y, size, a: Float32Array`, `region: Uint8Array`. `x, y` are centers in cells, `size` the side length |
| `glyphs` | Character cells `cols, rows`, `cellAspect: number` fixed at `0.5`, `font: 'mono'`. `chars: string[]`, `a: Float32Array` and `region, bold: Uint8Array` each have `cols*rows` entries, row-major. Spaces are blank; a non-zero `bold` means bold |

| `skin.kind` | Sampling and drawing |
| --- | --- |
| `dots` | Radius is `ink × 0.5 × dotScale`, opacity `ink^alphaCurve × assembly progress`; cells below the threshold may draw texture. `dots(scene, frame): DotList` provides the original positions, radii, highlights and opacities |
| `squares` | Repeats an 8 × 8 Bayer matrix over the cells. A square is drawn when ink reaches `skin.thr` and exceeds `(rank + 0.5)/64`. Every square has side `0.78 × dotScale`; positions and opacity follow assembly |
| `ascii` | Returns `glyphs`. Columns equal the recipe's columns, rows are `round(grid.rows/2)`. Ink is the mean of two vertically adjacent cells, with a last odd row sampled alone. Below `skin.thr` is a space; otherwise the character at `floor(ink × ramp length)`, capped at the last. The region comes from the inkier cell, the upper one on a tie |
| `ascii-outline` | Uses `sampleSub` for 2 × 3 zones per character cell. An outline is drawn where the mask crosses 0.5 inside the cell; when the boundary falls exactly between cells, on the masked side. A line is also drawn where the ink range inside the cell is ≥ `0.32 × (1 + mean ink of the six zones)`. Both kinds of edge pick the line character nearest in squared distance to the six zone values; other cells use the `ascii` ramp |
| `microdot` | Uses `sampleSub` for 2 × 4 sub-pixels per cell. A dot lights when it reaches `skin.thr` and exceeds the 4 × 4 Bayer threshold `(rank + 0.5)/16`. Dots combine in braille bit order into U+2800–U+28FF, with U+2800 as blank; the region comes from the inkiest lit dot |
| `text` | Same character grid as `ascii`. Fills `skin.text` in reading order into cells with ink above zero that reach `skin.thr`. Opacity is `ink^alphaCurve × assembly progress`; cells with ink ≥ 0.65 are bold |

### Outline glyph table

Edges choose from the line characters below; on equal distance, the earlier character in the given table wins.

```text
/\|-_()',.`^<>[]{}!:;~=+"
```

The core entry point exports `GlyphTable` and `defaultGlyphTable`. `chars` lists the font's characters by code point, and `zones` holds six ink values from 0 to 1 for each character in the same order: top left, top right, middle left, middle right, bottom left, bottom right. A web page can measure its own font and pass its own table, which must contain at least one line character. Without one, the repository's JetBrains Mono Regular table is used.

```ts
type GlyphTable = { font: string; chars: string; zones: Float32Array | number[] };
const outline = marks(scene, t, { glyphTable: pageFontTable });
```

`node scripts/build-glyphs.mjs` draws each of ASCII 32–126 on a transparent 36 × 72 pixel canvas with resvg-wasm, records the mean alpha of each zone to six decimal places, and writes `src/core/glyphs/jetbrains-mono.json`. Pass a single file path to write the same result elsewhere.

### What each format supports

| Recipe and style | SVG | PNG | TXT | Standalone HTML, `.js` component |
| --- | --- | --- | --- | --- |
| Any source + `dots` | Arc paths | Yes | `--text braille\|ascii` | Yes |
| Any source + `squares` | `<rect>` | Yes | `--text braille\|ascii` | Yes |
| Any source + `ascii`, `ascii-outline` | `<text>` | Yes | The chosen characters | Yes |
| Any source + `microdot` | Shared small `<circle>` dots | Yes | Braille characters | Yes |
| Any source + `text` | ASCII fill only | ASCII fill only | Chinese and other Unicode code points | Chinese and other Unicode code points |

"Any source" means images, titles and generated sources, including expressions. When the `text` style is filled with non-ASCII text, SVG and PNG export fail with the same one-line error and leave any existing output file untouched:

```text
non-ASCII fill text: SVG/PNG export comes in a later version; use .txt, .html or .js
```

When `detail` or `edge` is above zero, the frame's `V` is first averaged with radius 2 horizontally and then vertically, giving a 5 × 5 blur `blur`; at the borders the mean covers only the cells present. For each cell with `V > 0.003`, let `g = min(1, hypot(GX, GY) × 0.5)` and update ink to `clamp(V + detail × (V − blur) + edge × g², 0, 1)`. With both at zero, ink is returned unchanged.

`toSVG` defaults to 6 pixels per cell with a background; `background: false` exports a transparent one. `dots` radii are at least 0.35 pixels, arc coordinates keep one decimal, and circles with the same color and opacity step share one path, at most 28 per theme with plain ink and highlight colors. Character SVGs group `<text>` by 14 opacity steps and weight, position each character explicitly, and apply region colors with `<tspan>` inside one element. Braille's eight dot positions are drawn as circles, with dot shapes shared by both themes.

SVG declares `font-family="'JetBrains Mono', monospace"` and leaves the font to the viewer. PNG and title rasterization pass the bundled Regular and Bold TTFs to resvg-wasm's `fontBuffers` with `loadSystemFonts: false`. The standalone CLI reads both files from `skill/bin/`, with the license in `OFL.txt` beside them. The repository's font is JetBrains Mono v2.304 under the SIL Open Font License 1.1 ([release page](https://github.com/JetBrains/JetBrainsMono/releases/tag/v2.304)).

`render --transparent` drops both the background and the texture dots, exporting only the foreground. SVG and PNG support it. HTML and TXT accept the recipe's appearance switches, but fail when given `--transparent`, `--size` or `--fit`.

`render --size 512x512` sets the SVG or PNG canvas width and height, both positive integer pixels. `--fit contain` is the default: each cell takes `min(width/cols, height/rows)` pixels and the art is centered with margins. `--fit cover` takes the larger of the two, centers the art and crops what overflows. The background covers the whole canvas. `--fit` requires `--size`, and `--size` cannot be combined with `--cell-px`. Both forms of `toSVG` accept `{ size: { width, height }, fit }`, and the dark and paper layers of an adaptive SVG share one canvas.

`toSVG(recipe, t, opts?)` uses the recipe's theme or `opts.theme`. With `auto`, both themes are sampled at the same moment and written as separate layers; browsers show the one matching `prefers-color-scheme`, and the dark one when media queries are unsupported. The CLI's `--theme auto` exports PNG as a dark still frame.

For a single-theme preview, pass the result of `marks(scene, t, opts)` or `dots(scene, frame)` straight to `toSVG(scene, list, opts?)`. In this form `opts.theme` may be omitted; if given, it must equal `scene.theme`. A web page can call `createScene` when its theme changes and reuse that scene in its animation loop.

```ts
const scene = createScene(recipe, { theme: 'paper' });
const t = stillTime(recipe);
const paper = toSVG(scene, dots(scene, sample(scene, t)));
const adaptive = toSVG(recipe, t, { theme: 'auto' });
```

### Export columns

`resampleRecipe(recipe, cols)` takes a positive integer column count. New rows are the old rows times the ratio of new to old columns, rounded, at least 1. Images average `lum`, `mask` and `hl` by pixel coverage and round to bytes, while `region` keeps the nearest original number. Asking an image for more columns than it has is an error. Generated recipes only update `grid` and can grow or shrink. All other fields are kept, and with an unchanged column count the original recipe can be reused as is.

`inkshoal render --cols N` works for SVG, PNG, HTML and TXT; `--cols 72 --theme auto`, for example, makes a two-theme SVG suited to a README. To sample an image at a higher resolution, `ingest` the original again.

When `<inkshoal-art>` has no `cols` or has `cols="auto"`, character styles (`ascii`, `ascii-outline`, `microdot`, `text`) take `max(1, round(width / 7))` columns from the container's CSS width, so a 300 px card gets 43; while the recipe animates, this automatic count stops at 80. `dots` and `squares` keep the recipe's columns. `cols="32"` fixes 32 columns. In both modes images are capped at the recipe's original columns and resampled from the original field each time; generated sources are evaluated on the target grid. The host's aspect ratio comes from the original grid, and characters keep their `cellAspect`. See [component.md](component.md).

The component coalesces size notifications within 100 ms and computes from the latest width, rebuilding the grid when the effective column count changes. A standalone HTML page draws at the exported recipe's columns.

### Terminal text

`toText(scene, frame, {mode})` returns a multi-line string, each line exactly `scene.cols` code points, separated by `\n`, with trailing blanks kept. `glyphs` styles output `chars` row by row. For `dots` and `squares`, `--text braille|ascii` picks the conversion, `braille` by default. Each U+2800–U+28FF character covers 2 × 4 samples of the frame's toned ink field `Tf`. This mode applies the same enhancement formula on the field's sample grid, dithers with a 4 × 4 ordered Bayer matrix, and outputs `ceil(fh / 4)` lines; dots below the last full group of four rows stay blank.

`--text ascii` takes ink from the sampled frame's `V` and represents each cell with one ASCII character on a brightness ramp. Pairs of rows are averaged, with a remaining single row sampled alone, giving `ceil(rows / 2)` lines to offset the roughly 1:2 aspect of terminal characters. Both modes use the selected scene's tone, so `--theme paper` follows the recipe's `palette.paper.invert`. TXT treats `auto` as dark.

### Standalone HTML

`render -o page.html` embeds a recipe of any source and style in a single-file page that opens offline. `--title` sets the page title, defaulting to `source.name` and falling back to `inkshoal` when empty. The title is HTML-escaped, and the recipe is embedded as JSON in `id="inkshoal-recipe"` with `<` encoded as `<`. `--theme` sets the embedded recipe's default theme.

With the web sources present, `pnpm build` inlines the program into `dist/web-template.html`, which the CLI reads from beside itself. Without the template, HTML export says to run `pnpm build` first.
