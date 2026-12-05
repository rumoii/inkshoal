import {
  dots,
  marks,
  sample,
  type DotMarks,
  type Frame,
  type Marks,
  type Recipe,
  type Scene,
  type SkinKind,
} from '../core/index';
import { DEFAULT_MONO_FONT, measureGlyphTable, type GlyphTable } from './glyphs';
import type { Interactor } from './interact';
import { drawMarks, type Layout } from './render';

export type MarksOptions = {
  glyphTable?: GlyphTable;
};

type MarksWithOptions = (scene: Scene, t: number, options?: MarksOptions) => Marks;
const callMarks = marks as unknown as MarksWithOptions;

const EMPTY_REGION = new Uint8Array(0);

export function isMotionStatic(recipe: Recipe): boolean {
  const { breath, sway, drip, assemble } = recipe.motion;
  const genSpeed = recipe.source.gen ? (recipe.source.gen.speed ?? 1) : 0;
  return (
    genSpeed === 0 &&
    breath.amp === 0 &&
    sway.length === 0 &&
    !drip.some((item) => item.rate > 0) &&
    assemble.dur + assemble.spread === 0
  );
}

export function isInteractionNone(recipe: Recipe): boolean {
  return recipe.interaction.mode === 'none' && recipe.interaction.ripple === false;
}

export function isGlyphSkin(kind: SkinKind): boolean {
  return kind !== 'dots' && kind !== 'squares';
}

function collectDotRegions(scene: Scene, frame: Frame, expectedN: number): Uint8Array {
  const { skin, texture } = scene.recipe;
  const { alphaCurve } = scene.look;
  const size = frame.V.length;
  const region = new Uint8Array(expectedN);
  let n = 0;
  for (let i = 0; i < size && n < expectedN; i++) {
    let alpha: number;
    const ink = frame.V[i];
    if (ink >= skin.thr && ink > 0.003) {
      alpha = Math.pow(ink, alphaCurve);
    } else if (texture.on && scene.tex[i] > 0) {
      alpha = texture.amt * scene.tex[i];
    } else {
      continue;
    }
    if (frame.a[i] * alpha < 0.02) continue;
    region[n++] = frame.R[i];
  }
  return region;
}

export interface RenderSceneOptions {
  background?: boolean;
  font?: string;
}

export function renderSceneFrame(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  layout: Layout,
  interactor: Interactor | null,
  interactDt: number,
  nowSec: number,
  options?: RenderSceneOptions,
): void {
  const palette = scene.recipe.palette[scene.theme];
  const interactive = interactor !== null && interactor.needsApply();
  const fontStack = options?.font ?? DEFAULT_MONO_FONT;

  if (scene.recipe.skin.kind === 'dots' && interactive) {
    const frame = sample(scene, t);
    interactor.apply(frame, interactDt, nowSec);
    const list = dots(scene, frame);
    const region =
      palette.regions && palette.regions.length > 0
        ? collectDotRegions(scene, frame, list.n)
        : EMPTY_REGION;
    const dotMarks: DotMarks = {
      kind: 'dots',
      cols: scene.cols,
      rows: scene.rows,
      ...list,
      region,
    };
    drawMarks(ctx, dotMarks, layout, palette, {
      background: options?.background,
      font: fontStack,
    });
    return;
  }

  const marksOpts: MarksOptions | undefined = isGlyphSkin(scene.recipe.skin.kind)
    ? { glyphTable: measureGlyphTable(fontStack) }
    : undefined;
  const m = callMarks(scene, t, marksOpts);
  const offsets = interactive ? interactor.applyMarks(m, interactDt, nowSec) : null;
  drawMarks(ctx, m, layout, palette, {
    background: options?.background,
    font: fontStack,
    offsets,
  });
}
