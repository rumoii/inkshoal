import { sample, type Frame } from './frame';
import type { Recipe } from './recipe';
import type { Scene } from './scene';
import { asciiMarks } from './skins/ascii';
import { dotMarks, type DotList } from './skins/dots';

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

function pending(kind: string): never {
  throw new Error('style ' + kind + ' is not implemented yet');
}

export function checkExport(recipe: Recipe, extension: string) {
  const kind = recipe.skin.kind;
  if (kind !== 'dots' && kind !== 'ascii') pending(kind);
  if (extension !== '.txt' && (kind !== 'dots' || recipe.source.gen)) {
    throw new Error('style ' + kind + ': ' + extension + ' export comes in a later version; use .txt');
  }
}

export function marksForFrame(scene: Scene, frame: Frame): Marks {
  switch (scene.recipe.skin.kind) {
    case 'dots': return dotMarks(scene, frame);
    case 'ascii': return asciiMarks(scene, frame);
    default: return pending(scene.recipe.skin.kind);
  }
}

export function marks(scene: Scene, t: number): Marks {
  return marksForFrame(scene, sample(scene, t));
}
