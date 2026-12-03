import { integer, type RecipeField, type Tone } from './recipe';
import { clamp, smooth } from './rng';

export type ImageRGBA = { w: number; h: number; data: Uint8Array };

function resizeOnWhite(img: ImageRGBA) {
  const scale = Math.min(1, 512 / Math.max(img.w, img.h));
  const w = Math.max(8, Math.round(img.w * scale)), h = Math.max(8, Math.round(img.h * scale));
  const rgb = new Uint8Array(w * h * 3);
  const { data } = img;
  function onWhite(pixel: number, channel: number) {
    return 255 + (data[pixel + channel] - 255) * (data[pixel + 3] / 255);
  }
  if (w === img.w && h === img.h) {
    for (let p = 0; p < w * h; p++) {
      for (let c = 0; c < 3; c++) rgb[p * 3 + c] = Math.round(onWhite(p * 4, c));
    }
    return { w, h, rgb };
  }
  for (let y = 0; y < h; y++) {
    const sy = clamp((y + 0.5) * img.h / h - 0.5, 0, img.h - 1), y0 = Math.floor(sy);
    const ay = sy - y0, y1 = Math.min(y0 + 1, img.h - 1);
    for (let x = 0; x < w; x++) {
      const sx = clamp((x + 0.5) * img.w / w - 0.5, 0, img.w - 1), x0 = Math.floor(sx);
      const ax = sx - x0, x1 = Math.min(x0 + 1, img.w - 1);
      for (let c = 0; c < 3; c++) {
        const top = onWhite((y0 * img.w + x0) * 4, c) * (1 - ax) + onWhite((y0 * img.w + x1) * 4, c) * ax;
        const bottom = onWhite((y1 * img.w + x0) * 4, c) * (1 - ax) + onWhite((y1 * img.w + x1) * 4, c) * ax;
        rgb[(y * w + x) * 3 + c] = Math.round(top * (1 - ay) + bottom * ay);
      }
    }
  }
  return { w, h, rgb };
}

function cornerColor(rgb: Uint8Array, w: number, h: number) {
  const k = Math.min(12, w >> 2, h >> 2);
  const sum = [0, 0, 0];
  for (const oy of [0, h - k]) {
    for (const ox of [0, w - k]) {
      for (let y = oy; y < oy + k; y++) {
        for (let x = ox; x < ox + k; x++) {
          const i = (y * w + x) * 3;
          for (let c = 0; c < 3; c++) sum[c] += rgb[i + c];
        }
      }
    }
  }
  return sum.map(v => v / (4 * k * k));
}

function encodeChannel(values: Float32Array): string {
  return encodeBytes(Uint8Array.from(values, value => Math.round(value * 255)));
}

export function encodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export function decodeChannel(encoded: string): Float32Array {
  return Float32Array.from(atob(encoded), c => c.charCodeAt(0) / 255);
}

export function buildField(img: ImageRGBA, opts: { cols: number; tone?: Tone }): RecipeField {
  integer(img.w, 'img.w', 1);
  integer(img.h, 'img.h', 1);
  if (img.data.length !== img.w * img.h * 4) throw new RangeError('img.data: expected w × h RGBA pixels');
  const cols = integer(opts.cols, 'cols', 1);
  const { w, h, rgb } = resizeOnWhite(img);
  const [br, bg, bb] = cornerColor(rgb, w, h);
  const lum = new Float32Array(w * h), mask = new Float32Array(w * h), hl = new Float32Array(w * h);
  for (let p = 0; p < lum.length; p++) {
    const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
    lum[p] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const sat = Math.fround((Math.max(r, g, b) - Math.min(r, g, b)) / 255);
    mask[p] = smooth(0.035, 0.11, Math.hypot(r - br, g - bg, b - bb) / 441);
    hl[p] = smooth(0.14, 0.38, sat) * mask[p];
  }

  const fw = cols * 2, fh = Math.max(4, Math.round(cols * h / w)) * 2;
  const lf = new Float32Array(fw * fh), mf = new Float32Array(fw * fh), hf = new Float32Array(fw * fh);
  const count = new Uint32Array(fw * fh);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y * fh / h) * fw;
    for (let x = 0; x < w; x++) {
      const k = row + Math.floor(x * fw / w), p = y * w + x;
      lf[k] += lum[p];
      mf[k] += mask[p];
      hf[k] += hl[p];
      count[k]++;
    }
  }
  for (let k = 0; k < count.length; k++) {
    if (count[k]) {
      lf[k] /= count[k];
      mf[k] /= count[k];
      hf[k] /= count[k];
    } else {
      const x = Math.floor((k % fw + 0.5) * w / fw);
      const y = Math.floor((Math.floor(k / fw) + 0.5) * h / fh);
      lf[k] = lum[y * w + x];
      mf[k] = mask[y * w + x];
      hf[k] = hl[y * w + x];
    }
  }
  return { w: fw, h: fh, lum: encodeChannel(lf), mask: encodeChannel(mf), hl: encodeChannel(hf) };
}

export function sobel(ink: Float32Array, w: number, h: number) {
  const GXf = new Float32Array(w * h), GYf = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = ink[i - w - 1], b = ink[i - w], c = ink[i - w + 1];
      const left = ink[i - 1], right = ink[i + 1];
      const g = ink[i + w - 1], bottom = ink[i + w], j = ink[i + w + 1];
      GXf[i] = (c + 2 * right + j) - (a + 2 * left + g);
      GYf[i] = (g + 2 * bottom + j) - (a + 2 * b + c);
    }
  }
  return { GXf, GYf };
}
