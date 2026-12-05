import { compileExpression, type ExpressionPoint } from './expression';
import { decodeChannel, sobel } from './field';
import type { GenSource, GenType, Recipe, Tone } from './recipe';
import { clamp } from './rng';

type Channels = Pick<GenSource, 'params' | 'lum' | 'mask' | 'region'>;
const presets: Record<Exclude<GenType, 'expr'>, Channels & { lum: string }> = {
  wave: {
    params: { freq: 3, amp: .85, layers: 3 },
    lum: '.5 + amp * (.26*sin(freq*px + 1.8*py - t + noise(px,py)*2)'
      + ' + (layers>=2 ? .14*sin(1.7*freq*py - 2*px + t*.7) : 0)'
      + ' + (layers>=3 ? .10*sin(2.1*freq*px + py + t*1.2) : 0))',
  },
};

function expressions(gen: GenSource) {
  const channels = gen.type === 'expr' ? gen : presets[gen.type];
  const params = { ...channels.params, ...gen.params };
  return {
    lum: compileExpression(channels.lum!, params, 'source.gen.lum'),
    mask: channels.mask === undefined ? undefined : compileExpression(channels.mask, params, 'source.gen.mask'),
    region: channels.region === undefined ? undefined : compileExpression(channels.region, params, 'source.gen.region'),
  };
}

export function createFieldSampler(recipe: Recipe, tone: Tone, invert: boolean) {
  const { cols, rows } = recipe.grid, w = 2 * cols, h = 2 * rows;
  const { black, white, gamma } = tone, span = Math.max(.02, white - black);
  function ink(lum: number, mask: number) {
    const adjusted = (invert ? white - lum : lum - black) / span;
    return Math.pow(clamp(adjusted, 0, 1), gamma) * mask;
  }
  if (recipe.field) {
    const f = recipe.field, lum = decodeChannel(f.lum), mask = decodeChannel(f.mask);
    const Tf = lum.map((value, i) => ink(value, mask[i]));
    const Rf = f.region === undefined ? Uint8Array.from(mask, m => Number(m > 0))
      : Uint8Array.from(atob(f.region), c => c.charCodeAt(0));
    const field = { Tf, Hf: decodeChannel(f.hl), ...sobel(Tf, w, h), Rf };
    return () => field;
  }

  const gen = recipe.source.gen, speed = gen.speed ?? 1, expr = expressions(gen);
  const n = w * h, Tf = new Float32Array(n), Rf = new Uint8Array(n);
  const field = { Tf, Hf: new Float32Array(n), GXf: new Float32Array(n), GYf: new Float32Array(n), Rf };
  if (!expr.region) Rf.fill(1);
  const point: ExpressionPoint = { x: 0, y: 0, px: 0, py: 0, t: 0, cols, rows, seed: recipe.seed };
  const aspect = cols / rows;
  let previousTime: number | undefined;
  return (t: number) => {
    const time = t * speed;
    if (previousTime === time) return field;
    point.t = time;
    for (let row = 0, i = 0; row < h; row++) {
      point.y = (row + .5) / h;
      point.py = 2 * point.y - 1;
      for (let col = 0; col < w; col++, i++) {
        point.x = (col + .5) / w;
        point.px = (2 * point.x - 1) * aspect;
        const lum = clamp(expr.lum(point), 0, 1);
        const mask = expr.mask ? clamp(expr.mask(point), 0, 1) : Number(lum > 0);
        Tf[i] = ink(lum, mask);
        if (expr.region) Rf[i] = Math.round(clamp(expr.region(point), 0, 255));
      }
    }
    sobel(Tf, w, h, field.GXf, field.GYf);
    previousTime = time;
    return field;
  };
}
