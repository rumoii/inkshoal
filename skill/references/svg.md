# Drawing SVG sources and local motion

When all you have is a sentence and the user wants an object, character, icon or creature, draw an SVG first and then `ingest` it. Never hand-write characters or dots as the result; hand-placed cells always come out crooked.

## Rules for the SVG

Ink density comes from the source's **brightness**: the brighter a spot, the more ink. By default SVG keeps this on the paper theme too (`--paper-ink keep`), so an icon's body stays whole on both themes and black parts (eyes, keyholes) are holes on both. For a photo-like look, where darker parts carry more ink on paper and black eyes are inked, add `--paper-ink invert` to `ingest`.

- **No background; leave it transparent.** The subject is cut out by transparency, which is what keeps black parts inside it (eyes, keyholes). Do not add a full-size `<rect>`.
- **Draw the body in grays and show volume with gradients**, such as `#5a5a5a` on the shaded side and `#f2f2f2` on the lit side. Keep the brightest value for the part you most want to stand out. Icons may be flat white, with cut-outs in black.
- **Keep the silhouette clear**: the subject fills 60–80% of the canvas with a margin all around. Details smaller than 1/40 of the canvas are lost at 120 columns.
- For key points such as eyes, use a dark dot plus a white highlight dot.
- No lettering and no thin outlines; only areas and brightness become ink. For words, use the `text` command.
- Columns: portraits and detailed images 120–140; logos, icons and simple silhouettes 40–100.

## Local motion (only when the user asks)

Write a JSON file and merge it with `--motion <file>` when you `ingest`. Coordinates are fractions from 0 to 1, with the origin at the top left.

```json
{
  "sway": [{ "amp": 1, "cx": 0.5, "r0": 0.17, "r1": 0.33, "v0": 0.25, "v1": 0.8 }],
  "drip": [{ "u": 0.39, "v": 0.47, "len": 0.19, "rate": 0.4 }]
}
```

- `sway`: a band that swings left and right, for veils, hair and fins. The part where `|u - cx|` lies between `r0` and `r1` and `v` lies between `v0` and `v1` sways.
- `drip`: a highlight dripping down from `(u, v)`, for tears and water drops; `len` is how far it falls.
