import { enhanceInk } from './enhance';
import { assemblyProgress, displacement, dripTrail } from './motion';
import { clamp, TAU } from './rng';
import type { Scene } from './scene';

export type Frame = {
  cols: number; rows: number;
  V: Float32Array; H: Float32Array; GX: Float32Array; GY: Float32Array;
  x: Float32Array; y: Float32Array; a: Float32Array;
};

function bilinear(field: Float32Array, i: number, stride: number, ax: number, ay: number) {
  return (field[i] * (1 - ax) + field[i + 1] * ax) * (1 - ay)
    + (field[i + stride] * (1 - ax) + field[i + stride + 1] * ax) * ay;
}

export function sample(scene: Scene, t: number): Frame {
  if (!Number.isFinite(t)) throw new RangeError('t: expected finite seconds');
  t = Math.max(0, t);
  const { cols, rows, fw, fh, recipe } = scene, n = cols * rows;
  const V = new Float32Array(n), H = new Float32Array(n), GX = new Float32Array(n), GY = new Float32Array(n);
  const x = new Float32Array(n), y = new Float32Array(n), a = new Float32Array(n);
  const trail = dripTrail(scene, t), shift = [0, 0];
  const { breath, assemble } = recipe.motion;
  const wave = breath.amp * Math.sin(TAU * t / breath.period);
  const brightness = 1 + 0.035 * wave;
  const assembled = t >= assemble.dur + assemble.spread;
  for (let row = 0, i = 0; row < rows; row++) {
    const v = (row + 0.5) / rows;
    for (let col = 0; col < cols; col++, i++) {
      const u = (col + 0.5) / cols;
      displacement(recipe.motion, u, v, t, wave, shift);
      const fx = clamp((u - shift[0]) * fw - 0.5, 0, fw - 1.001);
      const fy = clamp((v - shift[1]) * fh - 0.5, 0, fh - 1.001);
      const x0 = Math.floor(fx), y0 = Math.floor(fy), k = y0 * fw + x0;
      const ax = fx - x0, ay = fy - y0;
      V[i] = Math.max(clamp(bilinear(scene.Tf, k, fw, ax, ay) * brightness, 0, 1), 0.95 * trail[i]);
      H[i] = Math.max(bilinear(scene.Hf, k, fw, ax, ay) * recipe.hlAmt, trail[i]);
      GX[i] = bilinear(scene.GXf, k, fw, ax, ay);
      GY[i] = bilinear(scene.GYf, k, fw, ax, ay);
      const progress = assembled ? 1 : assemblyProgress(scene, i, t);
      const remaining = (1 - progress) ** 3;
      x[i] = col + 0.5 + scene.offX[i] * cols * remaining;
      y[i] = row + 0.5 + scene.offY[i] * rows * remaining;
      a[i] = progress;
    }
  }
  return { cols, rows, V: enhanceInk(V, GX, GY, cols, scene.look), H, GX, GY, x, y, a };
}
