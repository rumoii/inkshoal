import { prepareEmitter } from './motion';
import type { Recipe, SceneTheme } from './recipe';
import { rng, TAU, vnoise } from './rng';
import { createFieldSampler } from './scene-field';

export type Scene = ReturnType<typeof createScene>;

export function createScene(recipe: Recipe, opts: { theme?: SceneTheme } = {}) {
  const { cols, rows } = recipe.grid, n = cols * rows;
  const fw = cols * 2, fh = rows * 2;
  const theme = opts.theme ?? (recipe.theme === 'auto' ? 'dark' : recipe.theme);
  const palette = recipe.palette[theme];
  const look = {
    tone: { ...recipe.tone, ...palette.tone },
    dotScale: palette.dotScale ?? recipe.skin.dotScale, alphaCurve: palette.alphaCurve ?? recipe.skin.alphaCurve,
    detail: palette.detail ?? 0, edge: palette.edge ?? 0,
  };
  const fieldAt = createFieldSampler(recipe, look.tone, palette.invert);
  const dth = new Float32Array(n), tex = new Float32Array(n);
  const offX = new Float32Array(n), offY = new Float32Array(n), delay = new Float32Array(n);
  const random = rng(recipe.seed);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    dth[i] = 0.7 * vnoise(c / 9, r / 9, recipe.seed) + 0.3 * random();
    const angle = random() * TAU, distance = 0.35 + random() * 0.5;
    offX[i] = Math.cos(angle) * distance;
    offY[i] = Math.sin(angle) * distance;
    delay[i] = recipe.motion.assemble.spread * (0.6 * vnoise(c / 14, r / 14, recipe.seed + 3) + 0.4 * random());
    const grain = vnoise(c / 3.3, r / 3.3, recipe.seed + 11);
    tex[i] = grain > 0.55 ? (grain - 0.55) / 0.45 : 0;
  }
  const emitters = recipe.motion.drip.map((d, i) => prepareEmitter(d, recipe.seed, i));
  return { recipe, theme, look, cols, rows, fw, fh, ...fieldAt(0), fieldAt, dth, tex, offX, offY, delay, emitters };
}
