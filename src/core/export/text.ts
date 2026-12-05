import { enhanceInk } from '../enhance';
import { fieldForFrame, type Frame } from '../frame';
import { marksForFrame } from '../marks';
import type { Scene } from '../scene';

export type TextMode = 'braille' | 'ascii';

const DOT_BITS = [1, 8, 2, 16, 4, 32, 64, 128];
const BAYER = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];
const RAMP = " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

function braille(scene: Scene, frame: Frame): string {
  const { fw, fh } = scene, lines: string[] = [];
  const { Tf, GXf, GYf } = fieldForFrame(scene, frame);
  const ink = enhanceInk(Tf, GXf, GYf, fw, scene.look);
  const thresholds = BAYER.map(rank => Math.max(scene.recipe.skin.thr, (rank + 0.5) / 16));
  for (let y = 0; y < fh; y += 4) {
    let line = '';
    for (let x = 0; x < fw; x += 2) {
      let bits = 0;
      for (let dy = 0; dy < 4 && y + dy < fh; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const value = ink[(y + dy) * fw + x + dx];
          if (value > thresholds[dy * 4 + (x + dx) % 4]) bits |= DOT_BITS[dy * 2 + dx];
        }
      }
      line += String.fromCharCode(0x2800 + bits);
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function ascii(scene: Scene, frame: Frame): string {
  const { cols, rows, V } = frame, lines: string[] = [];
  const threshold = Math.max(scene.recipe.skin.thr, 0.02);
  for (let y = 0; y < rows; y += 2) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const ink = y + 1 < rows ? (V[i] + V[i + cols]) / 2 : V[i];
      line += ink < threshold ? ' ' : RAMP[Math.min(RAMP.length - 1, Math.floor(ink * RAMP.length))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function toText(scene: Scene, frame: Frame, opts: { mode: TextMode } = { mode: 'braille' }): string {
  if (scene.recipe.skin.kind !== 'dots') {
    const m = marksForFrame(scene, frame);
    if (m.kind !== 'glyphs') throw new Error('text export requires glyph marks');
    const lines: string[] = [];
    for (let i = 0; i < m.chars.length; i += m.cols) lines.push(m.chars.slice(i, i + m.cols).join(''));
    return lines.join('\n');
  }
  if (opts.mode === 'braille') return braille(scene, frame);
  if (opts.mode === 'ascii') return ascii(scene, frame);
  throw new RangeError('text mode: expected braille or ascii');
}
