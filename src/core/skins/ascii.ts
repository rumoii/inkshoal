import type { Frame } from '../frame';
import type { GlyphMarks } from '../marks';
import { DEFAULT_FILL, DEFAULT_RAMP } from '../recipe';
import type { Scene } from '../scene';

export function glyphGrid(frame: Frame): GlyphMarks {
  const cols = frame.cols, rows = Math.round(frame.rows / 2), n = cols * rows;
  return { kind: 'glyphs', cols, rows, cellAspect: .5, chars: new Array<string>(n).fill(' '), a: new Float32Array(n),
    region: new Uint8Array(n), bold: new Uint8Array(n), font: 'mono' };
}

export function pairOpacity(frame: Frame, top: number): number {
  const bottom = top + frame.cols;
  return bottom < frame.a.length ? (frame.a[top] + frame.a[bottom]) * .5 : frame.a[top];
}

export function asciiMarks(scene: Scene, frame: Frame): GlyphMarks {
  const result = glyphGrid(frame), { cols, rows, chars, a, region, bold } = result, { V, R } = frame;
  const { thr } = scene.recipe.skin, ramp = Array.from(scene.recipe.skin.ramp ?? DEFAULT_RAMP);
  const fill = scene.recipe.skin.kind === 'text'
    ? Array.from((scene.recipe.skin.text ?? DEFAULT_FILL).replace(/\r\n|[\x00-\x1f\x7f-\x9f\u2028\u2029]/gu, ' ')) : undefined;
  let cursor = 0;
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      const top = 2 * row * cols + col, bottom = top + cols < V.length ? top + cols : top;
      const ink = (V[top] + V[bottom]) * .5;
      if (ink < thr || (fill && ink === 0)) continue;
      if (fill) {
        chars[i] = fill[cursor++ % fill.length];
        bold[i] = Number(ink >= .65);
      } else {
        chars[i] = ramp[Math.min(ramp.length - 1, Math.floor(ink * ramp.length))];
        if (chars[i] === ' ') continue;
      }
      a[i] = pairOpacity(frame, top) * (fill ? ink ** scene.look.alphaCurve : 1);
      region[i] = R[V[top] >= V[bottom] ? top : bottom];
    }
  }
  return result;
}
