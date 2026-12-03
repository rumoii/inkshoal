import { sample } from '../frame';
import type { Recipe, SceneTheme, Theme } from '../recipe';
import { createScene, type Scene } from '../scene';
import { dots, type DotList } from '../skins/dots';

export type SVGOptions<T extends Theme = Theme> = { theme?: T; cellPx?: number; background?: boolean };
const LEVELS = 14;

function dotLayer(scene: Scene, list: DotList, cell: number, background: boolean): string {
  const palette = scene.recipe.palette[scene.theme], lines: string[] = [];
  if (background) lines.push(`<rect width="100%" height="100%" fill="${palette.bg}"/>`);

  const buckets = Array.from({ length: LEVELS * 2 }, (): string[] => []);
  for (let i = 0; i < list.n; i++) {
    const level = Math.min(LEVELS - 1, Math.floor(list.a[i] * LEVELS));
    const path = buckets[level * 2 + list.hl[i]];
    // Quantize a single radius so both half-circles meet after rounding.
    const radius10 = Math.round(Math.max(0.35, list.r[i] * cell) * 10);
    const radius = radius10 / 10, diameter = radius10 / 5;
    const x = (Math.round(list.x[i] * cell * 10) + radius10) / 10;
    const y = Math.round(list.y[i] * cell * 10) / 10;
    path.push(`M${x} ${y}a${radius} ${radius} 0 1 0-${diameter} 0a${radius} ${radius} 0 1 0 ${diameter} 0z`);
  }
  for (let k = 0; k < buckets.length; k++) {
    if (buckets[k].length === 0) continue;
    const opacity = ((Math.floor(k / 2) + 0.5) / LEVELS).toFixed(4);
    lines.push(`<path fill="${k % 2 ? palette.hl : palette.ink}" fill-opacity="${opacity}" d="${buckets[k].join('')}"/>`);
  }
  return lines.join('\n');
}

const mediaStyle = '<style>\n'
  + '@media (prefers-color-scheme: dark){.inkshoal-dark{display:inline}.inkshoal-paper{display:none}}\n'
  + '@media (prefers-color-scheme: light){.inkshoal-dark{display:none}.inkshoal-paper{display:inline}}\n'
  + '</style>';

export function toSVG(recipe: Recipe, t: number, opts?: SVGOptions): string;
export function toSVG(scene: Scene, list: DotList, opts?: SVGOptions<SceneTheme>): string;
export function toSVG(input: Recipe | Scene, timeOrDots: number | DotList, opts: SVGOptions = {}): string {
  const cell = opts.cellPx ?? 6, background = opts.background !== false;
  if (!Number.isFinite(cell) || cell <= 0) throw new RangeError('cellPx: expected positive pixels per cell');
  let body: string;
  if ('inkshoal' in input) {
    if (typeof timeOrDots !== 'number') throw new TypeError('toSVG(recipe, t) requires a time in seconds');
    const layer = (theme: SceneTheme) => {
      const scene = createScene(input, { theme });
      return dotLayer(scene, dots(scene, sample(scene, timeOrDots)), cell, background);
    };
    const theme = opts.theme ?? input.theme;
    body = theme === 'auto' ? [
      mediaStyle,
      '<g class="inkshoal-dark">', layer('dark'), '</g>',
      '<g class="inkshoal-paper" display="none">', layer('paper'), '</g>',
    ].join('\n') : layer(theme);
  } else {
    if (typeof timeOrDots === 'number') throw new TypeError('toSVG(scene, dots) requires sampled dots');
    if (opts.theme !== undefined && opts.theme !== input.theme) {
      throw new RangeError('theme: use toSVG(recipe, t, opts) to sample a different theme');
    }
    body = dotLayer(input, timeOrDots, cell, background);
  }
  const { cols, rows } = 'inkshoal' in input ? input.grid : input;
  const width = cols * cell, height = rows * cell;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${body}\n</svg>`;
}
