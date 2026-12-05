import type { Frame } from '../frame';
import type { DotMarks } from '../marks';
import type { Scene } from '../scene';

export type DotList = {
  n: number;
  x: Float32Array; y: Float32Array; r: Float32Array; a: Float32Array; hl: Uint8Array;
};

// Preserve the public DotList shape while retaining compacted region IDs for the legacy SVG overload.
const legacyRegions = new WeakMap<DotList, Uint8Array>();
export function regionsForDots(list: DotList) {
  return legacyRegions.get(list);
}

export function dots(scene: Scene, frame: Frame): DotList {
  const region = scene.recipe.palette[scene.theme].regions?.length ? new Uint8Array(frame.R.length) : undefined;
  const list = collectDots(scene, frame, region);
  if (region) legacyRegions.set(list, region.subarray(0, list.n));
  return list;
}

export function dotMarks(scene: Scene, frame: Frame): DotMarks {
  const region = new Uint8Array(frame.R.length), list = collectDots(scene, frame, region);
  return { kind: 'dots', cols: scene.cols, rows: scene.rows, ...list, region: region.subarray(0, list.n) };
}

function collectDots(scene: Scene, frame: Frame, region?: Uint8Array): DotList {
  const { skin, texture } = scene.recipe;
  const { dotScale, alphaCurve } = scene.look;
  const size = frame.V.length;
  const x = new Float32Array(size), y = new Float32Array(size);
  const r = new Float32Array(size), a = new Float32Array(size), hl = new Uint8Array(size);
  let n = 0;
  for (let i = 0; i < size; i++) {
    let ink = frame.V[i], alpha: number, highlight = false;
    if (ink >= skin.thr && ink > 0.003) {
      alpha = Math.pow(ink, alphaCurve);
      highlight = frame.H[i] > 0.35;
    } else if (texture.on && scene.tex[i] > 0) {
      ink = 0.16;
      alpha = texture.amt * scene.tex[i];
    } else {
      continue;
    }
    const opacity = frame.a[i] * alpha;
    if (opacity < 0.02) continue;
    x[n] = frame.x[i];
    y[n] = frame.y[i];
    r[n] = ink * 0.5 * dotScale;
    a[n] = opacity;
    hl[n] = Number(highlight);
    if (region) region[n] = frame.R[i];
    n++;
  }
  return { n, x: x.subarray(0, n), y: y.subarray(0, n), r: r.subarray(0, n), a: a.subarray(0, n), hl: hl.subarray(0, n) };
}
