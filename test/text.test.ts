import { expect, it } from 'vitest';
import { createScene, parseRecipe, sample, stillTime, toText } from '../src/core';
import { pattern } from './pattern';

const recipe = parseRecipe({ ...pattern(12, 9), motion: { breath: { amp: 0 } } });

it('keeps terminal columns including blank margins, compresses rows, and respects the theme', () => {
  const dark = createScene(recipe), paper = createScene(recipe, { theme: 'paper' }), t = stillTime(recipe);
  for (const mode of ['braille', 'ascii'] as const) {
    const text = toText(dark, sample(dark, t), { mode });
    const lines = text.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines.every(line => [...line].length === 12)).toBe(true);
    expect(text).toMatch(mode === 'braille' ? /^[\u2800-\u28ff\n]+$/u : /^[\x20-\x7e\n]+$/u);
    expect(text).toBe(toText(dark, sample(dark, t), { mode }));
    expect(text).not.toBe(toText(paper, sample(paper, t), { mode }));
  }
});

it('maps the eight physical dots to Unicode bits and pads a partial bottom cell', () => {
  const base = pattern(1, 3);
  const weights = [1, 8, 2, 16, 4, 32, 64, 128];
  for (const [i, weight] of weights.entries()) {
    const data = Buffer.alloc(12);
    data[i] = data[11] = 255;
    const r = parseRecipe({ ...base, field: { ...base.field, lum: data.toString('base64'), mask: Buffer.alloc(12, 255).toString('base64') } });
    const scene = createScene(r);
    expect(toText(scene, sample(scene, 2), { mode: 'braille' }))
      .toBe(String.fromCharCode(0x2800 + weight) + '\n' + String.fromCharCode(0x2810));
  }
});

it('dithers a uniform half-ink field into an ordered pattern', () => {
  const base = pattern(4, 4);
  const r = parseRecipe({ ...base, tone: { black: 0, white: 1, gamma: 1 }, field: {
    ...base.field, lum: Buffer.alloc(64, 128).toString('base64'), mask: Buffer.alloc(64, 255).toString('base64'),
  } });
  const scene = createScene(r);
  const s = toText(scene, sample(scene, 2), { mode: 'braille' }).replace(/\n/g, '');
  for (const ch of s) expect((ch.charCodeAt(0) - 0x2800).toString(2).replace(/0/g, '')).toHaveLength(4);
});

it.each([{ detail: 1.8 }, { edge: 0.8 }])('exports %o in both terminal modes', overrides => {
  const { w, h } = recipe.field;
  const lum = Buffer.alloc(w * h, 64);
  for (let y = 0; y < h; y++) lum.fill(160, y * w + w / 2, (y + 1) * w);
  const step = { ...recipe, tone: { black: 0, white: 1, gamma: 1 },
    field: { ...recipe.field, lum: lum.toString('base64'), mask: Buffer.alloc(w * h, 255).toString('base64') } };
  const plain = createScene(step);
  const tuned = createScene(parseRecipe({ ...step,
    palette: { ...recipe.palette, dark: { ...recipe.palette.dark, ...overrides } } }));
  const t = stillTime(recipe);
  for (const mode of ['braille', 'ascii'] as const) {
    expect(toText(tuned, sample(tuned, t), { mode })).not.toBe(toText(plain, sample(plain, t), { mode }));
  }
  expect(tuned.Tf).toEqual(plain.Tf);
});

it('maps two-row mean ink and an odd final row through the prototype ASCII ramp', () => {
  const small = parseRecipe(pattern(3, 3)), scene = createScene(small);
  const frame = sample(scene, stillTime(small));
  frame.V.set([0, 0.25, 0.5, 0.5, 0.75, 1, 0, 0.95, 1]);
  expect(toText(scene, frame, { mode: 'ascii' })).toBe('_nq\n %$');
});
