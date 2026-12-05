import { sample, type Frame } from './frame';
import type { Recipe } from './recipe';
import type { Scene } from './scene';
import { asciiMarks } from './skins/ascii';
import { dotMarks, type DotList } from './skins/dots';
import { squareMarks } from './skins/dither';
import { microdotMarks } from './skins/microdot';
import { defaultGlyphTable, outlineMarks, type GlyphTable } from './skins/outline';

export type DotMarks = DotList & { kind: 'dots'; cols: number; rows: number; region: Uint8Array };
export type SquareMarks = {
  kind: 'squares'; cols: number; rows: number; n: number;
  x: Float32Array; y: Float32Array; size: Float32Array; a: Float32Array; region: Uint8Array;
};
export type GlyphMarks = {
  kind: 'glyphs'; cols: number; rows: number; cellAspect: number; chars: string[];
  a: Float32Array; region: Uint8Array; bold: Uint8Array; font: 'mono';
};
export type Marks = DotMarks | SquareMarks | GlyphMarks;

export function checkExport(recipe: Recipe, extension: string) {
  const kind = recipe.skin.kind;
  if (extension === '.html' && (kind !== 'dots' || recipe.source.gen)) {
    throw new Error('style ' + kind + ': ' + extension + ' export comes in a later version; use .txt');
  }
  if ((extension === '.svg' || extension === '.png') && kind === 'text' && /[^\x00-\x7f]/u.test(recipe.skin.text ?? '')) {
    throw new Error('non-ASCII fill text: SVG/PNG export comes in a later version; use .txt or the web component');
  }
}

export function marksForFrame(scene: Scene, frame: Frame, opts?: { glyphTable?: GlyphTable }): Marks {
  switch (scene.recipe.skin.kind) {
    case 'dots': return dotMarks(scene, frame);
    case 'squares': return squareMarks(scene, frame);
    case 'ascii':
    case 'text': return asciiMarks(scene, frame);
    case 'ascii-outline': return outlineMarks(scene, frame, opts?.glyphTable ?? defaultGlyphTable);
    case 'microdot': return microdotMarks(scene, frame);
  }
}

export function marks(scene: Scene, t: number, opts?: { glyphTable?: GlyphTable }): Marks {
  return marksForFrame(scene, sample(scene, t), opts);
}
