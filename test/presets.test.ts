import { expect, it } from 'vitest';
import { applyRecipeOptions } from '../src/core/presets';
import { parseRecipe } from '../src/core/recipe';
import { pattern } from './pattern';

const base = parseRecipe({ ...pattern(), theme: 'paper', motion: {
  breath: { amp: 3, period: 23, cx: 0.25 }, sway: [{ amp: 2 }], drip: [{ u: 0.4, v: 0.5 }],
  assemble: { dur: 3, spread: 2 },
}, interaction: { mode: 'repel', ripple: false, radius: 9, strength: 0.2, spring: 8 } });

it.each([
  ['breathe', 1, 10], ['breathe-slow', 1, 16], ['breathe-subtle', 0.5, 10],
] as const)('applies %s without changing unrelated motion settings', (word, amp, period) => {
  const r = parseRecipe(applyRecipeOptions(base, { 'motion-preset': word }));
  expect(r.motion).toEqual({ ...base.motion, breath: { ...base.motion.breath, amp, period } });
});

it('combines assembly with one breath and makes still clear only active effects', () => {
  const assemble = { dur: 1.6, spread: 0.55 };
  expect(parseRecipe(applyRecipeOptions(base, { 'motion-preset': 'assemble' })).motion)
    .toEqual({ ...base.motion, assemble });
  for (const words of ['breathe-slow,assemble', 'assemble,breathe-slow']) {
    expect(parseRecipe(applyRecipeOptions(base, { 'motion-preset': words })).motion)
      .toEqual({ ...base.motion, assemble, breath: { ...base.motion.breath, amp: 1, period: 16 } });
  }
  expect(parseRecipe(applyRecipeOptions(base, { 'motion-preset': 'still' })).motion)
    .toEqual({ sway: [], drip: [], breath: { ...base.motion.breath, amp: 0 }, assemble: { dur: 0, spread: 0 } });
});

it.each(['still,assemble', 'breathe,still', 'breathe,breathe-slow', 'breathe-subtle,breathe-slow',
  'breathe-subtle,breathe', 'spin', 'breathe,'])('rejects motion list %j', words => {
  expect(() => applyRecipeOptions(base, { 'motion-preset': words })).toThrow('--motion-preset');
});

it.each([
  ['none', 14, 6], ['repel', 14, 6], ['vortex', 16, 4], ['scatter', 18, 2.5], ['lens', 16, 6],
] as const)('applies the %s pointer parameters and preserves ripple', (mode, radius, spring) => {
  for (const ripple of [true, false]) {
    const input = { ...base, interaction: { ...base.interaction, ripple } };
    expect(parseRecipe(applyRecipeOptions(input, { interact: mode })).interaction)
      .toEqual({ mode, radius, strength: 1, spring, ripple });
  }
});

it.each([['gentle', 0.5], ['normal', 1], ['strong', 1.6]] as const)('overrides mode strength with %s', (word, strength) => {
  expect(parseRecipe(applyRecipeOptions(base, { interact: 'scatter', 'interact-strength': word })).interaction)
    .toEqual({ mode: 'scatter', radius: 18, spring: 2.5, ripple: false, strength });
});

it('toggles ripple independently of the pointer mode', () => {
  const r = parseRecipe(applyRecipeOptions(base, { ripple: true }));
  expect(r.interaction).toEqual({ ...base.interaction, ripple: true });
  expect(parseRecipe(applyRecipeOptions(r, { 'no-ripple': true })).interaction).toEqual(base.interaction);
  expect(parseRecipe(applyRecipeOptions(r, { ripple: false })).interaction).toEqual(base.interaction);
});

it('targets the recipe or explicit theme and keeps all other palette fields', () => {
  const colors = { ink: '#445566', bg: '#001122', hl: '#bbCCff' };
  const r = parseRecipe(applyRecipeOptions(base, colors));
  expect(r.palette).toEqual({ ...base.palette, paper: { ...base.palette.paper, ...colors } });
  expect(parseRecipe(applyRecipeOptions(base, { ...colors, theme: 'dark' })).palette)
    .toEqual({ ...base.palette, dark: { ...base.palette.dark, ...colors } });
  expect(() => applyRecipeOptions({ ...base, theme: 'auto' }, colors)).toThrow('--theme dark|paper');
});

it.each([['on', true], ['off', false]] as const)('applies %s to controls and texture without changing its amount', (word, value) => {
  const result = parseRecipe(applyRecipeOptions(base, { controls: word, texture: word, theme: 'auto' }));
  expect(result).toMatchObject({ theme: 'auto', controls: value, texture: { on: value, amt: base.texture.amt } });
});

it.each([['small', 0.75], ['normal', 1], ['large', 1.3]] as const)('keeps theme proportions when applying %s twice', (word, size) => {
  const input = { ...base, skin: { ...base.skin, dotScale: 1.3 },
    palette: { ...base.palette, paper: { ...base.palette.paper, dotScale: 1.56 } } };
  const opts = { 'dot-size': word };
  const once = parseRecipe(applyRecipeOptions(input, opts));
  expect(once.skin.dotScale).toBe(size);
  expect(once.palette.paper.dotScale).toBeCloseTo(1.2 * size, 12);
  expect(once.palette.dark).not.toHaveProperty('dotScale');
  expect(parseRecipe(applyRecipeOptions(once, opts))).toEqual(once);
  const nunScale = { ...base, palette: { ...base.palette, paper: { ...base.palette.paper, dotScale: 1.2 } } };
  expect(parseRecipe(applyRecipeOptions(nunScale, { 'dot-size': 'normal' })).palette.paper.dotScale).toBe(1.2);
});
