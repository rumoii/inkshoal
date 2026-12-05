import { expect, it } from 'vitest';
import { createScene, dots, marks, parseRecipe, RecipeError, resampleRecipe, sample, sampleSub, serializeRecipe,
  stillTime, toSVG, toText } from '../src/core';
import { applyRecipeOptions, motionPresets } from '../src/core/presets';
import { pattern } from './pattern';

function generated(gen: Record<string, unknown>, cols = 8, rows = 5) {
  const { field, ...base } = pattern(cols, rows);
  return { ...base, source: { gen }, motion: motionPresets.still.value, texture: { on: false },
    tone: { black: 0, white: 1, gamma: 1 } };
}

it('round trips the two exclusive v1 sources, expressions, parameters and extensions', () => {
  const gen = { type: 'expr', lum: 'height*x', mask: 'y>.2', region: 'x<.5?2:3', params: { height: 1 }, extra: 9 };
  const input = generated(gen);
  const recipe = parseRecipe(input);
  expect(recipe).not.toHaveProperty('field');
  expect(recipe.source.gen).toMatchObject({ ...gen, speed: 1 });
  expect(parseRecipe(serializeRecipe(recipe))).toEqual(recipe);
  expect(() => parseRecipe({ ...input, field: pattern().field })).toThrow(/source\.gen.*field/);
  expect(() => parseRecipe({ ...input, source: {} })).toThrow(/field/);
  for (const [value, path] of [
    [{ type: 'other' }, 'type'], [{ type: 'expr' }, 'lum'], [{ type: 'wave', speed: Infinity }, 'speed'],
    [{ type: 'expr', lum: 'x', params: { k: '2' } }, 'params.k'],
  ] as const) {
    expect(() => parseRecipe(generated(value))).toThrow('source.gen.' + path);
  }
});

it.each(['globalThis', 'x.y', 'x[0]', '"x"', 'x=1', '(x,y)', 'x=>x', 'function(x){x}', 'constructor(1)',
  'sin()', 'length(1)', 'noise(1,2,3,4)', 'toString', 'x'.repeat(2001),
  '('.repeat(100) + '1' + ')'.repeat(100), '1+'.repeat(64) + '1', '!'.repeat(64) + '0'])(
  'rejects invalid expressions at their own field', expression => {
    for (const name of ['lum', 'mask', 'region']) {
      const read = () => parseRecipe(generated({ type: 'expr', lum: '1', [name]: expression }));
      expect(read).toThrow(RecipeError);
      expect(read).toThrow(expect.objectContaining({ path: 'source.gen.' + name, message: expect.not.stringMatching(/[\r\n]/) }));
    }
  });

it('uses fresh parameter bindings on cached expressions and makes nonfinite channel results zero', () => {
  const get = (params: Record<string, number>) => parseRecipe(generated({ type: 'expr', lum: 'level', params }));
  const ink = (params: Record<string, number>) => sample(createScene(get(params)), 0).V[0];
  expect(ink({ level: .25 })).toBe(.25);
  expect(ink({ level: .75 })).toBe(.75);
  expect(() => get({})).toThrow(/source\.gen\.lum.*level/);
  for (const expression of ['0/0', '1/0', 'sqrt(-1)', 'exp(999)']) {
    const frame = sample(createScene(parseRecipe(generated({ type: 'expr', lum: expression, region: expression }))), 0);
    expect(frame.V.every(v => v === 0)).toBe(true);
    expect(frame.R.every(v => v === 0)).toBe(true);
  }
});

it('evaluates expressions at field pixel centers and samples categorical regions without averaging IDs', () => {
  const scene = createScene(parseRecipe(generated({ type: 'expr', lum: 'x', mask: 'y < .5', region: 'x < .5 ? 2 : 91' }, 3, 2)));
  const sub = sampleSub(scene, 0, 3, 1, 2, 4);
  expect([sub.cols, sub.rows, sub.V.length, sub.R.length]).toEqual([6, 4, 24, 24]);
  expect([...sub.V.slice(0, 6)]).toEqual(Array.from({ length: 6 }, (_, x) => Math.fround((x + .5) / 6)));
  expect(sub.V.slice(12).every(v => v === 0)).toBe(true);
  expect([...sub.R]).toEqual(Array.from({ length: 24 }, (_, i) => i % 6 < 3 ? 2 : 91));
  const six = sampleSub(scene, 0, 3, 2, 2, 3);
  expect([six.cols, six.rows, six.V.length, new Set(six.R)]).toEqual([6, 6, 36, new Set([2, 91])]);
});

it('preserves image region bytes, palette indexes and labels through resampling and compacted dots', () => {
  const base = pattern(12, 8), colors = ['#000000', '#ff0000', '#00ff00'];
  const ids = Buffer.from(Array.from({ length: base.field.w * base.field.h }, (_, i) => i % 24 < 12 ? 2 : 19));
  const recipe = parseRecipe({ ...base, field: { ...base.field, region: ids.toString('base64') },
    palette: { ...base.palette, dark: { ...base.palette.dark, regions: colors } }, texture: { on: false } });
  expect(parseRecipe(serializeRecipe(recipe))).toEqual(recipe);
  const small = resampleRecipe(recipe, 7);
  expect(new Set(Buffer.from(small.field!.region!, 'base64'))).toEqual(new Set([2, 19]));
  const scene = createScene(recipe), t = stillTime(recipe), frame = sample(scene, t), output = marks(scene, t);
  if (output.kind !== 'dots') throw new Error('expected dots');
  const { kind, cols, rows, region, ...legacy } = output;
  expect(legacy).toEqual(dots(scene, frame));
  expect([cols, rows, region.length]).toEqual([12, 8, legacy.n]);
  expect([...region]).toEqual([...legacy.x].map(x => x < 6 ? 2 : 19));
  expect(() => parseRecipe({ ...base, field: { ...base.field, region: 'AQ==' } })).toThrow('field.region');
  expect(() => parseRecipe({ ...base, palette: { ...base.palette, dark: { ...base.palette.dark, regions: ['red'] } } }))
    .toThrow('palette.dark.regions[0]');
});

it('reuses the field at a frozen time, supports seeks and combines source flow with cell motion', () => {
  const recipe = parseRecipe(generated({ type: 'wave', speed: 0 }));
  const scene = createScene(recipe), first = sample(scene, 0);
  expect(sample(scene, 10)).toEqual(first);
  const flowing = parseRecipe(applyRecipeOptions(recipe, { 'motion-preset': 'flow' }));
  const live = createScene(flowing);
  const atOne = sample(live, 1);
  expect(sample(live, 2).V).not.toEqual(atOne.V);
  expect(sample(live, 1)).toEqual(atOne);
  expect(sample(createScene(parseRecipe(applyRecipeOptions(flowing, { 'motion-preset': 'still' }))), 10)).toEqual(first);
  expect(parseRecipe(applyRecipeOptions(recipe, { 'motion-preset': 'assemble,flow,breathe' })))
    .toMatchObject({ source: { gen: { speed: 1 } }, motion: { assemble: { dur: 1.6 }, breath: { amp: 1 } } });
  expect(() => applyRecipeOptions(recipe, { 'motion-preset': 'flow,still' })).toThrow(/still/);
  expect(() => applyRecipeOptions(pattern(), { 'motion-preset': 'flow' })).toThrow(/flow.*gen/);
  const larger = resampleRecipe(flowing, 16);
  expect(larger).toEqual({ ...flowing, grid: { cols: 16, rows: 10 } });
});

it('applies the time multiplier once, uses the default mask before theme inversion and defaults regions to one', () => {
  const base = generated({ type: 'expr', lum: 'x<.5 ? 0 : t', speed: 2 });
  const live = createScene(parseRecipe(base)), paper = createScene(parseRecipe(base), { theme: 'paper' });
  const frame = sample(live, .125);
  expect([...frame.V.slice(0, 8)]).toEqual([0, 0, 0, 0, .25, .25, .25, .25]);
  expect([...sample(paper, .125).V.slice(0, 8)]).toEqual([0, 0, 0, 0, .75, .75, .75, .75]);
  expect(frame.R.every(r => r === 1)).toBe(true);
  expect(sampleSub(live, .25, 8, 5, 1, 1).V[7]).toBe(.5);
  expect(() => sampleSub(live, 0, 2, 2, .5, 1)).toThrow('sx');
});

it('uses square world units on a rectangular field and keeps the generated default motion still', () => {
  const { motion, ...base } = generated({ type: 'expr', speed: 0, lum: '(px + cols/rows)/(2*cols/rows)', mask: '(py+1)/2' }, 4, 2);
  const scene = createScene(parseRecipe(base)), sub = sampleSub(scene, 17, 4, 2, 2, 2);
  for (let i = 0; i < sub.V.length; i++) {
    expect(sub.V[i]).toBeCloseTo((i % 8 + .5) / 8 * (Math.floor(i / 8) + .5) / 4, 7);
  }
  expect(sample(scene, 0)).toEqual(sample(scene, 17));
});

it('changes the built-in wave when each of its three parameters changes', () => {
  const wave = (params: Record<string, number>) => sample(createScene(parseRecipe(generated({ type: 'wave', params }))), .7).V;
  const defaults = wave({});
  const variants: Record<string, number>[] = [{ freq: 5 }, { amp: .3 }, { layers: 1 }, { layers: 2 }];
  for (const params of variants) {
    expect(wave(params)).not.toEqual(defaults);
  }
});

it('maps pairwise mean ink and an odd last row into monospace glyphs with aligned regions', () => {
  const base = generated({ type: 'expr', lum: 'x<.5?.1:(y<.2?0:1)', region: 'x<.5?2:7' }, 4, 5);
  const scene = createScene(parseRecipe({ ...base, skin: { ...base.skin, kind: 'ascii', thr: .2, ramp: ' .@' } }));
  const output = marks(scene, 0);
  expect(output).toMatchObject({ kind: 'glyphs', cols: 4, rows: 3, cellAspect: .5, font: 'mono' });
  if (output.kind !== 'glyphs') throw new Error('expected glyphs');
  expect(output.chars.join('')).toBe('  ..  @@  @@');
  expect([...output.region.slice(0, 4)]).toEqual([0, 0, 7, 7]);
  expect(output.bold).toBeInstanceOf(Uint8Array);
  expect(output.a).toHaveLength(12);
  expect(output.bold).toHaveLength(12);
});

it('indexes a custom ramp by complete characters and rejects line breaks', () => {
  const base = generated({ type: 'expr', lum: '1' });
  const recipe = (ramp: string) => parseRecipe({ ...base, skin: { ...base.skin, kind: 'ascii', ramp } });
  const m = marks(createScene(recipe(' .🞄')), 0);
  expect(m.kind === 'glyphs' && m.chars.every(c => c === '🞄')).toBe(true);
  expect(() => recipe('a\nb')).toThrow('skin.ramp');
});

it.each(['squares', 'ascii-outline', 'microdot', 'text'])('round trips reserved style %s and reports it at render', kind => {
  const base = pattern();
  const recipe = parseRecipe({ ...base, skin: { ...base.skin, kind } });
  expect(parseRecipe(serializeRecipe(recipe)).skin.kind).toBe(kind);
  expect(() => marks(createScene(recipe), 0)).toThrow('style ' + kind + ' is not implemented yet');
});

it('keeps a generated dots braille frame valid after a seek and rejects unsupported direct SVG exports', () => {
  const scene = createScene(parseRecipe(generated({ type: 'expr', lum: 't' })));
  const frame = sample(scene, 0), blank = toText(scene, frame, { mode: 'braille' });
  expect(toText(scene, sample(scene, 1), { mode: 'braille' })).not.toBe(blank);
  expect(toText(scene, frame, { mode: 'braille' })).toBe(blank);
  expect(() => toSVG(scene.recipe, 0)).toThrow('style dots: .svg export comes in a later version; use .txt');
});
