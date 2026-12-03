import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { ImageRGBA } from '../core';

const require = createRequire(import.meta.url);
// The package's CommonJS entry exposes the matching TypeScript declarations.
const { initWasm, Resvg } = require('@resvg/resvg-wasm') as typeof import('@resvg/resvg-wasm', {
  with: { 'resolution-mode': 'require' }
});
type Options = NonNullable<ConstructorParameters<typeof Resvg>[1]>;
type Pixels = ReturnType<InstanceType<typeof Resvg>['render']>;
let ready: Promise<void> | undefined;

async function raster<T>(svg: Uint8Array | string, options: Options, read: (image: Pixels) => T): Promise<T> {
  ready ??= initWasm(readFile(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  await ready;
  const renderer = new Resvg(svg, options);
  try {
    const image = renderer.render();
    try { return read(image); }
    finally { image.free(); }
  } finally {
    renderer.free();
  }
}

export function svgToRGBA(svg: Uint8Array | string): Promise<ImageRGBA> {
  return raster(svg, { fitTo: { mode: 'width', value: 512 }, background: '#ffffff' }, image => ({
    w: image.width, h: image.height, data: image.pixels,
  }));
}

export function svgToPNG(svg: string): Promise<Uint8Array> {
  return raster(svg, {}, image => image.asPng());
}
