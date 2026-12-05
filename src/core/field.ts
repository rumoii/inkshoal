import { integer, type RecipeField, type Tone } from './recipe';
import { clamp, smooth } from './rng';

/** Packed, straight-alpha RGBA bytes in row order. */
export type ImageRGBA = { w: number; h: number; data: Uint8Array };

function resize(img: ImageRGBA, useAlpha: boolean): ImageRGBA {
  const scale = Math.min(1, 512 / Math.max(img.w, img.h));
  const w = Math.max(8, Math.round(img.w * scale)), h = Math.max(8, Math.round(img.h * scale));
  if (useAlpha && w === img.w && h === img.h) return img;
  const rgba = new Uint8Array(w * h * 4);
  const { data } = img;
  const matte = useAlpha ? 0 : 255;
  function channel(pixel: number, c: number) {
    if (c === 3) return data[pixel + 3];
    return matte + (data[pixel + c] - matte) * (data[pixel + 3] / 255);
  }
  if (w === img.w && h === img.h) {
    for (let i = 0; i < rgba.length; i += 4) {
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(channel(i, c));
      rgba[i + 3] = 255;
    }
    return { w, h, data: rgba };
  }
  for (let y = 0; y < h; y++) {
    const sy = clamp((y + 0.5) * img.h / h - 0.5, 0, img.h - 1), y0 = Math.floor(sy);
    const ay = sy - y0, y1 = Math.min(y0 + 1, img.h - 1);
    for (let x = 0; x < w; x++) {
      const sx = clamp((x + 0.5) * img.w / w - 0.5, 0, img.w - 1), x0 = Math.floor(sx);
      const ax = sx - x0, x1 = Math.min(x0 + 1, img.w - 1);
      function interpolate(c: number) {
        const top = channel((y0 * img.w + x0) * 4, c) * (1 - ax) + channel((y0 * img.w + x1) * 4, c) * ax;
        const bottom = channel((y1 * img.w + x0) * 4, c) * (1 - ax) + channel((y1 * img.w + x1) * 4, c) * ax;
        return top * (1 - ay) + bottom * ay;
      }
      // Interpolate premultiplied RGB with alpha, then recover the foreground color.
      const a = useAlpha ? interpolate(3) : 255;
      const unpremultiply = a > 0 ? 255 / a : 0;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) rgba[i + c] = Math.round(interpolate(c) * unpremultiply);
      rgba[i + 3] = Math.round(a);
    }
  }
  return { w, h, data: rgba };
}

function cornerColor(rgba: Uint8Array, w: number, h: number) {
  const k = Math.min(12, w >> 2, h >> 2);
  const sum = [0, 0, 0];
  for (const oy of [0, h - k]) {
    for (const ox of [0, w - k]) {
      for (let y = oy; y < oy + k; y++) {
        for (let x = ox; x < ox + k; x++) {
          const i = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) sum[c] += rgba[i + c];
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

function outlineRegions(mask: Float32Array, w: number, h: number): string {
  const regions = new Uint8Array(mask.length);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      if (Math.round(mask[i] * 255) === 0) continue;
      regions[i] = 1;
      // Two field pixels span one recipe cell. Treat the outside of the image as transparent.
      for (let dy = -2; dy <= 2 && regions[i] === 1; dy++) {
        const reach = 2 - Math.abs(dy), row = y + dy;
        for (let col = x - reach; col <= x + reach; col++) {
          if (row < 0 || row >= h || col < 0 || col >= w || mask[row * w + col] < .5) {
            regions[i] = 2;
            break;
          }
        }
      }
    }
  }
  return encodeBytes(regions);
}

export function buildField(img: ImageRGBA, opts: { cols: number; tone?: Tone; outline?: boolean }): RecipeField {
  integer(img.w, 'img.w', 1);
  integer(img.h, 'img.h', 1);
  if (img.data.length !== img.w * img.h * 4) throw new RangeError('img.data: expected w × h RGBA pixels');
  const cols = integer(opts.cols, 'cols', 1);
  const corners = [0, img.w - 1, (img.h - 1) * img.w, img.w * img.h - 1];
  const useAlpha = corners.every(p => img.data[p * 4 + 3] / 255 < 0.05);
  const { w, h, data } = resize(img, useAlpha);
  const background = useAlpha ? undefined : cornerColor(data, w, h);
  const lum = new Float32Array(w * h), mask = new Float32Array(w * h), hl = new Float32Array(w * h);
  for (let p = 0; p < lum.length; p++) {
    const i = p * 4;
    if (useAlpha && data[i + 3] === 0) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    lum[p] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const sat = Math.fround((Math.max(r, g, b) - Math.min(r, g, b)) / 255);
    mask[p] = background
      ? smooth(0.035, 0.11, Math.hypot(r - background[0], g - background[1], b - background[2]) / 441)
      : data[i + 3] / 255;
    hl[p] = smooth(0.14, 0.38, sat) * mask[p];
  }

  const fw = cols * 2, fh = Math.max(4, Math.round(cols * h / w)) * 2;
  const lf = new Float32Array(fw * fh), mf = new Float32Array(fw * fh), hf = new Float32Array(fw * fh);
  const count = new Uint32Array(fw * fh);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y * fh / h) * fw;
    for (let x = 0; x < w; x++) {
      const k = row + Math.floor(x * fw / w), p = y * w + x;
      lf[k] += useAlpha ? lum[p] * mask[p] : lum[p];
      mf[k] += mask[p];
      hf[k] += hl[p];
      count[k]++;
    }
  }
  for (let k = 0; k < count.length; k++) {
    if (count[k]) {
      const weight = useAlpha ? mf[k] : count[k];
      if (weight > 0) lf[k] /= weight;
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
  const field: RecipeField = { w: fw, h: fh, lum: encodeChannel(lf), mask: encodeChannel(mf), hl: encodeChannel(hf) };
  if (opts.outline) field.region = outlineRegions(mf, fw, fh);
  return field;
}

export function sobel(ink: Float32Array, w: number, h: number,
  GXf = new Float32Array(w * h), GYf = new Float32Array(w * h)) {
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
