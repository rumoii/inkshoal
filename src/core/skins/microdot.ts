import { sampleSub, timeForFrame, type Frame } from '../frame';
import type { Scene } from '../scene';
import { glyphGrid, pairOpacity } from './ascii';
import { bayer4, brailleBits } from './dither';

export function microdotMarks(scene: Scene, frame: Frame) {
  const glyphs = glyphGrid(frame), { cols, rows } = glyphs;
  const sub = sampleSub(scene, timeForFrame(frame), cols, rows, 2, 4);
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      let bits = 0, strongest = 0;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = 2 * col + dx, k = (row * 4 + dy) * sub.cols + x, ink = sub.V[k];
          if (ink <= (bayer4[dy * 4 + x % 4] + .5) / 16 || ink < scene.recipe.skin.thr) continue;
          bits |= brailleBits[dy * 2 + dx];
          if (ink > strongest) {
            strongest = ink;
            glyphs.region[i] = sub.R[k];
          }
        }
      }
      glyphs.chars[i] = String.fromCharCode(0x2800 + bits);
      if (bits) glyphs.a[i] = pairOpacity(frame, 2 * row * cols + col);
    }
  }
  return glyphs;
}
