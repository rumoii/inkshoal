import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseRecipe, resampleRecipe } from '../src/core';
import { pattern } from './pattern';

const nun = parseRecipe(readFileSync(new URL('../fixtures/nun.recipe.json', import.meta.url), 'utf8'));
const channels = ['lum', 'mask', 'hl'] as const;

it('halves the nun grid and preserves the mean of every channel within byte rounding', () => {
  if (!nun.field) throw new Error('expected the archived image field');
  const small = resampleRecipe(nun, 70);
  expect(small.grid).toEqual({ cols: 70, rows: 70 });
  expect(small.field).toMatchObject({ w: 140, h: 140 });
  function mean(encoded: string) {
    const bytes = Buffer.from(encoded, 'base64');
    return bytes.reduce((sum, v) => sum + v, 0) / (bytes.length * 255);
  }
  for (const key of channels) {
    expect(Buffer.from(small.field[key], 'base64')).toHaveLength(140 * 140);
    // Independently rounded 2 × 2 byte means differ by at most 0.000439 on D01.
    expect(Math.abs(mean(small.field[key]) - mean(nun.field[key]))).toBeLessThan(0.0005);
  }
  expect(parseRecipe(small)).toEqual(small);
  expect(nun.grid.cols).toBe(140);
});

it('weights fractional pixel overlaps on both axes and preserves extensions', () => {
  const base = pattern(3, 3), ramp = [0, 60, 120, 180, 240, 255];
  const bytes = (fn: (i: number) => number) => Buffer.from(Array.from({ length: 36 }, (_, i) => fn(i))).toString('base64');
  const recipe = parseRecipe({ ...base, extra: 7, grid: { ...base.grid, unit: 'cells' }, field: {
    ...base.field, lum: bytes(i => ramp[i % 6]), mask: bytes(i => ramp[Math.floor(i / 6)]),
    hl: bytes(i => i === 7 ? 252 : 0), comment: 'raw',
  } });
  const small = resampleRecipe(recipe, 2);
  expect(small).toMatchObject({ extra: 7, grid: { cols: 2, rows: 2, unit: 'cells' }, field: { comment: 'raw' } });
  const expected = [20, 100, 200, 250];
  expect([...Buffer.from(small.field.lum, 'base64')]).toEqual(Array.from({ length: 16 }, (_, i) => expected[i % 4]));
  expect([...Buffer.from(small.field.mask, 'base64')]).toEqual(Array.from({ length: 16 }, (_, i) => expected[Math.floor(i / 4)]));
  expect([...Buffer.from(small.field.hl, 'base64')]).toEqual([28, 28, 0, 0, 28, 28, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

it('keeps equal sizes, rounds proportional rows, and rejects upscaling or invalid columns', () => {
  const wide = parseRecipe(pattern(5, 3));
  expect(resampleRecipe(wide, 5)).toEqual(wide);
  expect(resampleRecipe(wide, 3).grid.rows).toBe(2);
  expect(resampleRecipe(wide, 1).grid.rows).toBe(1);
  for (const n of [0, -2, 2.5, 6]) expect(() => resampleRecipe(wide, n)).toThrow(/cols/i);
});
