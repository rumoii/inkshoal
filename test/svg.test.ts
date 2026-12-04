import { expect, it } from 'vitest';
import { createScene, dots, parseRecipe, sample, stillTime, toSVG } from '../src/core';
import { svgToPNG, svgToRGBA } from '../src/cli/raster';
import { pattern } from './pattern';

const recipe = parseRecipe({ ...pattern(), texture: { on: false }, motion: { breath: { amp: 0 } } });
const scene = createScene(recipe), frame = sample(scene, stillTime(recipe)), list = dots(scene, frame);

it('snapshots a 12-column SVG, including the two semicircles and highlighted ink', async () => {
  const svg = toSVG(scene, list);
  expect(svg).toMatchSnapshot();
  expect(list.n).toBe(6);
  expect((svg.match(/a[\d.]+ /g) ?? []).length).toBe(2 * list.n);
  expect(list.hl).toContain(1);
  const png = Buffer.from(await svgToPNG(svg));
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([72, 48]);
});

it('includes both independently sampled geometries and selects them with media queries', () => {
  const t = 0.9, size = { cellPx: 3.5, background: false };
  const svg = toSVG(recipe, t, { ...size, theme: 'auto' });
  expect(toSVG({ ...recipe, theme: 'auto' }, t, size)).toBe(svg);
  expect(svg).toContain('viewBox="0 0 42 28"');
  expect(svg).toContain('@media (prefers-color-scheme: dark)');
  expect(svg).toContain('@media (prefers-color-scheme: light)');
  expect(svg).not.toContain('<rect');
  const groups = [...svg.matchAll(/<g\b[^>]*>([\s\S]*?)<\/g>/g)].map(match => match[1].trim());
  expect(groups).toHaveLength(2);
  for (const [i, theme] of (['dark', 'paper'] as const).entries()) {
    const themed = createScene(recipe, { theme });
    const single = toSVG(themed, dots(themed, sample(themed, t)), size);
    expect(groups[i]).toBe(single.split('\n').slice(1, -1).join('\n'));
    expect(toSVG(recipe, t, { ...size, theme })).toBe(single);
    expect((groups[i].match(/<path /g) ?? []).length).toBeLessThanOrEqual(28);
  }
  const paths = (s: string) => [...s.matchAll(/ d="([^"]+)"/g)].map(m => m[1]);
  expect(paths(groups[0])).not.toEqual(paths(groups[1]));
  expect(dots(scene, sample(scene, 0)).n).toBe(0);
});

it('requires a recipe and time when switching away from already sampled geometry', () => {
  expect(() => toSVG(scene, list, { theme: 'paper' })).toThrow('toSVG(recipe, t, opts)');
});

it.each([
  [60, 60, 'contain', 5, 0, 10], [60, 60, 'cover', 7.5, -15, 0],
  [120, 40, 'contain', 5, 30, 0], [120, 40, 'cover', 10, 0, -20],
] as const)('centers %ix%i %s with uniform cells', (width, height, fit, cell, dx, dy) => {
  const point = { n: 1, x: Float32Array.of(2), y: Float32Array.of(3), r: Float32Array.of(0.4),
    a: Float32Array.of(1), hl: Uint8Array.of(0) };
  const size = { width, height };
  const svg = toSVG(scene, point, { size, fit });
  expect(svg).toContain(`width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"`);
  expect(svg).toContain('<rect width="100%" height="100%"');
  const circle = svg.match(/d="M([-\d.]+) ([-\d.]+)a([\d.]+)/)!;
  const [x, y, radius] = circle.slice(1).map(Number);
  expect([x - radius, y, radius]).toEqual([dx + 2 * cell, dy + 3 * cell, 0.4 * cell]);
  if (fit === 'contain') expect(toSVG(scene, point, { size })).toBe(svg);
  const paths = (s: string) => s.match(/<path [^>]+>/g) ?? [];
  const adaptive = toSVG(recipe, 0.9, { size, fit, theme: 'auto' });
  const layers = (['dark', 'paper'] as const).flatMap(theme => paths(toSVG(recipe, 0.9, { size, fit, theme })));
  expect(paths(adaptive)).toEqual(layers);
  expect(adaptive.match(/<rect /g)).toHaveLength(2);
});

it('preserves transparent, translucent and opaque SVG pixels as straight RGBA at ingest resolution', async () => {
  const img = await svgToRGBA(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2">
    <circle cx="2" cy="1" r=".5" fill="red"/>
    <rect x=".5" y=".5" width=".5" height="1" fill="#ff8000" opacity=".5"/>
  </svg>`);
  expect([img.w, img.h]).toEqual([512, 256]);
  expect([...img.data.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
  const partial = (128 * img.w + 96) * 4;
  expect([...img.data.subarray(partial, partial + 4)]).toEqual([255, 128, 0, 128]);
  const i = (128 * img.w + 256) * 4;
  expect([...img.data.subarray(i, i + 4)]).toEqual([255, 0, 0, 255]);
});
