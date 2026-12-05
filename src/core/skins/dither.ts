import type { Frame } from '../frame';
import type { SquareMarks } from '../marks';
import type { Scene } from '../scene';

export const brailleBits = [1, 8, 2, 16, 4, 32, 64, 128];
export const bayer4 = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
];
const quadrant = [0, 2, 3, 1];
const bayer8 = Array.from({ length: 64 }, (_, i) => {
  const x = i % 8, y = Math.floor(i / 8);
  return 4 * bayer4[(y % 4) * 4 + x % 4] + quadrant[(y >> 2) * 2 + (x >> 2)];
});

export function squareMarks(scene: Scene, frame: Frame): SquareMarks {
  const { cols, rows, V } = frame;
  const x = new Float32Array(V.length), y = new Float32Array(V.length);
  const size = new Float32Array(V.length), a = new Float32Array(V.length), region = new Uint8Array(V.length);
  let n = 0;
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      const threshold = (bayer8[(row % 8) * 8 + col % 8] + .5) / 64;
      if (V[i] < scene.recipe.skin.thr || V[i] <= threshold || frame.a[i] <= 0) continue;
      x[n] = frame.x[i];
      y[n] = frame.y[i];
      size[n] = .78 * scene.look.dotScale;
      a[n] = frame.a[i];
      region[n++] = frame.R[i];
    }
  }
  return { kind: 'squares', cols, rows, n, x: x.subarray(0, n), y: y.subarray(0, n),
    size: size.subarray(0, n), a: a.subarray(0, n), region: region.subarray(0, n) };
}
