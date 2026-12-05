import table from '../glyphs/jetbrains-mono.json';
import { sampleSub, timeForFrame, type Frame } from '../frame';
import type { Scene } from '../scene';
import { asciiMarks, pairOpacity } from './ascii';

export type GlyphTable = { font: string; chars: string; zones: Float32Array | number[] };
export const defaultGlyphTable: GlyphTable = table;
const lineChars = "/\\|-_()',.`^<>[]{}!:;~=+\"";
const EDGE_SPREAD = .14;
const MASK_EDGE = .5;

function lineCandidates(table: GlyphTable) {
  const chars = Array.from(table.chars);
  if (table.zones.length !== chars.length * 6) throw new RangeError('glyphTable.zones: expected six values per character');
  for (const n of table.zones) {
    if (!Number.isFinite(n) || n < 0 || n > 1) throw new RangeError('glyphTable.zones: expected finite values in [0, 1]');
  }
  const candidates = chars.map((char, i) => ({ char, offset: i * 6 })).filter(({ char }) => lineChars.includes(char));
  if (!candidates.length) throw new RangeError('glyphTable.chars: include at least one outline character');
  return candidates;
}

export function outlineMarks(scene: Scene, frame: Frame, table: GlyphTable) {
  const candidates = lineCandidates(table), values = new Float32Array(6);
  const glyphs = asciiMarks(scene, frame), { cols, rows } = glyphs;
  const sub = sampleSub(scene, timeForFrame(frame), cols, rows, 2, 3, true);
  for (let row = 0, i = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, i++) {
      const start = 3 * row * sub.cols + 2 * col;
      let low = 1, high = 0, minMask = 1, maxMask = 0, strongest = start;
      for (let z = 0; z < 6; z++) {
        const k = start + (z >> 1) * sub.cols + (z % 2), ink = sub.V[k];
        values[z] = ink;
        low = Math.min(low, ink);
        high = Math.max(high, ink);
        minMask = Math.min(minMask, sub.mask[k]);
        maxMask = Math.max(maxMask, sub.mask[k]);
        if (ink > sub.V[strongest] || (ink === sub.V[strongest] && sub.mask[k] > sub.mask[strongest])) strongest = k;
      }
      if (high - low < EDGE_SPREAD && !(minMask < MASK_EDGE && maxMask >= MASK_EDGE)) continue;
      let best = Infinity;
      for (const { char, offset } of candidates) {
        let distance = 0;
        for (let z = 0; z < 6; z++) distance += (values[z] - table.zones[offset + z]) ** 2;
        if (distance < best) {
          best = distance;
          glyphs.chars[i] = char;
        }
      }
      glyphs.region[i] = sub.R[strongest];
      glyphs.a[i] = pairOpacity(frame, 2 * row * cols + col);
    }
  }
  return glyphs;
}
