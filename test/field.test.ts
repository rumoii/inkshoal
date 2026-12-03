import { expect, it } from 'vitest';
import { buildField, sobel } from '../src/core/field';

function circle(w: number, h: number, bg: number, center: number) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fill = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) < h / 4 ? center : bg;
      data.set([fill, fill, fill, 255], (y * w + x) * 4);
    }
  }
  return { w, h, data };
}

it('masks the four corners and keeps the center of a 64 × 64 circle', () => {
  const img = circle(64, 64, 12, 192);
  const field = buildField(img, { cols: 12 });
  expect(field).toMatchObject({ w: 24, h: 24 });
  const lum = Buffer.from(field.lum, 'base64'), mask = Buffer.from(field.mask, 'base64');
  expect(mask).toHaveLength(576);
  for (const i of [0, 23, 552, 575]) expect([lum[i], mask[i]]).toEqual([12, 0]);
  expect([lum[12 * 24 + 12], mask[12 * 24 + 12]]).toEqual([192, 255]);
  expect(field).not.toHaveProperty('ink');
  expect(Buffer.from(field.hl, 'base64').every(v => v === 0)).toBe(true);
  expect(buildField(img, { cols: 12 })).toEqual(field);
});

it('composites transparency over white when one corner is opaque', () => {
  const img = circle(64, 64, 255, 0);
  const expected = buildField(img, { cols: 16 });
  for (let i = 4; i < img.data.length; i += 4) {
    if (img.data[i] === 255) img.data.set([192, 26, 14, 0], i);
  }
  expect(buildField(img, { cols: 16, tone: { black: 0, white: 1, gamma: 2 } })).toEqual(expected);
  const i = 16 * 32 + 16;
  expect(Buffer.from(expected.lum, 'base64')[i]).toBe(0);
  expect(Buffer.from(expected.mask, 'base64')[i]).toBe(255);
});

it('requires alpha below 5% at each source corner before resizing', () => {
  const w = 1024, h = 16, data = new Uint8Array(w * h * 4).fill(255);
  const corners = [0, w - 1, (h - 1) * w, w * h - 1];
  const centerMask = () => Buffer.from(buildField({ w, h, data }, { cols: 4 }).mask, 'base64')[4 * 8 + 4];
  for (const p of corners) data[p * 4 + 3] = 12;
  expect(centerMask()).toBe(255);
  for (const p of corners) {
    data[p * 4 + 3] = 13;
    expect(centerMask()).toBe(0);
    data[p * 4 + 3] = 12;
  }
});

it('keeps foreground color separate from partial coverage in averaged and nearest bins', () => {
  const img = circle(16, 16, 255, 255);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 0;
  img.data.set([255, 0, 0, 128], (8 * img.w + 8) * 4);
  const averaged = buildField(img, { cols: 4 }), nearest = buildField(img, { cols: 16 });
  for (const key of ['lum', 'mask', 'hl'] as const) {
    expect(Buffer.from(nearest[key], 'base64')[1]).toBe(0);
  }
  expect([averaged.lum, averaged.mask, averaged.hl].map(s => Buffer.from(s, 'base64')[4 * 8 + 4]))
    .toEqual([54, 32, 32]);
  expect([nearest.lum, nearest.mask, nearest.hl].map(s => Buffer.from(s, 'base64')[17 * 32 + 17]))
    .toEqual([54, 128, 128]);
});

it('resizes alpha and foreground color without picking up RGB from transparent pixels', () => {
  const w = 1024, h = 8, data = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) data.set(p % 2 ? [0, 0, 255, 0] : [255, 0, 0, 128], p * 4);
  data[3] = data[(h - 1) * w * 4 + 3] = 0;
  const field = buildField({ w, h, data }, { cols: 256 });
  expect([field.lum, field.mask, field.hl].map(s => Buffer.from(s, 'base64')[4 * field.w + 20]))
    .toEqual([54, 64, 64]);
});

it('caps the source at 512 before deriving rows and fills bins larger than the source', () => {
  const img = circle(1024, 7, 0, 255);
  expect(buildField(img, { cols: 512 })).toMatchObject({ w: 1024, h: 16 });
  const field = buildField(circle(16, 16, 0, 255), { cols: 24 });
  const mask = Buffer.from(field.mask, 'base64');
  expect(mask[24 * 48 + 24]).toBe(255);
  expect(mask[0]).toBe(0);
});

it('averages per-pixel masked highlights before quantizing each channel', () => {
  const img = circle(16, 16, 0, 0);
  img.data.set([255, 0, 0, 255], (8 * 16 + 8) * 4);
  const field = buildField(img, { cols: 4 });
  const i = 4 * field.w + 4;
  // One opaque red pixel and three background pixels in this 2 × 2 bin.
  expect([field.lum, field.mask, field.hl].map(s => Buffer.from(s, 'base64')[i])).toEqual([14, 64, 64]);
});

it('rebuilds unsigned-byte ink gradients with the prototype Sobel signs and zero border', () => {
  const f = Float32Array.from({ length: 25 }, (_, i) => (i % 5 + 2 * Math.floor(i / 5)) / 16);
  const { GXf, GYf } = sobel(f, 5, 5);
  expect(GXf[12]).toBe(0.5);
  expect(GYf[12]).toBe(1);
  expect([GXf[0], GYf[4], GXf[20], GYf[24]]).toEqual([0, 0, 0, 0]);
});
