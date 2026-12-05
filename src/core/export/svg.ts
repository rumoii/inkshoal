import { checkExport, marks, type GlyphMarks, type Marks, type SquareMarks } from '../marks';
import { fits, selectWord } from '../presets';
import type { Colors, Recipe, SceneTheme, Theme } from '../recipe';
import { createScene, type Scene } from '../scene';
import { brailleBits } from '../skins/dither';
import { regionsForDots, type DotList } from '../skins/dots';

export type SVGOptions<T extends Theme = Theme> = {
  theme?: T; cellPx?: number; background?: boolean;
  size?: { width: number; height: number }; fit?: keyof typeof fits;
};
const LEVELS = 14;

export function escapeXML(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function layout({ cols, rows }: Recipe['grid'], opts: SVGOptions) {
  if (opts.size === undefined) {
    if (opts.fit !== undefined) throw new RangeError('--fit: supply --size WIDTHxHEIGHT');
    const cell = opts.cellPx ?? 6;
    if (!Number.isFinite(cell) || cell <= 0) throw new RangeError('--cell-px (cellPx): expected positive pixels per cell');
    return { cell, width: cols * cell, height: rows * cell, dx: 0, dy: 0 };
  }
  if (opts.cellPx !== undefined) throw new RangeError('--size / --cell-px: choose one');
  const { width, height } = opts.size;
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new RangeError('--size: use positive integer pixels, for example 512x512');
  }
  const fit = selectWord(fits, opts.fit ?? 'contain', '--fit');
  const cell = (fit === 'cover' ? Math.max : Math.min)(width / cols, height / rows);
  return { cell, width, height, dx: (width - cols * cell) / 2, dy: (height - rows * cell) / 2 };
}

type Canvas = ReturnType<typeof layout>;

function opacityLevel(alpha: number) {
  return Math.min(LEVELS - 1, Math.floor(alpha * LEVELS));
}

function opacity(level: number) {
  return ((level + .5) / LEVELS).toFixed(4);
}

function dotLayer(list: DotList, regions: Uint8Array | undefined, palette: Colors, { cell, dx, dy }: Canvas): string {
  const paints = [palette.ink, palette.hl, ...palette.regions ?? []], buckets = new Map<number, string[]>();
  for (let i = 0; i < list.n; i++) {
    const id = regions?.[i];
    const paint = id !== undefined && palette.regions?.[id] ? 2 + id : list.hl[i];
    const key = opacityLevel(list.a[i]) * paints.length + paint;
    let path = buckets.get(key);
    if (!path) buckets.set(key, path = []);
    // Quantize a single radius so both half-circles meet after rounding.
    const radius10 = Math.round(Math.max(0.35, list.r[i] * cell) * 10);
    const radius = radius10 / 10, diameter = radius10 / 5;
    const x = (Math.round((dx + list.x[i] * cell) * 10) + radius10) / 10;
    const y = Math.round((dy + list.y[i] * cell) * 10) / 10;
    path.push(`M${x} ${y}a${radius} ${radius} 0 1 0-${diameter} 0a${radius} ${radius} 0 1 0 ${diameter} 0z`);
  }
  const lines: string[] = [];
  for (const key of [...buckets.keys()].sort((a, b) => a - b)) {
    const alpha = opacity(Math.floor(key / paints.length));
    lines.push(`<path fill="${paints[key % paints.length]}" fill-opacity="${alpha}" d="${buckets.get(key)!.join('')}"/>`);
  }
  return lines.join('\n');
}

function coordinate(value: number) {
  return Number(value.toFixed(3));
}

function squareGroup(list: SquareMarks, indices: number[], canvas: Canvas) {
  return indices.map(i => {
    const side = list.size[i] * canvas.cell;
    const x = canvas.dx + list.x[i] * canvas.cell - side / 2;
    const y = canvas.dy + list.y[i] * canvas.cell - side / 2;
    return `<rect x="${coordinate(x)}" y="${coordinate(y)}" width="${coordinate(side)}" height="${coordinate(side)}"/>`;
  }).join('');
}

function brailleGroup(list: GlyphMarks, indices: number[], canvas: Canvas, height: number, tiles: Map<number, string>) {
  const unit = Math.min(canvas.cell / 2, height / 4);
  const dx = canvas.dx + (canvas.cell - 2 * unit) / 2, dy = canvas.dy + (height - 4 * unit) / 2;
  const uses = indices.map(i => {
    const bits = list.chars[i].charCodeAt(0) - 0x2800, id = 'ib' + bits.toString(36);
    if (!tiles.has(bits)) {
      const circles = brailleBits.map((bit, b) => bits & bit
        ? `<circle cx="${b % 2 + .5}" cy="${(b >> 1) + .5}" r=".38"/>` : '');
      tiles.set(bits, `<g id="${id}">${circles.join('')}</g>`);
    }
    const x = coordinate((i % list.cols) * canvas.cell / unit), y = coordinate(Math.floor(i / list.cols) * height / unit);
    return `<use href="#${id}" x="${x}" y="${y}"/>`;
  });
  return `<g transform="translate(${dx} ${dy}) scale(${unit})">${uses.join('')}</g>`;
}

function glyphLayer(list: GlyphMarks, palette: Colors, canvas: Canvas, height: number) {
  const buckets = new Map<number, Map<string, number[]>>();
  for (let i = 0; i < list.chars.length; i++) {
    if (list.a[i] <= 0 || list.chars[i] === ' ') continue;
    const key = 2 * opacityLevel(list.a[i]) + Number(!!list.bold[i]);
    let colors = buckets.get(key);
    if (!colors) buckets.set(key, colors = new Map());
    const color = palette.regions?.[list.region[i]] ?? palette.ink;
    let indices = colors.get(color);
    if (!indices) colors.set(color, indices = []);
    indices.push(i);
  }
  const size = Math.min(canvas.cell / .6, height / 1.2), lines: string[] = [];
  for (const [key, colors] of buckets) {
    const x: number[] = [], y: number[] = [], spans: string[] = [];
    for (const [color, indices] of colors) {
      const chars: string[] = [];
      for (const i of indices) {
        x.push(coordinate(canvas.dx + (i % list.cols + .5) * canvas.cell - .3 * size));
        y.push(coordinate(canvas.dy + (Math.floor(i / list.cols) + .5) * height + .34 * size));
        chars.push(list.chars[i]);
      }
      spans.push(`<tspan fill="${color}">${escapeXML(chars.join(''))}</tspan>`);
    }
    const weight = key % 2 ? ' font-weight="bold"' : '';
    lines.push(`<text font-family="'JetBrains Mono', monospace" font-size="${coordinate(size)}"${weight} `
      + `fill-opacity="${opacity(key >> 1)}" x="${x.join(' ')}" y="${y.join(' ')}" xml:space="preserve">${spans.join('')}</text>`);
  }
  return lines.join('\n');
}

function marksLayer(scene: Scene, list: Marks | DotList, canvas: Canvas, background: boolean, tiles: Map<number, string>) {
  const palette = scene.recipe.palette[scene.theme], lines: string[] = [];
  if (background) lines.push(`<rect width="100%" height="100%" fill="${palette.bg}"/>`);
  if (!('kind' in list) || list.kind === 'dots') {
    const regions = 'kind' in list ? list.region : regionsForDots(list);
    const paths = dotLayer(list, regions, palette, canvas);
    if (paths) lines.push(paths);
  } else if (list.kind === 'glyphs' && scene.recipe.skin.kind !== 'microdot') {
    lines.push(glyphLayer(list, palette, canvas, scene.rows * canvas.cell / list.rows));
  } else {
    const buckets = new Map<string, number[]>();
    for (let i = 0; i < list.a.length; i++) {
      if (list.a[i] <= 0 || (list.kind === 'glyphs' && list.chars[i] === '\u2800')) continue;
      const color = palette.regions?.[list.region[i]] ?? palette.ink;
      const paint = `fill="${color}" fill-opacity="${opacity(opacityLevel(list.a[i]))}"`;
      let cells = buckets.get(paint);
      if (!cells) buckets.set(paint, cells = []);
      cells.push(i);
    }
    const height = scene.rows * canvas.cell / list.rows;
    for (const [paint, cells] of buckets) {
      if (list.kind === 'squares') lines.push(`<g ${paint}>${squareGroup(list, cells, canvas)}</g>`);
      else lines.push(`<g ${paint}>${brailleGroup(list, cells, canvas, height, tiles)}</g>`);
    }
  }
  return lines.join('\n');
}

const mediaStyle = '<style>\n'
  + '@media (prefers-color-scheme: dark){.inkshoal-dark{display:inline}.inkshoal-paper{display:none}}\n'
  + '@media (prefers-color-scheme: light){.inkshoal-dark{display:none}.inkshoal-paper{display:inline}}\n'
  + '</style>';

export function toSVG(recipe: Recipe, t: number, opts?: SVGOptions): string;
export function toSVG(scene: Scene, list: DotList | Marks, opts?: SVGOptions<SceneTheme>): string;
export function toSVG(input: Recipe | Scene, frame: number | DotList | Marks, opts: SVGOptions = {}): string {
  checkExport('inkshoal' in input ? input : input.recipe, '.svg');
  const canvas = layout('inkshoal' in input ? input.grid : input, opts), background = opts.background !== false;
  const tiles = new Map<number, string>();
  let body: string;
  if ('inkshoal' in input) {
    if (typeof frame !== 'number') throw new TypeError('toSVG(recipe, t) requires a time in seconds');
    const layer = (theme: SceneTheme) => {
      const scene = createScene(input, { theme });
      return marksLayer(scene, marks(scene, frame), canvas, background, tiles);
    };
    const theme = opts.theme ?? input.theme;
    body = theme === 'auto' ? [
      mediaStyle,
      '<g class="inkshoal-dark">', layer('dark'), '</g>',
      '<g class="inkshoal-paper" display="none">', layer('paper'), '</g>',
    ].join('\n') : layer(theme);
  } else {
    if (typeof frame === 'number') throw new TypeError('toSVG(scene, marks) requires sampled marks');
    if (opts.theme !== undefined && opts.theme !== input.theme) {
      throw new RangeError('theme: use toSVG(recipe, t, opts) to sample a different theme');
    }
    body = marksLayer(input, frame, canvas, background, tiles);
  }
  if (tiles.size) body = `<defs>${[...tiles.values()].join('')}</defs>\n` + body;
  const { width, height } = canvas;
  const clip = opts.fit === 'cover' ? ' overflow="hidden"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"${clip}>\n${body}\n</svg>`;
}
