import { describe, expect, it } from 'vitest';
import { parseRecipe, RecipeError, serializeRecipe } from '../src/core/recipe';
import { pattern } from './pattern';

describe('recipe v1', () => {
  it('round trips through two-space JSON, including nested extensions', () => {
    const input = pattern();
    const value = { ...input, extension: [1, { flag: false }],
      field: { ...input.field, codecHint: 'x' },
      motion: { sway: [{ amp: 0.5, extra: { id: 2 } }], sync: 'local' },
      tone: { notes: [0, null] }, source: { attribution: 'owner' },
      palette: { ...input.palette, paper: { ...input.palette.paper, invert: false, printHint: 'x' } } };
    const recipe = parseRecipe(value);
    const written = serializeRecipe(recipe);
    expect(written).toBe(JSON.stringify(recipe, null, 2));
    expect(JSON.parse(written)).toMatchObject(value);
    expect(parseRecipe(written)).toEqual(recipe);
    expect(parseRecipe(JSON.parse(written))).toEqual(recipe);
  });

  it('fills optional defaults and keeps explicit zeroes and empty lists', () => {
    const defaults = parseRecipe(pattern());
    expect(defaults).toMatchObject({
      controls: true, hlAmt: 0.7, texture: { on: true, amt: 0.12 },
      tone: { black: 0.06, white: 0.9, gamma: 1.2 },
      palette: { dark: { invert: false }, paper: { invert: true } },
      motion: {
        breath: { amp: 1, period: 10, cx: 0.5, cy: 0.42, liftV0: 0.6, liftV1: 0.97 },
        sway: [], drip: [], assemble: { dur: 1.6, spread: 0.55 },
      },
    });
    expect(defaults.source).toEqual({ name: '' });
    expect(defaults.tone).not.toHaveProperty('invert');
    const motion = { breath: { amp: 0 }, assemble: { dur: 0, spread: 0 } };
    expect(parseRecipe({ ...pattern(), hlAmt: 0, texture: { on: false, amt: 0 }, motion }))
      .toMatchObject({ hlAmt: 0, texture: { on: false, amt: 0 }, motion });
  });

  it('fills interaction defaults for both a missing object and missing properties', () => {
    const defaults = { mode: 'vortex', ripple: true, radius: 16, strength: 1, spring: 4 };
    expect(parseRecipe(pattern()).interaction).toEqual(defaults);
    expect(parseRecipe({ ...pattern(), interaction: { ripple: false, strength: 0 } }).interaction)
      .toEqual({ ...defaults, ripple: false, strength: 0 });
  });

  it.each([true, false])('round trips explicit controls=%s', controls => {
    const saved = serializeRecipe(parseRecipe({ ...pattern(), controls }));
    expect(JSON.parse(saved).controls).toBe(controls);
    expect(parseRecipe(saved).controls).toBe(controls);
  });

  it.each(['none', 'repel', 'vortex', 'scatter', 'lens'])('round trips %s interaction settings', mode => {
    const interaction = { mode, ripple: false, radius: 8.5, strength: 0, spring: 2.5, hint: 'pointer' };
    const recipe = parseRecipe({ ...pattern(), interaction });
    expect(parseRecipe(serializeRecipe(recipe)).interaction).toEqual(interaction);
  });

  const base = pattern();
  it.each([
    ['inkshoal', { ...base, inkshoal: 2 }],
    ['seed', { ...base, seed: 0.5 }],
    ['grid.cols', { ...base, grid: { ...base.grid, cols: 0 } }],
    ['field.w', { ...base, field: { ...base.field, w: 5 } }],
    ['field.lum', { ...base, field: { ...base.field, lum: '@'.repeat(base.field.lum.length) } }],
    ['field.mask', { ...base, field: { ...base.field, mask: 'AA==' } }],
    ['field.lum', { ...base, field: { w: base.field.w, h: base.field.h, ink: base.field.lum, hl: base.field.hl } }],
    ['field.hl', { ...base, field: { ...base.field, hl: 'AAAA' } }],
    ['skin.kind', { ...base, skin: { ...base.skin, kind: 'unknown' } }],
    ['palette.dark.ink', { ...base, palette: { ...base.palette, dark: { ...base.palette.dark, ink: 'url(x)' } } }],
    ['palette.paper.invert', { ...base, palette: { ...base.palette, paper: { ...base.palette.paper, invert: 'false' } } }],
    ['palette.paper.tone', { ...base, palette: { ...base.palette, paper: { ...base.palette.paper, tone: null } } }],
    ['palette.paper.tone.white', { ...base, tone: { black: 0.6 },
      palette: { ...base.palette, paper: { ...base.palette.paper, tone: { white: 0.5 } } } }],
    ['palette.dark.dotScale', { ...base, palette: { ...base.palette, dark: { ...base.palette.dark, dotScale: 0 } } }],
    ['palette.paper.alphaCurve', { ...base, palette: { ...base.palette, paper: { ...base.palette.paper, alphaCurve: 0 } } }],
    ['palette.paper.detail', { ...base, palette: { ...base.palette, paper: { ...base.palette.paper, detail: -1 } } }],
    ['palette.dark.edge', { ...base, palette: { ...base.palette, dark: { ...base.palette.dark, edge: '1' } } }],
    ['interaction', { ...base, interaction: null }],
    ['controls', { ...base, controls: 'off' }],
    ['controls', { ...base, controls: null }],
    ['interaction.mode', { ...base, interaction: { mode: 'swirl' } }],
    ['interaction.ripple', { ...base, interaction: { ripple: 1 } }],
    ['interaction.radius', { ...base, interaction: { radius: 0 } }],
    ['interaction.strength', { ...base, interaction: { strength: -1 } }],
    ['interaction.spring', { ...base, interaction: { spring: 0 } }],
    ['theme', { ...base, theme: 'sepia' }],
    ['motion.breath.period', { ...base, motion: { breath: { period: 0 } } }],
    ['motion.sway[0].r1', { ...base, motion: { sway: [{ r0: 0.6, r1: 0.2 }] } }],
    ['motion.drip[0].u', { ...base, motion: { drip: [{ u: '0.5', v: 0.5 }] } }],
    ['texture', { ...base, texture: null }],
    ['tone.gamma', { ...base, tone: { gamma: -1 } }],
  ])('rejects invalid %s with its field path', (path, input) => {
    expect(() => parseRecipe(input)).toThrow(RecipeError);
    expect(() => parseRecipe(input)).toThrow(String(path));
  });

  it('reports malformed JSON at the root', () => {
    expect(() => parseRecipe('{')).toThrow(RecipeError);
    expect(() => parseRecipe('{')).toThrow('$');
  });
});
