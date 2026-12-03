import { clamp } from './rng';

export function enhanceInk(ink: Float32Array, gx: Float32Array, gy: Float32Array, cols: number,
  { detail, edge }: { detail: number; edge: number }): Float32Array {
  if (detail === 0 && edge === 0) return ink;
  const rows = ink.length / cols, horizontal = new Float32Array(ink.length);
  for (let row = 0; row < rows; row++) {
    const start = row * cols;
    for (let col = 0; col < cols; col++) {
      const left = Math.max(0, col - 2), right = Math.min(cols - 1, col + 2);
      let sum = 0;
      for (let x = left; x <= right; x++) sum += ink[start + x];
      horizontal[start + col] = sum / (right - left + 1);
    }
  }
  const result = new Float32Array(ink.length);
  for (let row = 0; row < rows; row++) {
    const top = Math.max(0, row - 2), bottom = Math.min(rows - 1, row + 2);
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col, value = ink[i];
      if (value <= 0.003) {
        result[i] = value;
        continue;
      }
      let sum = 0;
      for (let y = top; y <= bottom; y++) sum += horizontal[y * cols + col];
      // Both passes of the prototype box blur store their mean as float32.
      const blur = Math.fround(sum / (bottom - top + 1));
      const gradient = Math.min(1, Math.hypot(gx[i], gy[i]) * 0.5);
      result[i] = clamp(value + detail * (value - blur) + edge * gradient * gradient, 0, 1);
    }
  }
  return result;
}
