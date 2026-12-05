import type { Colors, DotList, DotMarks, GlyphMarks, Marks, SquareMarks } from '../core/index';
import { DEFAULT_MONO_FONT } from './glyphs';

export interface Layout {
  dpr: number;
  width: number;
  height: number;
  originX: number;
  originY: number;
  cell: number;
}

export interface GlyphOffsets {
  dx: Float32Array;
  dy: Float32Array;
  cols: number;
  rows: number;
}

export interface DrawMarksOptions {
  background?: boolean;
  font?: string;
  offsets?: GlyphOffsets | null;
}

const LEVELS = 14;
const ALPHA_STEPS = 12;
const MARGIN_RATIO = 0.06;
const MIN_RADIUS_PX = 0.35;
const MIN_SQUARE_PX = 1;
const TAU = Math.PI * 2;
const BRAILLE_BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];

interface NumBucket {
  xs: number[];
  ys: number[];
  rs: number[];
}

interface GlyphBucket {
  xs: number[];
  ys: number[];
  cs: string[];
}

const numPool: NumBucket[] = [];
const glyphPool: GlyphBucket[] = [];

function resetNumBuckets(count: number): NumBucket[] {
  while (numPool.length < count) numPool.push({ xs: [], ys: [], rs: [] });
  for (let i = 0; i < count; i++) {
    numPool[i].xs.length = 0;
    numPool[i].ys.length = 0;
    numPool[i].rs.length = 0;
  }
  return numPool;
}

function resetGlyphBuckets(count: number): GlyphBucket[] {
  while (glyphPool.length < count) glyphPool.push({ xs: [], ys: [], cs: [] });
  for (let i = 0; i < count; i++) {
    glyphPool[i].xs.length = 0;
    glyphPool[i].ys.length = 0;
    glyphPool[i].cs.length = 0;
  }
  return glyphPool;
}

export function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

export function resolveRegionColor(colors: Colors, regionId: number): string {
  const regions = colors.regions;
  return regions && regionId >= 0 && regionId < regions.length && regions[regionId]
    ? regions[regionId]
    : colors.ink;
}

export function computeLayout(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  cols: number,
  rows: number,
  marginRatio: number = MARGIN_RATIO,
): Layout {
  const safeDpr = Math.min(2, Math.max(1, dpr || 1));
  const width = Math.max(1, Math.round(cssWidth * safeDpr));
  const height = Math.max(1, Math.round(cssHeight * safeDpr));
  const cell = Math.min((width * (1 - marginRatio * 2)) / cols, (height * (1 - marginRatio * 2)) / rows);
  return {
    dpr: safeDpr,
    width,
    height,
    originX: (width - cell * cols) * 0.5,
    originY: (height - cell * rows) * 0.5,
    cell,
  };
}

function fillCircles(ctx: CanvasRenderingContext2D, bk: NumBucket): void {
  const { xs, ys, rs } = bk;
  const n = xs.length;
  if (n === 0) return;
  const path = typeof Path2D !== 'undefined' ? new Path2D() : null;
  const target: Path2D | CanvasRenderingContext2D = path ?? (ctx.beginPath(), ctx);
  for (let i = 0; i < n; i++) {
    const cx = xs[i], cy = ys[i], rad = rs[i];
    target.moveTo(cx + rad, cy);
    target.arc(cx, cy, rad, 0, TAU);
  }
  if (path) ctx.fill(path);
  else ctx.fill();
}

function regionColorIdx(regList: string[] | undefined, region: Uint8Array, i: number): number {
  const reg = i < region.length ? region[i] : 0;
  return regList && reg < regList.length && regList[reg] ? 1 + reg : 0;
}

function alphaStep(alpha: number): number {
  return Math.min(ALPHA_STEPS, Math.max(1, Math.round(Math.min(1, alpha) * ALPHA_STEPS)));
}

function drawDotListCore(
  ctx: CanvasRenderingContext2D,
  list: DotList,
  colors: Colors,
  layout: Layout,
  region?: Uint8Array,
): void {
  const { originX, originY, cell } = layout;
  const { n, x, y, r, a, hl } = list;
  const regList = colors.regions;
  const hasRegions = Boolean(regList && regList.length > 0 && region && region.length >= n);
  const totalBuckets = (hasRegions ? 2 + regList!.length : 2) * LEVELS;
  const buckets = resetNumBuckets(totalBuckets);

  for (let i = 0; i < n; i++) {
    if (a[i] <= 0) continue;
    const level = Math.min(LEVELS - 1, Math.max(0, (a[i] * LEVELS) | 0));
    let colorIdx = hl[i] ? 1 : 0;
    if (colorIdx === 0 && hasRegions) {
      const reg = region![i];
      if (reg < regList!.length && regList![reg]) colorIdx = 2 + reg;
    }
    const bk = buckets[colorIdx * LEVELS + level];
    bk.xs.push(originX + x[i] * cell);
    bk.ys.push(originY + y[i] * cell);
    bk.rs.push(Math.max(MIN_RADIUS_PX, r[i] * cell));
  }

  for (let b = 0; b < totalBuckets; b++) {
    const bk = buckets[b];
    if (bk.xs.length === 0) continue;
    const colorIdx = (b / LEVELS) | 0;
    ctx.globalAlpha = (b - colorIdx * LEVELS + 0.5) / LEVELS;
    ctx.fillStyle = colorIdx === 0 ? colors.ink : colorIdx === 1 ? colors.hl : regList![colorIdx - 2];
    fillCircles(ctx, bk);
  }
}

function drawSquaresBranch(
  ctx: CanvasRenderingContext2D,
  marks: SquareMarks,
  layout: Layout,
  colors: Colors,
): void {
  const { originX, originY, cell } = layout;
  const { n, x, y, size, a, region } = marks;
  if (n <= 0) return;

  const regList = colors.regions;
  const totalBuckets = (1 + (regList?.length ?? 0)) * ALPHA_STEPS;
  const buckets = resetNumBuckets(totalBuckets);

  for (let i = 0; i < n; i++) {
    if (a[i] <= 0.01) continue;
    const bk = buckets[regionColorIdx(regList, region, i) * ALPHA_STEPS + alphaStep(a[i]) - 1];
    const side = Math.max(MIN_SQUARE_PX, size[i] * cell);
    const half = side * 0.5;
    bk.xs.push(originX + x[i] * cell - half);
    bk.ys.push(originY + y[i] * cell - half);
    bk.rs.push(side);
  }

  for (let b = 0; b < totalBuckets; b++) {
    const bk = buckets[b];
    const count = bk.xs.length;
    if (count === 0) continue;
    const colorIdx = (b / ALPHA_STEPS) | 0;
    ctx.fillStyle = colorIdx === 0 ? colors.ink : regList![colorIdx - 1];
    ctx.globalAlpha = (b - colorIdx * ALPHA_STEPS + 1) / ALPHA_STEPS;
    for (let j = 0; j < count; j++) {
      const s = bk.rs[j];
      ctx.fillRect(bk.xs[j], bk.ys[j], s, s);
    }
  }
}

function drawGlyphsBranch(
  ctx: CanvasRenderingContext2D,
  marks: GlyphMarks,
  layout: Layout,
  colors: Colors,
  fontStack: string,
  offsets?: GlyphOffsets | null,
): void {
  const { cols, rows, cellAspect, chars, a, region, bold } = marks;
  if (cols <= 0 || rows <= 0 || chars.length === 0) return;

  let cellW = layout.cell;
  let cellH = cellW / (cellAspect > 0 ? cellAspect : 0.5);
  const scale = Math.min(1, layout.width / (cols * cellW), layout.height / (rows * cellH));
  cellW *= scale;
  cellH *= scale;
  const gx0 = (layout.width - cols * cellW) * 0.5;
  const gy0 = (layout.height - rows * cellH) * 0.5;

  const regList = colors.regions;
  const perWeight = (1 + (regList?.length ?? 0)) * ALPHA_STEPS;
  const textBuckets = resetGlyphBuckets(perWeight * 2);
  const brailleBuckets = resetNumBuckets(perWeight);

  const hasOffsets = Boolean(offsets && offsets.cols === cols && offsets.rows === rows);
  const subW = cellW * 0.5;
  const subH = cellH * 0.25;
  const baseBrailleR = Math.max(MIN_RADIUS_PX, Math.min(subW, subH) * 0.36);
  const boldBrailleR = Math.max(MIN_RADIUS_PX, Math.min(subW, subH) * 0.42);

  let hasRegular = false;
  let hasBold = false;
  let hasBraille = false;

  const totalCells = Math.min(cols * rows, chars.length);
  for (let i = 0; i < totalCells; i++) {
    const ch = chars[i];
    if (!ch || ch === ' ' || a[i] <= 0.01) continue;
    const bucketIdx = regionColorIdx(regList, region, i) * ALPHA_STEPS + alphaStep(a[i]) - 1;
    const isBold = i < bold.length && bold[i] !== 0;

    const row = (i / cols) | 0;
    const col = i - row * cols;
    const cellLeft = gx0 + col * cellW + (hasOffsets ? offsets!.dx[i] * cellW : 0);
    const cellTop = gy0 + row * cellH + (hasOffsets ? offsets!.dy[i] * cellW : 0);

    const code = ch.length === 1 ? ch.charCodeAt(0) : 0;
    if (code >= 0x2800 && code <= 0x28ff) {
      const bits = code & 0xff;
      if (bits === 0) continue;
      hasBraille = true;
      const bk = brailleBuckets[bucketIdx];
      const dotR = isBold ? boldBrailleR : baseBrailleR;
      for (let k = 0; k < 8; k++) {
        if (bits & BRAILLE_BITS[k]) {
          bk.xs.push(cellLeft + ((k & 1) + 0.5) * subW);
          bk.ys.push(cellTop + ((k >> 1) + 0.5) * subH);
          bk.rs.push(dotR);
        }
      }
      continue;
    }

    if (isBold) hasBold = true;
    else hasRegular = true;
    const bk = textBuckets[(isBold ? perWeight : 0) + bucketIdx];
    bk.xs.push(cellLeft + cellW * 0.5);
    bk.ys.push(cellTop + cellH * 0.5);
    bk.cs.push(ch);
  }

  if (hasRegular || hasBold) {
    const sizeStr = Math.max(4, cellH * 0.9).toFixed(1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let pass = 0; pass < 2; pass++) {
      if ((pass === 0 && !hasRegular) || (pass === 1 && !hasBold)) continue;
      ctx.font = `${pass ? 700 : 400} ${sizeStr}px ${fontStack}`;
      const base = pass * perWeight;
      for (let b = 0; b < perWeight; b++) {
        const bk = textBuckets[base + b];
        if (bk.xs.length === 0) continue;
        const colorIdx = (b / ALPHA_STEPS) | 0;
        ctx.fillStyle = colorIdx === 0 ? colors.ink : regList![colorIdx - 1];
        ctx.globalAlpha = (b - colorIdx * ALPHA_STEPS + 1) / ALPHA_STEPS;
        for (let j = 0; j < bk.xs.length; j++) ctx.fillText(bk.cs[j], bk.xs[j], bk.ys[j]);
      }
    }
  }

  if (hasBraille) {
    for (let b = 0; b < perWeight; b++) {
      const bk = brailleBuckets[b];
      if (bk.xs.length === 0) continue;
      const colorIdx = (b / ALPHA_STEPS) | 0;
      ctx.fillStyle = colorIdx === 0 ? colors.ink : regList![colorIdx - 1];
      ctx.globalAlpha = (b - colorIdx * ALPHA_STEPS + 1) / ALPHA_STEPS;
      fillCircles(ctx, bk);
    }
  }
}

function beginFrame(ctx: CanvasRenderingContext2D, layout: Layout, colors: Colors, bg: boolean): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (bg) {
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, layout.width, layout.height);
  } else {
    ctx.clearRect(0, 0, layout.width, layout.height);
  }
}

export function drawDots(
  ctx: CanvasRenderingContext2D,
  list: DotList,
  palette: Colors,
  layout: Layout,
): void {
  beginFrame(ctx, layout, palette, true);
  drawDotListCore(ctx, list, palette, layout);
  ctx.globalAlpha = 1;
}

export function drawMarks(
  ctx: CanvasRenderingContext2D,
  marks: Marks,
  layout: Layout,
  colors: Colors,
  options?: DrawMarksOptions,
): void {
  beginFrame(ctx, layout, colors, options?.background !== false);
  if (marks.kind === 'dots') {
    drawDotListCore(ctx, marks as DotMarks, colors, layout, marks.region);
  } else if (marks.kind === 'squares') {
    drawSquaresBranch(ctx, marks, layout, colors);
  } else {
    drawGlyphsBranch(ctx, marks, layout, colors, options?.font ?? DEFAULT_MONO_FONT, options?.offsets);
  }
  ctx.globalAlpha = 1;
}
