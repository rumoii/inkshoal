import { describe, expect, it } from 'vitest';
import { parseRecipe, type Colors, type DotMarks, type GlyphMarks, type SquareMarks } from '../src/core/index';
import {
  DEFAULT_MONO_FONT,
  invalidateGlyphTableCache,
  measureGlyphTable,
  measureGlyphTableFromContext,
} from '../src/web/glyphs';
import { computeLayout, drawDots, drawMarks } from '../src/web/render';
import { isMotionStatic } from '../src/web/scene-render';
import { pattern } from './pattern';

interface RecordedCall {
  op: string;
  args: unknown[];
  fillStyle: string;
  globalAlpha: number;
  font: string;
}

function createMockCtx() {
  const calls: RecordedCall[] = [];
  let fillStyle = '#000000';
  let globalAlpha = 1;
  let font = '';
  let fillStyleChanges = 0;

  const ctx = {
    textAlign: 'start',
    textBaseline: 'alphabetic',
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      if (v !== fillStyle) fillStyleChanges++;
      fillStyle = v;
    },
    get globalAlpha() {
      return globalAlpha;
    },
    set globalAlpha(v: number) {
      globalAlpha = v;
    },
    get font() {
      return font;
    },
    set font(v: string) {
      font = v;
    },
    setTransform(...args: unknown[]) {
      calls.push({ op: 'setTransform', args, fillStyle, globalAlpha, font });
    },
    clearRect(...args: unknown[]) {
      calls.push({ op: 'clearRect', args, fillStyle, globalAlpha, font });
    },
    fillRect(...args: unknown[]) {
      calls.push({ op: 'fillRect', args, fillStyle, globalAlpha, font });
    },
    beginPath() {
      calls.push({ op: 'beginPath', args: [], fillStyle, globalAlpha, font });
    },
    moveTo(...args: unknown[]) {
      calls.push({ op: 'moveTo', args, fillStyle, globalAlpha, font });
    },
    arc(...args: unknown[]) {
      calls.push({ op: 'arc', args, fillStyle, globalAlpha, font });
    },
    fill(...args: unknown[]) {
      calls.push({ op: 'fill', args, fillStyle, globalAlpha, font });
    },
    fillText(...args: unknown[]) {
      calls.push({ op: 'fillText', args, fillStyle, globalAlpha, font });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    calls,
    get fillStyleChanges() {
      return fillStyleChanges;
    },
  };
}

const baseColors: Colors = {
  bg: '#17151c',
  ink: '#ece6f5',
  hl: '#b49cff',
  invert: false,
};

describe('drawMarks renderer', () => {
  it('draws dots identically to drawDots when regions are absent and supports region colors', () => {
    const layout = computeLayout(200, 100, 1, 20, 10);
    const dotMarks: DotMarks = {
      kind: 'dots',
      cols: 20,
      rows: 10,
      n: 3,
      x: new Float32Array([1.5, 5.5, 10.5]),
      y: new Float32Array([2.5, 4.5, 6.5]),
      r: new Float32Array([0.4, 0.3, 0.5]),
      a: new Float32Array([0.9, 0.9, 0.5]),
      hl: new Uint8Array([0, 1, 0]),
      region: new Uint8Array([1, 2, 2]),
    };

    const a = createMockCtx();
    drawDots(a.ctx, dotMarks, baseColors, layout);
    const b = createMockCtx();
    drawMarks(b.ctx, dotMarks, layout, baseColors);
    expect(b.calls).toEqual(a.calls);

    // With region colors, non-highlight dots pick palette.regions[r] ?? ink, highlight keeps hl.
    const regional: Colors = { ...baseColors, regions: ['#111111', '#22cc88', '#ff8800'] };
    const c = createMockCtx();
    drawMarks(c.ctx, dotMarks, layout, regional, { background: false });
    expect(c.calls.some((call) => call.op === 'clearRect')).toBe(true);
    expect(c.calls.some((call) => call.op === 'fillRect')).toBe(false);
    const fillStyles = c.calls.filter((call) => call.op === 'fill').map((call) => call.fillStyle);
    expect(fillStyles).toContain('#22cc88'); // region 1
    expect(fillStyles).toContain('#b49cff'); // hl=1
    expect(fillStyles).toContain('#ff8800'); // region 2
  });

  it('draws squares with fillRect, region fallback, and batched fillStyle switches', () => {
    const layout = computeLayout(200, 100, 1, 20, 10, 0);
    const squares: SquareMarks = {
      kind: 'squares',
      cols: 20,
      rows: 10,
      n: 4,
      x: new Float32Array([0.5, 1.5, 2.5, 3.5]),
      y: new Float32Array([0.5, 0.5, 0.5, 0.5]),
      size: new Float32Array([0.8, 0.8, 0.8, 0.8]),
      a: new Float32Array([1, 1, 1, 1]),
      region: new Uint8Array([1, 1, 2, 9]), // 9 falls back to ink
    };
    const colors: Colors = { ...baseColors, regions: ['#000000', '#33aaee', '#ffbb22'] };
    const mock = createMockCtx();
    drawMarks(mock.ctx, squares, layout, colors, { background: false });

    const rects = mock.calls.filter((call) => call.op === 'fillRect');
    expect(rects).toHaveLength(4);
    expect(rects.map((r) => r.fillStyle).sort()).toEqual(['#33aaee', '#33aaee', '#ece6f5', '#ffbb22']);
    // 3 distinct colors -> only 3 fillStyle changes (not 4)
    expect(mock.fillStyleChanges).toBe(3);
    // First square centered at (0.5 * 10, 0.5 * 10) = (5, 5) with side 8 -> (1, 1, 8, 8)
    const first = rects.find((r) => Math.abs((r.args[0] as number) - 1) < 1e-3);
    expect(first).toBeDefined();
    expect(first!.args[0]).toBeCloseTo(1, 4);
    expect(first!.args[1]).toBeCloseTo(1, 4);
    expect(first!.args[2]).toBeCloseTo(8, 4);
    expect(first!.args[3]).toBeCloseTo(8, 4);
  });

  it('draws text glyphs with mono font, bold pass, region colors, and 1x2 cellAspect', () => {
    const layout = computeLayout(200, 100, 1, 20, 10, 0); // cell = 10px
    const glyphs: GlyphMarks = {
      kind: 'glyphs',
      cols: 4,
      rows: 2,
      cellAspect: 0.5,
      chars: ['A', ' ', '#', 'B', ' ', '@', ' ', ' '],
      a: new Float32Array([1, 0, 1, 0.5, 0, 1, 0, 0]),
      region: new Uint8Array([1, 0, 2, 1, 0, 5, 0, 0]),
      bold: new Uint8Array([0, 0, 1, 0, 0, 1, 0, 0]),
      font: 'mono',
    };
    const colors: Colors = { ...baseColors, regions: ['#000000', '#44dd99', '#ff6644'] };
    const mock = createMockCtx();
    drawMarks(mock.ctx, glyphs, layout, colors, { background: false });

    const texts = mock.calls.filter((call) => call.op === 'fillText');
    expect(texts).toHaveLength(4);
    const regular = texts.filter((t) => t.font.startsWith('400 '));
    const bold = texts.filter((t) => t.font.startsWith('700 '));
    expect(regular).toHaveLength(2);
    expect(bold).toHaveLength(2);
    expect(regular[0].font).toContain(DEFAULT_MONO_FONT);
    expect(bold.find((t) => t.args[0] === '#')?.fillStyle).toBe('#ff6644');
    expect(bold.find((t) => t.args[0] === '@')?.fillStyle).toBe(baseColors.ink);

    // Verify 1x2 aspect: cellW = 10, cellH = 20 -> row 0 cy and row 1 cy differ by 20px
    const row0 = texts.find((t) => t.args[0] === 'A')!;
    const row1 = texts.find((t) => t.args[0] === '@')!;
    expect((row1.args[2] as number) - (row0.args[2] as number)).toBeCloseTo(20, 5);
  });

  it('draws U+2800..U+28FF braille characters as 2x4 dots instead of fillText', () => {
    const layout = computeLayout(200, 100, 1, 20, 10, 0); // cell = 10px -> cellW=10, cellH=20
    const glyphs: GlyphMarks = {
      kind: 'glyphs',
      cols: 4,
      rows: 1,
      cellAspect: 0.5,
      chars: ['\u2800', '\u2801', '\u2880', '\u28ff'],
      a: new Float32Array([1, 1, 1, 1]),
      region: new Uint8Array([1, 1, 2, 1]),
      bold: new Uint8Array([0, 0, 0, 0]),
      font: 'mono',
    };
    const colors: Colors = { ...baseColors, regions: ['#000000', '#38bdf8', '#f472b6'] };
    const mock = createMockCtx();
    drawMarks(mock.ctx, glyphs, layout, colors, { background: false });

    // Braille MUST NOT call fillText!
    expect(mock.calls.filter((call) => call.op === 'fillText')).toHaveLength(0);
    // Expected dots: 0 (0x2800) + 1 (0x2801) + 1 (0x2880) + 8 (0x28ff) = 10 dots
    const arcs = mock.calls.filter((call) => call.op === 'arc');
    expect(arcs).toHaveLength(10);

    // Check 0x2801 (top-left dot of cell col=1) vs 0x2880 (bottom-right dot of cell col=2)
    const fills = mock.calls.filter((call) => call.op === 'fill');
    expect(fills.map((f) => f.fillStyle).sort()).toEqual(['#38bdf8', '#f472b6']);

    const dot01 = arcs[0]; // col 1, dx=0, dy=0
    const dot80 = arcs[9]; // col 2 (in separate bucket #f472b6), dx=1, dy=3
    // Cell width = 10 -> subW = 5; Cell height = 20 -> subH = 5
    // Relative to cell col=1 left: dx=0 -> +2.5, dy=0 -> +2.5
    // Relative to cell col=2 left (+10): dx=1 -> +7.5, dy=3 -> +17.5
    expect((dot80.args[0] as number) - (dot01.args[0] as number)).toBeCloseTo(15, 5);
    expect((dot80.args[1] as number) - (dot01.args[1] as number)).toBeCloseTo(15, 5);
  });
});

describe('browser glyph table measurement', () => {
  it('measures ASCII 32..126 into normalized 6-zone row-major vectors and caches by font', () => {
    const W = 24;
    const H = 36;
    const buf = new Uint8ClampedArray(W * H * 4);
    const fakeCtx = {
      font: '',
      textAlign: 'center' as CanvasTextAlign,
      textBaseline: 'middle' as CanvasTextBaseline,
      fillStyle: '#ffffff',
      clearRect() {
        buf.fill(0);
      },
      fillText(ch: string) {
        if (ch === ' ') return;
        // Paint top-left zone for '^' and all zones for '@'
        const maxX = ch === '@' ? W : W / 2;
        const maxY = ch === '@' ? H : H / 3;
        for (let y = 0; y < maxY; y++) {
          for (let x = 0; x < maxX; x++) {
            buf[(y * W + x) * 4 + 3] = 255;
          }
        }
      },
      getImageData() {
        return { data: buf } as unknown as ImageData;
      },
    };

    const table = measureGlyphTableFromContext(fakeCtx, DEFAULT_MONO_FONT);
    expect(table.font).toBe(DEFAULT_MONO_FONT);
    expect(table.chars.length).toBe(95);
    expect(table.chars[0]).toBe(' ');
    expect(table.chars[94]).toBe('~');
    expect(table.zones.length).toBe(95 * 6);

    // Space must be all zero
    for (let k = 0; k < 6; k++) expect(table.zones[k]).toBe(0);
    // '@' (ASCII 64 -> index 32) fills all 6 zones to 1
    const atBase = ('@'.charCodeAt(0) - 32) * 6;
    for (let k = 0; k < 6; k++) expect(table.zones[atBase + k]).toBeCloseTo(1, 5);
    // '^' fills only top-left zone (zone 0)
    const caretBase = ('^'.charCodeAt(0) - 32) * 6;
    expect(table.zones[caretBase + 0]).toBeCloseTo(1, 5);
    expect(table.zones[caretBase + 1]).toBe(0);
    expect(table.zones[caretBase + 5]).toBe(0);

    // Caching check
    invalidateGlyphTableCache();
    const t1 = measureGlyphTable('custom-mono');
    const t2 = measureGlyphTable('custom-mono');
    expect(t1).toBe(t2);
    invalidateGlyphTableCache();
    const t3 = measureGlyphTable('custom-mono');
    expect(t3).not.toBe(t1);
  });
});

describe('isMotionStatic', () => {
  it('treats source.gen.speed > 0 as animated and speed === 0 as static', () => {
    const stillWave = parseRecipe({
      inkshoal: 1,
      seed: 1,
      grid: { cols: 20, rows: 10 },
      source: { name: 'wave', gen: { type: 'wave', speed: 0 } },
      tone: { black: 0.06, white: 0.9, gamma: 1.2 },
      skin: { kind: 'ascii', thr: 0.015, dotScale: 1, alphaCurve: 0.7 },
      palette: {
        dark: { bg: '#17151c', ink: '#ece6f5', hl: '#b49cff', invert: false },
        paper: { bg: '#ece8df', ink: '#1d1a24', hl: '#6b45d6', invert: true },
      },
      theme: 'dark',
    });
    expect(isMotionStatic(stillWave)).toBe(true);

    const flowWave = parseRecipe({
      ...stillWave,
      source: { name: 'wave', gen: { type: 'wave', speed: 1 } },
    });
    expect(isMotionStatic(flowWave)).toBe(false);

    const staticImage = parseRecipe({
      ...pattern(),
      motion: { breath: { amp: 0 }, sway: [], drip: [], assemble: { dur: 0, spread: 0 } },
    });
    expect(isMotionStatic(staticImage)).toBe(true);

    const breathingImage = parseRecipe({
      ...pattern(),
      motion: { breath: { amp: 1, period: 10 }, sway: [], drip: [], assemble: { dur: 0, spread: 0 } },
    });
    expect(isMotionStatic(breathingImage)).toBe(false);
  });
});
