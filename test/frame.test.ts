import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { createScene, parseRecipe, sample, stillTime, type Frame } from '../src/core';
import { pattern } from './pattern';

const nun = parseRecipe(readFileSync(new URL('../fixtures/nun.recipe.json', import.meta.url), 'utf8'));
const channels = ['V', 'H', 'GX', 'GY', 'x', 'y', 'a'] as const;
const bytes = (array: Float32Array) => Buffer.from(array.buffer, array.byteOffset, array.byteLength);

function isolatedDrop(cols: number, rows: number) {
  const base = pattern(cols, rows);
  const zero = Buffer.alloc(base.field.w * base.field.h).toString('base64');
  return createScene(parseRecipe({ ...base, field: { ...base.field, mask: zero, hl: zero },
    motion: { breath: { amp: 0 }, drip: [{ u: 0.5, v: 0.25, rate: 0.01, len: 0.19 }] } }));
}

function stepScene(detail: number, edge: number) {
  const base = pattern(6, 5), { w, h } = base.field;
  const lum = Buffer.alloc(w * h);
  for (let y = 2; y < h; y++) {
    for (let x = 0; x < w; x++) lum[y * w + x] = x < 6 ? 64 : 160;
  }
  return createScene(parseRecipe({ ...base, tone: { black: 0, white: 1, gamma: 1 },
    motion: { breath: { amp: 0 } }, palette: { ...base.palette, dark: { ...base.palette.dark, detail, edge } },
    field: { ...base.field, lum: lum.toString('base64'), mask: Buffer.alloc(w * h, 255).toString('base64') } }));
}

it('matches the original frame bytes with missing or zero enhancement', () => {
  const base = parseRecipe(pattern());
  const zero = parseRecipe({ ...base, palette: { ...base.palette, dark: { ...base.palette.dark, detail: 0, edge: 0 } } });
  for (const recipe of [base, zero]) {
    const frame = sample(createScene(recipe), 2.5), hash = createHash('sha256');
    for (const key of channels) hash.update(bytes(frame[key]));
    // Captured from the same seven channels at d935bca.
    expect(hash.digest('hex')).toBe('ab3213393a22ef970dfe3b7b12da1982d08f14446f8ea23c3440578495f99ff2');
  }
});

it('sharpens both sides of a step and averages only covered cells at the border', () => {
  const plain = sample(stepScene(0, 0), 2), sharp = sample(stepScene(1, 0), 2);
  const left = 3 * plain.cols + 2, right = left + 1;
  expect(sharp.V[left]).toBeLessThan(plain.V[left]);
  expect(sharp.V[right]).toBeGreaterThan(plain.V[right]);
  // At (0, 1) the blur covers three columns and four rows, one of which is blank.
  expect(sharp.V[plain.cols]).toBeCloseTo((64 / 255) * 1.25, 7);
});

it('adds squared gradient ink to nonempty cells and leaves flat and empty cells alone', () => {
  const plain = sample(stepScene(0, 0), 2), edged = sample(stepScene(0, 0.8), 2);
  const i = 3 * plain.cols + 3, g = Math.min(1, Math.hypot(plain.GX[i], plain.GY[i]) * 0.5);
  expect(edged.V[i]).toBeGreaterThan(plain.V[i]);
  expect(edged.V[i]).toBe(Math.fround(Math.min(1, plain.V[i] + 0.8 * g * g)));
  expect(edged.V[0]).toBe(0);
  expect(edged.V[i + 1]).toBe(plain.V[i + 1]);
});

it('reproduces enhanced frames across seeks without changing an earlier frame', () => {
  const base = parseRecipe(pattern());
  const tuned = parseRecipe({ ...base, palette: { ...base.palette, dark: { ...base.palette.dark, detail: 1.8, edge: 0.8 } } });
  const scene = createScene(tuned), first = sample(scene, 2.5), saved = Buffer.from(bytes(first.V));
  expect(saved.equals(bytes(sample(createScene(base), 2.5).V))).toBe(false);
  sample(scene, 7);
  sample(scene, 0.5);
  for (const frame of [first, sample(scene, 2.5), sample(createScene(tuned), 2.5)]) {
    expect(bytes(frame.V).equals(saved)).toBe(true);
  }
});

it('samples all seven channels bit-for-bit after forward and backward seeks', () => {
  const scene = createScene(nun);
  const first = sample(scene, 2.5);
  const saved = channels.map(key => Buffer.from(bytes(first[key])));
  const early = sample(scene, 0.5);
  expect(bytes(early.V).equals(bytes(first.V))).toBe(false);
  sample(scene, 100_000);
  const again = sample(scene, 2.5);
  const fresh = sample(createScene(nun), 2.5);
  for (const [i, key] of channels.entries()) {
    expect(bytes(first[key]).equals(saved[i])).toBe(true);
    expect(bytes(again[key]).equals(saved[i])).toBe(true);
    expect(bytes(fresh[key]).equals(saved[i])).toBe(true);
  }
});

it('assembles from scattered centers to exact half-cell centers by dur + spread', () => {
  const scene = createScene(nun);
  const start = sample(scene, 0);
  expect(start.a.every(a => a === 0)).toBe(true);
  expect(start.x[0]).not.toBe(0.5);
  const { dur, spread } = nun.motion.assemble;
  expect(stillTime(nun)).toBeGreaterThanOrEqual(dur + spread);
  for (const t of [dur + spread, stillTime(nun)]) {
    const frame = sample(scene, t);
    expect(frame.a.every(a => a === 1)).toBe(true);
    expect(frame.x.every((x, i) => x === i % frame.cols + 0.5)).toBe(true);
    expect(frame.y.every((y, i) => y === Math.floor(i / frame.cols) + 0.5)).toBe(true);
  }
});

it('uses analytic passage times and exponential fading for an isolated drop', () => {
  const scene = isolatedDrop(64, 100);
  const rowMax = (frame: Frame, row: number) => Math.max(...frame.H.subarray(row * frame.cols, (row + 1) * frame.cols));
  expect(sample(scene, 0.59).H.every(h => h === 0)).toBe(true);
  expect(rowMax(sample(scene, 0.6), 25)).toBe(1);
  const a = sample(scene, 1.6), b = sample(scene, 2.6);
  expect(rowMax(a, 25)).toBeGreaterThan(0);
  expect(rowMax(b, 25) / rowMax(a, 25)).toBeCloseTo(Math.exp(-1 / 1.3), 6);
  // The first drop on seed 7 starts at t=.6, with the second draw of rng(106) for speed.
  const vel = 0.018 + 0.012 * 0.6548024821095169;
  const passage = 2 * 0.01 / (vel + Math.sqrt(vel ** 2 + 0.02 * 0.01));
  expect(rowMax(b, 25)).toBeCloseTo(Math.exp(-(2 - passage) / 1.3), 6);
  const head = Math.floor((0.25 + vel * 2 + 0.5 * 0.01 * 2 ** 2) * 100);
  expect(rowMax(b, head)).toBe(1);
  expect(rowMax(b, head + 1)).toBe(0);
});

it('keeps zero-duration assembly and a disabled emitter still', () => {
  const recipe = parseRecipe({ ...pattern(), motion: { breath: { amp: 0 },
    drip: [{ u: 0.5, v: 0.5, rate: 0 }], assemble: { dur: 0, spread: 0 } } });
  const scene = createScene(recipe);
  const first = sample(scene, 0);
  expect(first.a.every(a => a === 1)).toBe(true);
  expect(sample(scene, 100)).toEqual(first);
});

it('keeps the fading trail in each visited cell while the head curves into the next cell', () => {
  const scene = isolatedDrop(160, 32);
  let previous = sample(scene, 0.6).H;
  for (let step = 1; step <= 23; step++) {
    const next = sample(scene, 0.6 + step * 0.1).H;
    expect(next.every((h, i) => h + 1e-6 >= previous[i] * Math.exp(-0.1 / 1.3))).toBe(true);
    previous = next;
  }
});

it('seeks straight to a seeded emission beyond the precomputed prefix', () => {
  const scene = isolatedDrop(64, 100);
  // Prototype rng(106), fourth draw for the zero-based 75th drop.
  const start = 0.6 + (75 + (0.7549294242635369 - 0.5) * 0.4) / 0.01;
  const origin = 25 * 64 + 32;
  expect(sample(scene, start + 0.001).H[origin]).toBe(1);
  expect(sample(scene, start - 0.001).H[origin]).toBeLessThan(0.001);
});
