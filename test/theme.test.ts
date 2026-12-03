import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createScene, dots, parseRecipe, sample, stillTime } from '../src/core';
import { pattern } from './pattern';

const nun = parseRecipe(readFileSync(new URL('../fixtures/nun.recipe.json', import.meta.url), 'utf8'));
const t = stillTime(nun);
const dark = sample(createScene(nun, { theme: 'dark' }), t);
const paper = sample(createScene(nun, { theme: 'paper' }), t);
const basePaper = { ...nun.palette.paper };
for (const key of ['tone', 'dotScale', 'alphaCurve', 'detail', 'edge'] as const) delete basePaper[key];
const untunedNun = { ...nun, palette: { ...nun.palette, paper: basePaper } };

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
  const legacy = { ...untunedNun, hlAmt: 0.7, motion: { ...nun.motion, drip: [
    { u: 0.392, v: 0.468, len: 0.19, rate: 0.4 }, { u: 0.617, v: 0.478, len: 0.19, rate: 0.4 },
  ] } };
  expect(t).toBeCloseTo(130 / 60, 12);
  // Measured MAE 0.004369 on [0, 1], including the analytic tears.
  expect(meanAbsoluteError(sample(createScene(legacy, { theme: 'paper' }), t).V, reference)).toBeLessThan(0.005);
});

it('renders the nun with stronger paper ink, no tears and no highlights', () => {
  expect(nun.motion.drip).toEqual([]);
  expect(nun.hlAmt).toBe(0);
  expect(paper.H.every(v => v === 0)).toBe(true);
  const plain = sample(createScene(untunedNun, { theme: 'paper' }), t);
  const mean = (values: Float32Array) => values.reduce((sum, v) => sum + v, 0) / values.length;
  expect(mean(paper.V)).toBeGreaterThan(mean(plain.V));
});

it.each(['dark', 'paper'] as const)('resolves %s tone and dot overrides only in the selected palette', theme => {
  const base = parseRecipe({ ...pattern(), tone: { black: 0.12, white: 0.85, gamma: 1.4 },
    skin: { ...pattern().skin, dotScale: 0.8, alphaCurve: 0.6 }, texture: { on: false } });
  const overrides = { tone: { white: 1 }, dotScale: 1.3, alphaCurve: 0.45 };
  const tuned = parseRecipe({ ...base, palette: { ...base.palette, [theme]: { ...base.palette[theme], ...overrides } } });
  const scene = createScene(tuned, { theme });
  const expectedTone = { ...base.tone, white: 1 };
  expect(scene.look).toEqual({ tone: expectedTone, dotScale: 1.3, alphaCurve: 0.45, detail: 0, edge: 0 });
  const other = createScene(tuned, { theme: theme === 'paper' ? 'dark' : 'paper' });
  expect(other.look).toEqual({ tone: base.tone, dotScale: 0.8, alphaCurve: 0.6, detail: 0, edge: 0 });
  const equivalent = createScene({ ...base, tone: expectedTone,
    skin: { ...base.skin, dotScale: 1.3, alphaCurve: 0.45 } }, { theme });
  expect(scene.Tf).toEqual(equivalent.Tf);
  const list = dots(scene, sample(scene, t));
  expect(list.n).toBeGreaterThan(0);
  expect(list).toEqual(dots(equivalent, sample(equivalent, t)));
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
