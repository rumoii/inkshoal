import { compileExpression, type ExpressionPoint } from './expression';
import { decodeChannel, sobel } from './field';
import type { GenSource, GenType, Recipe, Tone } from './recipe';
import { clamp } from './rng';

type Channels = Pick<GenSource, 'params' | 'lum' | 'mask' | 'region'>;
const angle = '(TAU*turns*x + spin*t)';
const strandY = `(amp*sin(${angle}))`;
const front = `(smoothstep(thickness,thickness*.35,abs(py-${strandY}))*(.72+.28*cos(${angle})))`;
const back = `(smoothstep(thickness,thickness*.35,abs(py+${strandY}))*(.72-.28*cos(${angle})))`;
const rung = `(.54*(abs(py)<abs(${strandY}))*smoothstep(.18,.07,abs(fract(x*rungs)-.5)))`;
const lane = '(floor(x*lanes)+offset)';
const behindHead = `fract(hash(${lane})+t*fall*(.65+.7*hash(${lane}+31))-y)`;
const stream = '(abs(fract(x*lanes)-.5)<.34)';
const ring = 'smoothstep(thickness,thickness*.35,abs(length(px,py)-radius))';
const behindComet = 'fract((t*spin-atan2(py,px))/TAU)';

const presets: Record<Exclude<GenType, 'expr'>, Channels & { lum: string }> = {
  wave: {
    params: { freq: 3, amp: .85, layers: 3 },
    lum: '.5 + amp * (.26*sin(freq*px + 1.8*py - t + noise(px,py)*2)'
      + ' + (layers>=2 ? .14*sin(1.7*freq*py - 2*px + t*.7) : 0)'
      + ' + (layers>=3 ? .10*sin(2.1*freq*px + py + t*1.2) : 0))',
  },
  helix: {
    params: { turns: 1.75, amp: .60, thickness: .12, rungs: 19, spin: 1.6 },
    lum: `max(${front},${back},${rung})`,
    region: `${rung}>max(${front},${back}) ? 3 : (${front}>0 || ${back}>0 ? (${front}>=${back}?1:2) : 0)`,
  },
  rain: {
    params: { lanes: 23, fall: .32, trail: .58, offset: 0 },
    lum: `${stream}*max(0,1-${behindHead}/trail)^1.4`,
    region: `${stream} && ${behindHead}<trail ? (${behindHead}<.07 ? 2 : 1) : 0`,
  },
  sphere: {
    // A uniform sphere looks the same at every angle, so the light stays put and
    // longitude bands carry the rotation across the surface.
    params: { radius: .86, spin: .8, bands: 6 },
    lum: 'sphere(px,py,radius,0)*(.62+.38*(.5+.5*cos(bands*(atan2(px,sqrt(max(radius^2-px^2-py^2,0)))+spin*t))))',
  },
  torus: {
    params: { major: .60, tube: .26, tilt: .52, spin: .85 },
    lum: 'torus(px,py,major,tube,tilt+.35*sin(t*spin),t*spin)',
  },
  loader: {
    params: { radius: .64, thickness: .23, spin: 3.4, tail: .84 },
    lum: `${ring}*max(0,1-${behindComet}/tail)^1.15`,
  },
};

/** Default `--param` values of a built-in source; `expr` has none. */
export function genDefaults(type: GenType): Record<string, number> {
  return type === 'expr' ? {} : { ...presets[type].params };
}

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
    const field = { Tf, Mf: mask, Hf: decodeChannel(f.hl), ...sobel(Tf, w, h), Rf };
    return () => field;
  }

  const gen = recipe.source.gen, speed = gen.speed ?? 1, expr = expressions(gen);
  const n = w * h, Tf = new Float32Array(n), Rf = new Uint8Array(n);
  const field = { Tf, Mf: new Float32Array(n), Hf: new Float32Array(n), GXf: new Float32Array(n), GYf: new Float32Array(n), Rf };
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
        field.Mf[i] = mask;
        if (expr.region) Rf[i] = Math.round(clamp(expr.region(point), 0, 255));
      }
    }
    sobel(Tf, w, h, field.GXf, field.GYf);
    previousTime = time;
    return field;
  };
}
