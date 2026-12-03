import type { Colors, DotList } from '../core/index';

export interface Layout {
  dpr: number;
  width: number;
  height: number;
  originX: number;
  originY: number;
  cell: number;
}

const LEVELS = 14;
const BUCKETS = LEVELS * 2;
const MARGIN_RATIO = 0.06;
const MIN_RADIUS_PX = 0.35;
const TAU = Math.PI * 2;

const paths: (Path2D | null)[] = new Array(BUCKETS).fill(null);

export function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

export function computeLayout(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  cols: number,
  rows: number,
): Layout {
  const safeDpr = Math.min(2, Math.max(1, dpr || 1));
  const width = Math.max(1, Math.round(cssWidth * safeDpr));
  const height = Math.max(1, Math.round(cssHeight * safeDpr));
  const availW = width * (1 - MARGIN_RATIO * 2);
  const availH = height * (1 - MARGIN_RATIO * 2);
  const cell = Math.min(availW / cols, availH / rows);
  const drawW = cell * cols;
  const drawH = cell * rows;
  return {
    dpr: safeDpr,
    width,
    height,
    originX: (width - drawW) * 0.5,
    originY: (height - drawH) * 0.5,
    cell,
  };
}

export function drawDots(
  ctx: CanvasRenderingContext2D,
  list: DotList,
  palette: Colors,
  layout: Layout,
): void {
  const { width, height, originX, originY, cell } = layout;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  paths.fill(null);

  const { n, x, y, r, a, hl } = list;
  for (let i = 0; i < n; i++) {
    const level = Math.min(LEVELS - 1, (a[i] * LEVELS) | 0);
    const bucket = (level << 1) | hl[i];
    let path = paths[bucket];
    if (path === null) {
      path = new Path2D();
      paths[bucket] = path;
    }
    const cx = originX + x[i] * cell;
    const cy = originY + y[i] * cell;
    const radius = Math.max(MIN_RADIUS_PX, r[i] * cell);
    path.moveTo(cx + radius, cy);
    path.arc(cx, cy, radius, 0, TAU);
  }

  for (let k = 0; k < BUCKETS; k++) {
    const path = paths[k];
    if (path === null) continue;
    ctx.globalAlpha = ((k >> 1) + 0.5) / LEVELS;
    ctx.fillStyle = (k & 1) ? palette.hl : palette.ink;
    ctx.fill(path);
    paths[k] = null;
  }

  ctx.globalAlpha = 1;
}
