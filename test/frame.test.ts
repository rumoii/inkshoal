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
