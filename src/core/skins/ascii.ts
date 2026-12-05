import type { Frame } from '../frame';
import type { GlyphMarks } from '../marks';
import { DEFAULT_RAMP } from '../recipe';
import type { Scene } from '../scene';

export function asciiMarks(scene: Scene, frame: Frame): GlyphMarks {
  const { cols, V, R } = frame, rows = Math.round(frame.rows / 2);
  const { thr } = scene.recipe.skin, ramp = Array.from(scene.recipe.skin.ramp ?? DEFAULT_RAMP);
  const n = cols * rows, chars = new Array<string>(n), a = new Float32Array(n);
  const region = new Uint8Array(n), bold = new Uint8Array(n);
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      const top = 2 * row * cols + col, bottom = top + cols < V.length ? top + cols : top;
      const ink = (V[top] + V[bottom]) * .5;
      chars[i] = ink < thr ? ' ' : ramp[Math.min(ramp.length - 1, Math.floor(ink * ramp.length))];
      if (chars[i] !== ' ') {
        a[i] = (frame.a[top] + frame.a[bottom]) * .5;
        region[i] = R[V[top] >= V[bottom] ? top : bottom];
      }
    }
  }
  return { kind: 'glyphs', cols, rows, cellAspect: .5, chars, a, region, bold, font: 'mono' };
}
