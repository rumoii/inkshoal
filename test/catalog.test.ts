import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { svgToPNG, svgToRGBA, titleToRGBA } from '../src/cli/raster';
import { buildField, createScene, defaultGlyphTable, dots, marks, parseRecipe, sample, sampleSub, toSVG, toText,
  type GenType, type GlyphTable, type SkinKind } from '../src/core';
import { defaultTones, styles } from '../src/core/presets';
import { pattern } from './pattern';

const kinds = Object.keys(styles) as SkinKind[];
const sources: GenType[] = ['wave', 'expr', 'helix', 'rain', 'sphere', 'torus', 'loader'];
const lineChars = "/\\|-_()',.`^<>[]{}!:;~=+\"";

function gen(type: GenType, channels = {}, cols = 24, rows = 12) {
  const { field, ...base } = pattern(cols, rows);
  return parseRecipe({ ...base, texture: { on: false }, tone: { black: 0, white: 1, gamma: 1 },
    source: { gen: { type, ...(type === 'expr' ? { lum: '.15+.8*x' } : {}), ...channels } } });
}

async function sourceRecipe(source: GenType | 'image' | 'title') {
  if (source === 'title') {
    const field = buildField(await titleToRGBA('AB', 'bold'), { cols: 24 });
    return parseRecipe({ ...pattern(24, field.h / 2), field });
  }
  return source === 'image' ? parseRecipe(pattern(24, 12)) : gen(source);
}

it.each([...sources, 'image', 'title'] as const)('paints foreground pixels in six transparent PNG styles for %s', async source => {
  const base = await sourceRecipe(source);
  const size = { width: 120, height: 60 };
  const blank = Buffer.from(await svgToPNG('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"/>'));
  for (const kind of kinds) {
    const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind }, texture: { on: false } });
    const scene = createScene(recipe), txt = toText(scene, sample(scene, 3));
    expect(txt, kind).toMatch(/[^\s\u2800]/u);
    expect(txt.split('\n').every(line => Array.from(line).length === recipe.grid.cols), kind).toBe(true);
    const svg = toSVG(recipe, 3, { size, fit: 'contain', background: false });
    const png = Buffer.from(await svgToPNG(svg));
    expect([...png.subarray(0, 8)], kind).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], kind).toEqual([120, 60]);
    expect(png.equals(blank), kind).toBe(false);
  }
});

it.each([
  ['helix', { turns: 1 }], ['rain', { lanes: 4 }], ['sphere', { radius: .35 }],
  ['torus', { tube: .1 }], ['loader', { radius: .35 }],
] as const)('animates and accepts parameter overrides for %s', (kind, params) => {
  const scene = createScene(gen(kind)), initial = sample(scene, 0).V;
  expect(sample(scene, .8).V).not.toEqual(initial);
  expect(sample(scene, 0).V).toEqual(initial);
  expect(sample(createScene(gen(kind, { params })), 0).V).not.toEqual(initial);
});

it('distinguishes both helix strands and the rungs at inked field pixels', () => {
  const { Tf, Rf } = createScene(gen('helix', {}, 80, 40));
  expect(new Set(Rf.filter((_, i) => Tf[i] > .1))).toEqual(new Set([1, 2, 3]));
});

it('moves rain heads downward at different column phases and fades their trailing pixels', () => {
  const scene = createScene(gen('rain', { params: { lanes: 3, trail: .5 } }, 24, 60));
  function profile(lane: number, t: number) {
    const { Tf } = scene.fieldAt(t), x = Math.floor((lane + .5) * scene.fw / 3);
    const ink = Array.from({ length: scene.fh }, (_, y) => Tf[y * scene.fw + x]);
    return { ink, head: ink.indexOf(Math.max(...ink)) };
  }
  const heads = new Set<number>();
  for (let lane = 0; lane < 3; lane++) {
    const { ink, head } = profile(lane, 0), h = scene.fh;
    heads.add(head);
    expect(ink[head]).toBeGreaterThan(ink[(head - 5 + h) % h]);
    expect(ink[(head - 5 + h) % h]).toBeGreaterThan(ink[(head - 20 + h) % h]);
    expect(ink[(head + 2) % h]).toBe(0);
    const movement = (profile(lane, .25).head - head + h) % h;
    expect(movement).toBeGreaterThan(0);
    expect(movement).toBeLessThan(h / 4);
  }
  expect(heads.size).toBe(3);
});

it('matches only line characters at contours, uses the ramp inside and accepts page-font zones', () => {
  // First cell straddles a vertical step, second cell is solid.
  const base = gen('expr', { lum: 'x>.25', mask: '1' }, 2, 2);
  const scene = createScene(parseRecipe({ ...base, skin: { ...base.skin, kind: 'ascii-outline', ramp: ' @' } }));
  const custom = (preferred: string): GlyphTable => ({
    font: 'page font', chars: '@|/', zones: Float32Array.from([...('@|/')].flatMap(c =>
      c === preferred || c === '@' ? [0, 1, 0, 1, 0, 1] : [1, 0, 1, 0, 1, 0])),
  });
  for (const symbol of ['|', '/']) {
    const result = marks(scene, 0, { glyphTable: custom(symbol) });
    expect(result.kind === 'glyphs' && result.chars).toEqual([symbol, '@']);
  }
  const result = marks(scene, 0);
  expect(result.kind === 'glyphs' && lineChars.includes(result.chars[0])).toBe(true);
  // Equal low ink on both sides of a mask edge still selects a line.
  const masked = gen('expr', { lum: '.025', mask: 'x>.25' }, 2, 2);
  const border = marks(createScene(parseRecipe({ ...masked, skin: { ...scene.recipe.skin, thr: .001 } })), 0);
  expect(border.kind === 'glyphs' && lineChars.includes(border.chars[0])).toBe(true);
});

const outlineRamp = ' ABCDEFGHI'; // Disjoint from all line candidates.

it.each([['x>=.5', [2, 6]], ['y>=.5', [4, 5, 6, 7]]] as const)(
  'keeps a low-ink mask boundary on the covered side of a character seam (%s)', (mask, expected) => {
    const base = gen('expr', { lum: '.025', mask }, 4, 4);
    const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'ascii-outline', ramp: outlineRamp } });
    const glyphs = marks(createScene(recipe), 0);
    if (glyphs.kind !== 'glyphs') throw new Error('expected glyphs');
    expect(glyphs.chars.flatMap((c, i) => lineChars.includes(c) ? [i] : [])).toEqual(expected);
  });

it.each([30, 43, 100])('uses only ramp characters two cells inside a lit sphere at %i columns', cols => {
  const base = gen('sphere', {}, cols, Math.round(cols / 2));
  const recipe = parseRecipe({ ...base, tone: defaultTones.sphere, skin: { ...base.skin, kind: 'ascii-outline', ramp: outlineRamp } });
  for (const theme of ['dark', 'paper'] as const) {
    const scene = createScene(recipe, { theme });
    for (const t of [0, 1.25, 3.5]) {
      const glyphs = marks(scene, t);
      if (glyphs.kind !== 'glyphs') throw new Error('expected glyphs');
      const { mask } = sampleSub(scene, t, cols, glyphs.rows, 1, 1, true);
      const inside: string[] = [];
      for (let y = 2; y < glyphs.rows - 2; y++) {
        for (let x = 2; x < cols - 2; x++) {
          const i = y * cols + x;
          // A convex disk contains the whole two-cell diamond if it contains all four tips.
          if ([i - 2, i + 2, i - 2 * cols, i + 2 * cols].every(k => mask[k] >= .5)) inside.push(glyphs.chars[i]);
        }
      }
      expect(inside.length).toBeGreaterThan(10);
      expect(inside.filter(c => !outlineRamp.includes(c)), theme + ' at ' + t).toEqual([]);
    }
  }
});

it.each([43, 100])('draws lines at both outer rims and both sides of the torus hole at %i columns', cols => {
  const base = gen('torus', {}, cols, Math.round(cols / 2));
  const recipe = parseRecipe({ ...base, tone: defaultTones.torus, skin: { ...base.skin, kind: 'ascii-outline', ramp: outlineRamp } });
  for (const theme of ['dark', 'paper'] as const) {
    const scene = createScene(recipe, { theme }), glyphs = marks(scene, 0);
    if (glyphs.kind !== 'glyphs') throw new Error('expected glyphs');
    const { mask } = sampleSub(scene, 0, cols, glyphs.rows, 1, 1, true);
    const middle = Math.floor(glyphs.rows / 2) * cols, crossings: string[] = [];
    for (let x = 1; x < cols; x++) {
      const i = middle + x;
      if ((mask[i - 1] >= .5) !== (mask[i] >= .5)) crossings.push(glyphs.chars[i - 1] + glyphs.chars[i]);
    }
    expect(crossings).toHaveLength(4);
    for (const pair of crossings) expect([...pair].some(c => lineChars.includes(c)), pair).toBe(true);
    expect(glyphs.chars[middle + Math.floor(cols / 2)]).toBe(' ');
  }
});

it('measures all 95 glyphs in six zones and reproduces the checked-in table byte for byte', () => {
  expect(defaultGlyphTable.chars).toBe(Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''));
  expect(defaultGlyphTable.zones).toHaveLength(95 * 6);
  expect(defaultGlyphTable.zones.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(defaultGlyphTable.zones.every(n => n >= 0 && n <= 1)).toBe(true);
  expect(Math.max(...defaultGlyphTable.zones)).toBeGreaterThan(.1);
  const dir = mkdtempSync(join(tmpdir(), 'inkshoal-glyphs-')), output = join(dir, 'table.json');
  try {
    execFileSync(process.execPath, ['scripts/build-glyphs.mjs', output]);
    expect(readFileSync(output)).toEqual(readFileSync('src/core/glyphs/jetbrains-mono.json'));
  } finally {
    if (existsSync(output)) unlinkSync(output);
    rmdirSync(dir);
  }
});

it('rejects incomplete or non-finite page-font zones before selecting an outline glyph', () => {
  const base = gen('expr'), scene = createScene(parseRecipe({ ...base, skin: { ...base.skin, kind: 'ascii-outline' } }));
  for (const zones of [new Array<number>(6), [0, 1, 0], [0, 0, 0, 1, Infinity, 0]]) {
    expect(() => marks(scene, 0, { glyphTable: { font: 'page', chars: '/', zones } })).toThrow('glyphTable.zones');
  }
  expect(() => marks(scene, 0, { glyphTable: { font: 'page', chars: '@', zones: [0, 1, 0, 1, 0, 1] } }))
    .toThrow('glyphTable.chars');
});

it('dithers exactly half a Bayer tile at half ink and preserves the legacy text modes for squares', () => {
  const base = gen('expr', { lum: '.5' }, 8, 8);
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'squares' } }), scene = createScene(recipe);
  const out = marks(scene, 0);
  expect(out.kind === 'squares' && [out.n, new Set(out.size).size]).toEqual([32, 1]);
  const legacy = createScene(base);
  for (const mode of ['braille', 'ascii'] as const) {
    expect(toText(scene, sample(scene, 0), { mode })).toBe(toText(legacy, sample(legacy, 0), { mode }));
  }
});

it('maps a single subpixel to the same braille bit and SVG circle in every position', async () => {
  for (const [i, bit] of [1, 8, 2, 16, 4, 32, 64, 128].entries()) {
    const base = gen('expr', { lum: 'floor(2*x)+2*floor(4*y)==' + i }, 1, 2);
    const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'microdot' } }), scene = createScene(recipe);
    expect(toText(scene, sample(scene, 0))).toBe(String.fromCharCode(0x2800 + bit));
    const svg = toSVG(recipe, 0, { background: false });
    expect(svg.match(/<circle /g)).toHaveLength(1);
    expect(svg).not.toContain('<text');
    const image = await svgToRGBA(svg);
    const centers = Array.from({ length: 8 }, (_, j) => {
      const x = (j % 2 + .5) * image.w / 2, y = ((j >> 1) + .5) * image.h / 4;
      return image.data[(y * image.w + x) * 4 + 3] > 128;
    });
    expect(centers).toEqual(Array.from({ length: 8 }, (_, j) => j === i));
  }
});

it('fills only inked cells in reading order, with opacity, bold and XML escaping', () => {
  const base = gen('expr', { lum: 'x<.25?0:(x<.5?.3:1)', region: '2' }, 4, 4);
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'text', text: '<&Z' } });
  const scene = createScene(recipe), result = marks(scene, 0);
  if (result.kind !== 'glyphs') throw new Error('expected glyphs');
  expect(result.chars.join('')).toBe(' <&Z <&Z');
  expect(result.a[1]).toBeGreaterThan(0);
  expect(result.a[1]).toBeLessThan(result.a[2]);
  expect([...result.bold.slice(0, 4)]).toEqual([0, 0, 1, 1]);
  expect(result.region[1]).toBe(2);
  const svg = toSVG(recipe, 0);
  expect(svg).toContain('&lt;');
  expect(svg).toContain('&amp;');
});

it.each(['ascii', 'ascii-outline', 'text'] as const)('buckets a 100×50 character adaptive %s SVG below 400 KB', kind => {
  const base = gen('expr', { lum: '.1+.8*noise(px*8,py*8)', region: '1+(x>.5)' }, 100, 100);
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind }, theme: 'auto' });
  const svg = toSVG(recipe, .4, { background: false });
  expect(svg).toContain("'JetBrains Mono', monospace");
  expect(svg).toContain('inkshoal-paper');
  expect(svg.match(/<text[ >]/g)!.length).toBeLessThan(500);
  expect(Buffer.byteLength(svg)).toBeLessThan(400_000);
});

it('keeps all 256 region colors within the size limit even with mixed weights and opacity', () => {
  const base = gen('expr', { lum: 'hash(floor(100*x)+floor(50*y)*100)*.95+.04',
    region: '255*hash(floor(100*x)+floor(50*y)*100+13)' }, 100, 100);
  const regions = Array.from({ length: 256 }, (_, i) => '#' + (i * 257 + 0x9911).toString(16).padStart(6, '0'));
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'text' }, palette: {
    dark: { ...base.palette.dark, regions }, paper: { ...base.palette.paper, regions },
  } });
  const svg = toSVG(recipe, 0, { theme: 'auto', background: false });
  expect(Buffer.byteLength(svg)).toBeLessThan(400_000);
});

it('paints the correct color at each absolute glyph position across shared text runs', async () => {
  const base = gen('expr', { lum: '1', region: '1+mod(floor(4*x),2)' }, 4, 2);
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'text', text: 'M' },
    palette: { ...base.palette, dark: { ...base.palette.dark, regions: ['#000000', '#ff0000', '#0000ff'] } } });
  const svg = toSVG(recipe, 0, { background: false });
  const image = await svgToRGBA(svg, { font: { fontBuffers: [readFileSync('assets/fonts/JetBrainsMono-Bold.ttf')] } });
  for (let col = 0; col < 4; col++) {
    let painted = 0, wrong = 0;
    for (let y = 0; y < image.h; y++) {
      for (let x = col * image.w / 4; x < (col + 1) * image.w / 4; x++) {
        const at = (y * image.w + x) * 4;
        if (image.data[at + 3] < 128) continue;
        painted++;
        if (image.data[at + (col % 2 ? 2 : 0)] < 250) wrong++;
      }
    }
    expect(painted).toBeGreaterThan(0);
    expect(wrong).toBe(0);
  }
});

it('reuses font-independent circles in a dense 100×50 character adaptive microdot SVG', () => {
  const base = gen('expr', { lum: '.2+.8*noise(px*8,py*8)' }, 100, 100);
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind: 'microdot' },
    palette: { ...base.palette, paper: { ...base.palette.paper, invert: false } } });
  const svg = toSVG(recipe, .4, { theme: 'auto' });
  expect(svg).toContain('<circle ');
  expect(Buffer.byteLength(svg)).toBeLessThan(400_000);
});

it.each(Object.keys(styles))('honors region colors on both themes in %s', kind => {
  const base = gen('expr', { lum: '.6', region: '2' });
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind }, palette: {
    dark: { ...base.palette.dark, regions: ['#000000', '#000000', '#123456'] },
    paper: { ...base.palette.paper, regions: ['#000000', '#000000', '#654321'] },
  } });
  const svg = toSVG(recipe, 0, { theme: 'auto', size: { width: 90, height: 70 }, fit: 'cover', background: false });
  expect(svg).toContain('#123456');
  expect(svg).toContain('#654321');
  expect(svg).toContain('overflow="hidden"');
  if (kind === 'dots') {
    const scene = createScene(recipe);
    expect(toSVG(scene, dots(scene, sample(scene, 0)))).toContain('#123456');
  }
});

it('turns the built-in sphere surface under a light that stays at the upper left', () => {
  const recipe = gen('sphere', { speed: 1 }, 48, 48);
  const scene = createScene(recipe);
  const quadrants = (t: number) => {
    const { V } = sample(scene, t), n = scene.cols, half = n / 2;
    let upperLeft = 0, lowerRight = 0;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (r < half && c < half) upperLeft += V[r * n + c];
      if (r >= half && c >= half) lowerRight += V[r * n + c];
    }
    return { upperLeft, lowerRight, V: Array.from(V) };
  };
  const frames = [0, 1.3, 2.6, 3.9].map(quadrants);
  // The lit side never swings away: a turning light would darken the upper left every half turn.
  for (const frame of frames) expect(frame.upperLeft).toBeGreaterThan(1.3 * frame.lowerRight);
  // The surface itself moves, so consecutive frames differ.
  for (let i = 1; i < frames.length; i++) expect(frames[i].V).not.toEqual(frames[i - 1].V);
});
