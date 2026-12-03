import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createScene, parseRecipe, sample, stillTime } from '../src/core';
import { pattern } from './pattern';

const nun = parseRecipe(readFileSync(new URL('../fixtures/nun.recipe.json', import.meta.url), 'utf8'));
const t = stillTime(nun);
const dark = sample(createScene(nun, { theme: 'dark' }), t);
const paper = sample(createScene(nun, { theme: 'paper' }), t);

function meanAbsoluteError(a: Float32Array, b: Float32Array) {
  expect(a.length).toBe(b.length);
  return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
}

it('produces distinct dark and paper ink from the same nun recipe', () => {
  expect(meanAbsoluteError(dark.V, paper.V)).toBeGreaterThan(0.24);
  expect(paper.H).toEqual(dark.H);
});

it('matches the prototype paper frame within the measured tone-order error', () => {
  // Original nun.src.html: ingest D01, invert=true, updateTears(1/60) × 130,
  // sampleAll(130/60, false, false). All 140 × 140 V samples, little-endian f32.
  const bytes = readFileSync(new URL('./fixtures/nun-paper-still.f32le', import.meta.url));
  const reference = Float32Array.from({ length: bytes.length / 4 }, (_, i) => bytes.readFloatLE(4 * i));
  expect(t).toBeCloseTo(130 / 60, 12);
  // Measured MAE 0.004369 on [0, 1], including the analytic tears.
  expect(meanAbsoluteError(paper.V, reference)).toBeLessThan(0.005);
});

it('applies the selected palette inversion and the recipe tone to masked luminance', () => {
  const base = pattern(1, 1);
  const b64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
  const recipe = parseRecipe({ ...base, theme: 'paper', tone: { black: 0, white: 1, gamma: 2 },
    field: { ...base.field, lum: b64([64, 128, 192, 255]), mask: b64([127, 255, 0, 255]) },
    palette: { dark: { ...base.palette.dark, invert: true }, paper: { ...base.palette.paper, invert: false } } });
  const normal = createScene(recipe), inverted = createScene(recipe, { theme: 'dark' });
  expect(normal.theme).toBe('paper');
  expect(normal.Tf[0]).toBeCloseTo((64 / 255) ** 2 * 127 / 255, 7);
  expect(inverted.Tf[0]).toBeCloseTo((1 - 64 / 255) ** 2 * 127 / 255, 7);
  expect([normal.Tf[2], inverted.Tf[2], normal.Tf[3], inverted.Tf[3]]).toEqual([0, 0, 1, 0]);
  expect(createScene({ ...recipe, theme: 'auto' }).theme).toBe('dark');
});
