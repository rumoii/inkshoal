import { compileExpression, validParamName } from './expression';
import { dotSizes, interactionPresets, mergePatch, motionPresets, styles } from './presets';
import { RecipeError } from './recipe-error';
export { RecipeError } from './recipe-error';

export type SceneTheme = 'dark' | 'paper';
export type Theme = SceneTheme | 'auto';
export type Tone = { black: number; white: number; gamma: number };
export type RecipeField = { w: number; h: number; lum: string; mask: string; hl: string; region?: string };
export const genTypes = ['wave', 'helix', 'rain', 'sphere', 'torus', 'loader', 'expr'] as const;
export type GenType = typeof genTypes[number];
export type GenSource = {
  type: GenType; params?: Record<string, number>; lum?: string; mask?: string; region?: string; speed?: number;
};
export type SkinKind = keyof typeof styles;
export type Colors = {
  bg: string; ink: string; hl: string; invert: boolean; regions?: string[];
  tone?: Partial<Tone>; dotScale?: number; alphaCurve?: number; detail?: number; edge?: number;
};
export type InteractionMode = keyof typeof interactionPresets;
export type Interaction = { mode: InteractionMode; ripple: boolean; radius: number; strength: number; spring: number };
export type Breath = { amp: number; period: number; cx: number; cy: number; liftV0: number; liftV1: number };
export type Sway = { amp: number; cx: number; r0: number; r1: number; v0: number; v1: number };
export type Drip = { u: number; v: number; len: number; rate: number };
export type Assemble = { dur: number; spread: number };
export type Motion = { breath: Breath; sway: Sway[]; drip: Drip[]; assemble: Assemble };

interface RecipeBase {
  inkshoal: 1;
  seed: number;
  grid: { cols: number; rows: number };
  tone: Tone;
  skin: { kind: SkinKind; thr: number; dotScale: number; alphaCurve: number; ramp?: string; text?: string };
  palette: { dark: Colors; paper: Colors };
  theme: Theme;
  controls?: boolean;
  hlAmt: number;
  texture: { on: boolean; amt: number };
  motion: Motion;
  interaction: Interaction;
}
export type ImageRecipe = RecipeBase & { field: RecipeField; source: { name: string; gen?: never } };
export type GeneratedRecipe = RecipeBase & { field?: never; source: { name: string; gen: GenSource } };
export type Recipe = ImageRecipe | GeneratedRecipe;

export const DEFAULT_TONE: Tone = { black: 0.06, white: 0.9, gamma: 1.2 };
export const DEFAULT_SKIN: Recipe['skin'] = { kind: 'dots', thr: 0.015, dotScale: dotSizes.normal.value, alphaCurve: 0.7 };
export const DEFAULT_RAMP = ' .:-=+*#%@';
export const DEFAULT_FILL = 'const ink = sample(x, y); draw(ink); ';
export const DEFAULT_HL_AMT = 0.7;
export const DEFAULT_TEXTURE = { on: true, amt: 0.12 };
export const DEFAULT_PALETTE = {
  dark: { bg: '#17151c', ink: '#ece6f5', hl: '#b49cff', invert: false },
  paper: { bg: '#ece8df', ink: '#1d1a24', hl: '#6b45d6', invert: true },
};
const DEFAULT_INTERACTION: Interaction = { mode: 'vortex', ripple: true, ...interactionPresets.vortex.value };

function object(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new RecipeError(path, 'expected an object');
  }
  return value as Record<string, unknown>;
}

function optionalObject(value: unknown, path: string) {
  return value === undefined ? {} : object(value, path);
}

function numeric(value: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new RecipeError(path, `expected a finite number in [${min}, ${max}]`);
  }
  return value;
}

function positive(value: unknown, path: string) {
  const n = numeric(value, path);
  if (n <= 0) throw new RecipeError(path, 'expected a positive number');
  return n;
}

export function integer(value: unknown, path: string, min = -Infinity): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw new RecipeError(path, min === 1 ? 'expected a positive integer' : 'expected a safe integer');
  }
  return value;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new RecipeError(path, 'expected a boolean');
  return value;
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string') throw new RecipeError(path, 'expected a string');
  return value;
}

function increasing(lo: number, hi: number, path: string) {
  if (hi <= lo) throw new RecipeError(path, 'upper bound must exceed the lower bound');
}

export function parseTone(input: unknown, path = 'tone'): Tone {
  const t = { ...DEFAULT_TONE, ...optionalObject(input, path) };
  numeric(t.black, path + '.black', 0, 1);
  numeric(t.white, path + '.white', 0, 1);
  increasing(t.black, t.white, path + '.white');
  positive(t.gamma, path + '.gamma');
  return t;
}

function list<T>(value: unknown, path: string, read: (item: unknown, path: string) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new RecipeError(path, 'expected an array');
  return value.map((item, i) => read(item, `${path}[${i}]`));
}

function parseMotion(input: unknown): Motion {
  const m = optionalObject(input, 'motion');
  const b = { ...motionPresets.breathe.value.breath, cx: 0.5, cy: 0.42, liftV0: 0.6, liftV1: 0.97,
    ...optionalObject(m.breath, 'motion.breath') };
  numeric(b.amp, 'motion.breath.amp', 0);
  positive(b.period, 'motion.breath.period');
  for (const key of ['cx', 'cy', 'liftV0', 'liftV1'] as const) {
    numeric(b[key], 'motion.breath.' + key, 0, 1);
  }
  increasing(b.liftV0, b.liftV1, 'motion.breath.liftV1');
  const sway = list(m.sway, 'motion.sway', (value, path) => {
    const s = { amp: 1, cx: 0.5, r0: 0.17, r1: 0.33, v0: 0.25, v1: 0.8, ...object(value, path) };
    numeric(s.amp, path + '.amp', 0);
    for (const key of ['cx', 'r0', 'r1', 'v0', 'v1'] as const) numeric(s[key], path + '.' + key, 0, 1);
    increasing(s.r0, s.r1, path + '.r1');
    increasing(s.v0, s.v1, path + '.v1');
    return s;
  });
  const drip = list(m.drip, 'motion.drip', (value, path) => {
    const pos = object(value, path);
    const d = { len: 0.19, rate: 0.4, ...pos };
    const u = numeric(pos.u, path + '.u', 0, 1), v = numeric(pos.v, path + '.v', 0, 1);
    positive(d.len, path + '.len');
    numeric(d.rate, path + '.rate', 0);
    return { ...d, u, v };
  });
  const assemble = { ...motionPresets.assemble.value.assemble, ...optionalObject(m.assemble, 'motion.assemble') };
  numeric(assemble.dur, 'motion.assemble.dur', 0);
  numeric(assemble.spread, 'motion.assemble.spread', 0);
  return { ...m, breath: b, sway, drip, assemble };
}

function parseInteraction(input: unknown): Interaction {
  const settings = { ...DEFAULT_INTERACTION, ...optionalObject(input, 'interaction') };
  if (typeof settings.mode !== 'string' || !Object.hasOwn(interactionPresets, settings.mode)) {
    throw new RecipeError('interaction.mode', 'expected one of ' + Object.keys(interactionPresets).join(', '));
  }
  boolean(settings.ripple, 'interaction.ripple');
  positive(settings.radius, 'interaction.radius');
  numeric(settings.strength, 'interaction.strength', 0);
  positive(settings.spring, 'interaction.spring');
  return settings;
}

function colors(value: unknown, theme: SceneTheme, tone: Tone): Colors {
  const path = 'palette.' + theme;
  const p = object(value, path);
  function color(value: unknown, field: string) {
    const s = text(value, field);
    if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw new RecipeError(field, 'expected #RRGGBB');
    return s;
  }
  const invert = p.invert === undefined ? DEFAULT_PALETTE[theme].invert : boolean(p.invert, path + '.invert');
  const palette: Colors = { ...p, bg: color(p.bg, path + '.bg'), ink: color(p.ink, path + '.ink'),
    hl: color(p.hl, path + '.hl'), invert };
  if (p.regions !== undefined) palette.regions = list(p.regions, path + '.regions', color);
  if (p.tone !== undefined) {
    const overrides = object(p.tone, path + '.tone');
    parseTone({ ...tone, ...overrides }, path + '.tone');
    palette.tone = { ...overrides };
  }
  for (const key of ['dotScale', 'alphaCurve'] as const) {
    if (p[key] !== undefined) palette[key] = positive(p[key], path + '.' + key);
  }
  for (const key of ['detail', 'edge'] as const) {
    if (p[key] !== undefined) palette[key] = numeric(p[key], path + '.' + key, 0);
  }
  return palette;
}

function channel(value: unknown, path: string, size: number): string {
  const s = text(value, path);
  const padding = (3 - size % 3) % 3;
  const bodyLength = s.length - padding;
  if (s.length !== Math.ceil(size / 3) * 4 || s.slice(bodyLength) !== '='.repeat(padding)
    || /[^A-Za-z0-9+/]/.test(s.slice(0, bodyLength))) {
    throw new RecipeError(path, `expected base64 for ${size} bytes`);
  }
  return s;
}

function parseGen(value: unknown): GenSource {
  const g = object(value, 'source.gen');
  const type = genTypes.find(type => g.type === type);
  if (!type) throw new RecipeError('source.gen.type', 'expected one of ' + genTypes.join(', '));
  const gen: GenSource = { ...g, type, speed: numeric(g.speed === undefined ? 1 : g.speed, 'source.gen.speed') };
  if (g.params !== undefined) {
    const params = object(g.params, 'source.gen.params');
    gen.params = Object.fromEntries(Object.entries(params).map(([key, value]) => {
      if (!validParamName(key)) throw new RecipeError('source.gen.params', 'expected a distinct variable name for each parameter');
      return [key, numeric(value, 'source.gen.params.' + key)];
    }));
  }
  for (const key of ['lum', 'mask', 'region'] as const) {
    if (g[key] === undefined && !(type === 'expr' && key === 'lum')) continue;
    const path = 'source.gen.' + key;
    if (type !== 'expr') throw new RecipeError(path, 'only expr accepts channel expressions');
    gen[key] = text(g[key], path);
    compileExpression(gen[key], gen.params ?? {}, path);
  }
  return gen;
}

function parseField(value: unknown, cols: number, rows: number): RecipeField {
  const f = object(value, 'field');
  const w = integer(f.w, 'field.w', 1), h = integer(f.h, 'field.h', 1);
  if (w !== 2 * cols) throw new RecipeError('field.w', 'expected 2 × grid.cols');
  if (h !== 2 * rows) throw new RecipeError('field.h', 'expected 2 × grid.rows');
  const field: RecipeField = { ...f, w, h, lum: channel(f.lum, 'field.lum', w * h),
    mask: channel(f.mask, 'field.mask', w * h), hl: channel(f.hl, 'field.hl', w * h) };
  if (f.region !== undefined) field.region = channel(f.region, 'field.region', w * h);
  return field;
}

export function parseRecipe<T extends { field: object }>(json: T): ImageRecipe;
export function parseRecipe<T extends { source: { gen: object } }>(json: T): GeneratedRecipe;
export function parseRecipe(json: unknown): Recipe;
export function parseRecipe(json: unknown): Recipe {
  if (typeof json === 'string') {
    try { json = JSON.parse(json); }
    catch { throw new RecipeError('$', 'invalid JSON'); }
  }
  const r = object(json, '$');
  if (r.inkshoal !== 1) throw new RecipeError('inkshoal', 'expected recipe version 1');
  const seed = integer(r.seed, 'seed');
  const grid = object(r.grid, 'grid');
  const cols = integer(grid.cols, 'grid.cols', 1), rows = integer(grid.rows, 'grid.rows', 1);
  const source = optionalObject(r.source, 'source');
  const name = text(source.name === undefined ? '' : source.name, 'source.name');
  if (source.gen !== undefined && r.field !== undefined) throw new RecipeError('source.gen', 'choose source.gen or field');
  const origin = source.gen === undefined
    ? { field: parseField(r.field, cols, rows), source: { ...source, name } }
    : { source: { ...source, name, gen: parseGen(source.gen) } };
  const skin = object(r.skin, 'skin');
  if (typeof skin.kind !== 'string' || !Object.hasOwn(styles, skin.kind)) {
    throw new RecipeError('skin.kind', 'expected one of ' + Object.keys(styles).join(', '));
  }
  const kind = skin.kind as SkinKind;
  const parsedSkin: Recipe['skin'] = { ...skin, kind, thr: numeric(skin.thr, 'skin.thr', 0, 1),
    dotScale: positive(skin.dotScale, 'skin.dotScale'), alphaCurve: positive(skin.alphaCurve, 'skin.alphaCurve') };
  if (skin.ramp !== undefined || kind === 'ascii' || kind === 'ascii-outline') {
    parsedSkin.ramp = text(skin.ramp === undefined ? DEFAULT_RAMP : skin.ramp, 'skin.ramp');
    if (!parsedSkin.ramp.length || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(parsedSkin.ramp)) {
      throw new RecipeError('skin.ramp', 'expected a nonempty, single-line ramp of printable characters');
    }
  }
  if (skin.text !== undefined || kind === 'text') {
    parsedSkin.text = text(skin.text === undefined ? DEFAULT_FILL : skin.text, 'skin.text');
    if (!parsedSkin.text.length) throw new RecipeError('skin.text', 'expected nonempty fill text');
  }
  const p = object(r.palette, 'palette');
  const tone = parseTone(r.tone);
  const theme = r.theme;
  if (theme !== 'dark' && theme !== 'paper' && theme !== 'auto') {
    throw new RecipeError('theme', 'expected dark, paper or auto');
  }
  const texture = { ...DEFAULT_TEXTURE, ...optionalObject(r.texture, 'texture') };
  boolean(texture.on, 'texture.on');
  numeric(texture.amt, 'texture.amt', 0, 1);
  return {
    ...r, inkshoal: 1, seed, grid: { ...grid, cols, rows }, tone, skin: parsedSkin,
    palette: { ...p, dark: colors(p.dark, 'dark', tone), paper: colors(p.paper, 'paper', tone) }, theme,
    hlAmt: numeric(r.hlAmt === undefined ? DEFAULT_HL_AMT : r.hlAmt, 'hlAmt', 0), texture,
    motion: parseMotion(source.gen === undefined ? r.motion : mergePatch(motionPresets.still.value, optionalObject(r.motion, 'motion'))),
    interaction: parseInteraction(r.interaction),
    ...origin,
    controls: r.controls === undefined ? true : boolean(r.controls, 'controls'),
  };
}

export function serializeRecipe(r: Recipe): string {
  return JSON.stringify(r, null, 2);
}
