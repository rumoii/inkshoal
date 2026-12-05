import { enhanceInk } from './enhance';
import { assemblyProgress, displacement, dripTrail } from './motion';
import { integer } from './recipe';
import { clamp, TAU } from './rng';
import type { Scene } from './scene';

export type Frame = {
  cols: number; rows: number;
  V: Float32Array; H: Float32Array; GX: Float32Array; GY: Float32Array;
  x: Float32Array; y: Float32Array; a: Float32Array; R: Uint8Array;
};
export type SubFrame = Pick<Frame, 'cols' | 'rows' | 'V' | 'R'>;

// A retained frame must resample its own field and motion, even after another seek.
const frameTimes = new WeakMap<Frame, number>();
export function timeForFrame(frame: Frame) {
  return frameTimes.get(frame) ?? 0;
}
export function fieldForFrame(scene: Scene, frame: Frame) {
  return scene.fieldAt(timeForFrame(frame));
}

function bilinear(field: Float32Array, i: number, stride: number, ax: number, ay: number) {
  return (field[i] * (1 - ax) + field[i + 1] * ax) * (1 - ay)
    + (field[i + stride] * (1 - ax) + field[i + stride + 1] * ax) * ay;
}

function seconds(t: number) {
  if (!Number.isFinite(t)) throw new RangeError('t: expected finite seconds');
  return Math.max(0, t);
}

function sampleGrid(scene: Scene, t: number, cols: number, rows: number, subgrid: boolean, mask?: Float32Array) {
  const { fw, fh, recipe } = scene, n = cols * rows;
  const field = scene.fieldAt(t);
  const V = new Float32Array(n), H = new Float32Array(n), GX = new Float32Array(n), GY = new Float32Array(n);
  const R = new Uint8Array(n);
  const trail = dripTrail(scene, t), shift = [0, 0];
  const { breath, sway } = recipe.motion;
  const wave = breath.amp * Math.sin(TAU * t / breath.period);
  const brightness = 1 + 0.035 * wave;
  // The original square-cell sampler stops just inside the last pixel. Subgrids can land on it exactly.
  const maxX = fw - (subgrid ? 1 : 1.001), maxY = fh - (subgrid ? 1 : 1.001);
  for (let row = 0, i = 0; row < rows; row++) {
    const v = (row + 0.5) / rows;
    for (let col = 0; col < cols; col++, i++) {
      const u = (col + 0.5) / cols;
      if (wave || sway.length) displacement(recipe.motion, u, v, t, wave, shift);
      const fx = clamp((u - shift[0]) * fw - 0.5, 0, maxX);
      const fy = clamp((v - shift[1]) * fh - 0.5, 0, maxY);
      const x0 = Math.min(fw - 2, Math.floor(fx)), y0 = Math.min(fh - 2, Math.floor(fy)), k = y0 * fw + x0;
      const ax = fx - x0, ay = fy - y0;
      const drop = trail[subgrid ? Math.floor(v * scene.rows) * scene.cols + Math.floor(u * scene.cols) : i];
      V[i] = Math.max(clamp(bilinear(field.Tf, k, fw, ax, ay) * brightness, 0, 1), 0.95 * drop);
      H[i] = Math.max(bilinear(field.Hf, k, fw, ax, ay) * recipe.hlAmt, drop);
      GX[i] = bilinear(field.GXf, k, fw, ax, ay);
      GY[i] = bilinear(field.GYf, k, fw, ax, ay);
      R[i] = field.Rf[Math.round(fy) * fw + Math.round(fx)];
      if (mask) mask[i] = bilinear(field.Mf, k, fw, ax, ay);
    }
  }
  return { cols, rows, V: enhanceInk(V, GX, GY, cols, scene.look), H, GX, GY, R };
}

export function sample(scene: Scene, t: number): Frame {
  t = seconds(t);
  const { cols, rows } = scene, n = cols * rows;
  const grid = sampleGrid(scene, t, cols, rows, false);
  const x = new Float32Array(n), y = new Float32Array(n), a = new Float32Array(n);
  const { dur, spread } = scene.recipe.motion.assemble, assembled = t >= dur + spread;
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      const progress = assembled ? 1 : assemblyProgress(scene, i, t);
      const remaining = (1 - progress) ** 3;
      x[i] = col + 0.5 + scene.offX[i] * cols * remaining;
      y[i] = row + 0.5 + scene.offY[i] * rows * remaining;
      a[i] = progress;
    }
  }
  const frame = { ...grid, x, y, a };
  frameTimes.set(frame, t);
  return frame;
}

export function sampleSub(scene: Scene, t: number, gridCols: number, gridRows: number, sx: number, sy: number): SubFrame;
export function sampleSub(scene: Scene, t: number, gridCols: number, gridRows: number, sx: number, sy: number,
  withMask: true): SubFrame & { mask: Float32Array };
export function sampleSub(scene: Scene, t: number, gridCols: number, gridRows: number, sx: number, sy: number,
  withMask = false): SubFrame & { mask?: Float32Array } {
  const cols = integer(gridCols, 'gridCols', 1) * integer(sx, 'sx', 1);
  const rows = integer(gridRows, 'gridRows', 1) * integer(sy, 'sy', 1);
  const mask = withMask ? new Float32Array(cols * rows) : undefined;
  const { V, R } = sampleGrid(scene, seconds(t), cols, rows, true, mask);
  return mask ? { cols, rows, V, R, mask } : { cols, rows, V, R };
}
