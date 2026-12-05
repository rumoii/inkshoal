export type GlyphTable = {
  font: string;
  chars: string;
  zones: Float32Array | number[];
};

export const DEFAULT_MONO_FONT =
  "ui-monospace, 'JetBrains Mono', SFMono-Regular, Menlo, Consolas, monospace";

const ASCII_START = 32;
const ASCII_END = 126;
const ASCII_CHARS = (() => {
  let out = '';
  for (let code = ASCII_START; code <= ASCII_END; code++) {
    out += String.fromCharCode(code);
  }
  return out;
})();

const CELL_W = 24;
const CELL_H = 36;
const ZONE_W = CELL_W / 2;
const ZONE_H = CELL_H / 3;
const MEASURE_FONT_SIZE = 28;

const tableCache = new Map<string, GlyphTable>();
let measureCanvas: HTMLCanvasElement | null = null;
let measureCtx: CanvasRenderingContext2D | null = null;

function ensureMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx) return measureCtx;
  if (typeof document === 'undefined') return null;
  measureCanvas = document.createElement('canvas');
  measureCanvas.width = CELL_W;
  measureCanvas.height = CELL_H;
  measureCtx = measureCanvas.getContext('2d', { willReadFrequently: true });
  return measureCtx;
}

export function measureGlyphTableFromContext(
  ctx: Pick<
    CanvasRenderingContext2D,
    'clearRect' | 'fillText' | 'getImageData' | 'font' | 'textAlign' | 'textBaseline' | 'fillStyle'
  >,
  fontStack: string,
): GlyphTable {
  const count = ASCII_CHARS.length;
  const raw = new Float32Array(count * 6);
  let maxZone = 0;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  const fontSpec = `400 ${MEASURE_FONT_SIZE}px ${fontStack}`;

  for (let i = 0; i < count; i++) {
    const ch = ASCII_CHARS[i];
    ctx.clearRect(0, 0, CELL_W, CELL_H);
    ctx.font = fontSpec;
    ctx.fillText(ch, CELL_W * 0.5, CELL_H * 0.5 + 1);
    const data = ctx.getImageData(0, 0, CELL_W, CELL_H).data;
    const base = i * 6;
    for (let zy = 0; zy < 3; zy++) {
      const y0 = zy * ZONE_H;
      const y1 = y0 + ZONE_H;
      for (let zx = 0; zx < 2; zx++) {
        const x0 = zx * ZONE_W;
        const x1 = x0 + ZONE_W;
        let sum = 0;
        for (let y = y0; y < y1; y++) {
          let p = (y * CELL_W + x0) * 4 + 3;
          for (let x = x0; x < x1; x++) {
            sum += data[p];
            p += 4;
          }
        }
        const val = sum / (ZONE_W * ZONE_H * 255);
        raw[base + zy * 2 + zx] = val;
        if (val > maxZone) maxZone = val;
      }
    }
  }

  const zones = new Float32Array(count * 6);
  if (maxZone > 0) {
    for (let i = 0; i < raw.length; i++) {
      const v = raw[i] / maxZone;
      zones[i] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  // Space (index 0, ASCII 32) is always zero ink.
  for (let k = 0; k < 6; k++) zones[k] = 0;

  return {
    font: fontStack,
    chars: ASCII_CHARS,
    zones,
  };
}

export function measureGlyphTable(fontStack: string = DEFAULT_MONO_FONT): GlyphTable {
  const key = fontStack || DEFAULT_MONO_FONT;
  const cached = tableCache.get(key);
  if (cached) return cached;

  const ctx = ensureMeasureContext();
  const table: GlyphTable = ctx
    ? measureGlyphTableFromContext(ctx, key)
    : { font: key, chars: ASCII_CHARS, zones: new Float32Array(ASCII_CHARS.length * 6) };

  tableCache.set(key, table);
  return table;
}

export function invalidateGlyphTableCache(): void {
  tableCache.clear();
}

// Ref-counted FontFaceSet subscription so disconnecting all components leaves zero listeners.
const fontListeners = new Set<() => void>();
let fontsReadyWired = false;
let loadingDoneAttached = false;

function notifyFontChange(): void {
  invalidateGlyphTableCache();
  for (const cb of [...fontListeners]) {
    cb();
  }
}

export function onFontsChanged(cb: () => void): () => void {
  fontListeners.add(cb);

  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (fonts) {
    if (!fontsReadyWired && fonts.ready && typeof fonts.ready.then === 'function') {
      fontsReadyWired = true;
      fonts.ready.then(() => {
        if (fontListeners.size > 0) {
          notifyFontChange();
        }
      }).catch(() => {});
    }
    if (!loadingDoneAttached && typeof fonts.addEventListener === 'function') {
      try {
        fonts.addEventListener('loadingdone', notifyFontChange);
        loadingDoneAttached = true;
      } catch {
        // Ignore environments without FontFaceSet EventTarget support.
      }
    }
  }

  return () => {
    fontListeners.delete(cb);
    if (fontListeners.size === 0 && loadingDoneAttached && fonts && typeof fonts.removeEventListener === 'function') {
      try {
        fonts.removeEventListener('loadingdone', notifyFontChange);
      } catch {
        // Ignore cleanup errors.
      }
      loadingDoneAttached = false;
    }
  };
}
