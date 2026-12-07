# `<inkshoal-art>` web component

`inkshoal render x.json -o wave.js` writes one self-contained JavaScript file: the component runtime (about 52 KB, about 22 KB gzipped) followed by the recipe it shows. It has no dependencies and works in plain HTML, React, Vue, Svelte or any other page.

```html
<script src="/wave.js"></script>
<inkshoal-art name="wave"></inkshoal-art>
```

The file name is the recipe name; set another with `render --name <name>` (lowercase letters, digits and hyphens, starting with a letter). Several files can share a page: the first one defines `<inkshoal-art>`, the rest only register their recipes.

## Attributes

| Attribute | Values | Effect |
| --- | --- | --- |
| `name` | a registered recipe name | Which recipe to show. Changing it swaps the art. |
| `cols` | a positive integer, or `auto` | Fixes the number of columns. Without it, character styles (`ascii`, `ascii-outline`, `microdot`, `text`) pick about one column per 7 CSS pixels of width, at most 80 while animating; `dots` and `squares` keep the recipe's columns. Image recipes never exceed the columns they were ingested at. |
| `theme` | `dark`, `paper`, `auto` | Overrides the recipe's theme. `auto` follows `prefers-color-scheme` and updates when it changes. |
| `paused` | present or absent | Stops time-based motion. Pointer interaction still works. |
| `interactive` | `false` | Turns pointer interaction off. |
| `label` | text | The accessible name. Without it, the recipe's source name, then the `name` attribute, is used. |

All attributes can change at any time.

## Styling

The element is `display: block; width: 100%` and, unless you give it a height, takes the art's aspect ratio. Size it like an image:

```css
inkshoal-art { max-width: 480px; }
.hero inkshoal-art { position: absolute; inset: 0; height: 100%; }
```

When you set both width and height, the art is scaled to fit inside the box and centered, with a 2% margin, like `object-fit: contain`; it is not cropped or stretched. For a background, create the recipe at the box's aspect ratio, for example `gen wave --size 1920x600` for a 1920 × 600 hero, so no extra space is left beyond the 2% margin.

| CSS variable | Default | Effect |
| --- | --- | --- |
| `--inkshoal-bg` | `transparent` | Background behind the art. The recipe's own background color is not painted, so the page shows through. |

Glyph styles draw with the system monospace font (`ui-monospace`, then JetBrains Mono if installed, Menlo, Consolas, `monospace`); nothing is downloaded.

## Behavior

- **Off screen or in a background tab**: no frames are drawn.
- **`prefers-reduced-motion: reduce`**: the art shows its still frame and pointer interaction is off.
- **Touch screens**: the page still scrolls and zooms when a finger lands on the art. A tap ripples when the finger lifts. Pointer effects follow the finger until a drag turns into a page scroll, which ends them and starts no ripple.
- **Resize**: columns are recomputed at most every 100 ms.
- **Accessibility**: the canvas has `role="img"` and the label above. For purely decorative art, hide it from assistive technology: `<inkshoal-art name="wave" aria-hidden="true">`.

## React and TypeScript

Put `wave.js` in `public/` and load it once, from `index.html` or the root layout. Then use the element like any other tag. With TypeScript, declare it once:

```ts
// inkshoal-art.d.ts
import type { DetailedHTMLProps, HTMLAttributes } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'inkshoal-art': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        name: string;
        cols?: number | 'auto';
        theme?: 'dark' | 'paper' | 'auto';
        paused?: boolean;
        interactive?: 'false';
        label?: string;
      };
    }
  }
}
```

In React, pass `paused` only when it should be on (`paused={isPaused || undefined}`), since the attribute counts as set whenever it is present.

Vue needs `compilerOptions.isCustomElement = tag => tag === 'inkshoal-art'` in its template compiler options.

## Deploying under a sub-path

The component loads nothing besides its own file, so only the `<script src>` has to be right. When the site is served from a sub-path, use a relative path or the framework's base URL, for example `<script src="./wave.js">` or `` `${import.meta.env.BASE_URL}wave.js` `` in Vite.

## Registering a recipe from code

A component file ends with `InkshoalArt.register("<name>", <recipe>)`. You can call the same function yourself with recipe JSON, for example to load recipes from your own bundle:

```js
InkshoalArt.register('wave', await (await fetch('/wave.recipe.json')).json());
```

`register` returns `false` and logs the reason when the recipe is invalid; elements using that name then show the error in place.

## Troubleshooting

| What you see | Cause |
| --- | --- |
| An empty box and the console warning `no recipe named "x" is registered` | The script for `x` was not loaded (wrong path, 404, not included in this page), or the `name` attribute is misspelled. The warning appears once per name after the page has loaded. |
| A red message inside the element | The recipe failed validation; the message names the field. Re-export it with the current CLI. |
| Art barely visible on a light page | The recipe uses the dark theme. Set `theme="paper"` or re-render with `--theme paper`. |
| Characters look coarse on a wide animated background | Animated character art is capped at 80 automatic columns to keep frames fast. Set `cols` to raise it at the cost of frame time. |

## Compatibility

- The component reads recipe format v1 (`"inkshoal": 1`, see [recipe-v1.md](recipe-v1.md)). Within 0.x, newer runtimes keep reading v1 recipes, and new recipe fields are optional.
- Attributes and the `register` function listed here are the public interface. Anything else on `InkshoalArt` is internal.
- Needs a browser with Custom Elements, Shadow DOM and Canvas 2D: current Chrome, Edge, Firefox and Safari.
