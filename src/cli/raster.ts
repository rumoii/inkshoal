import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import type { ImageRGBA } from '../core';

type Options = NonNullable<ConstructorParameters<typeof Resvg>[1]>;
type Pixels = ReturnType<InstanceType<typeof Resvg>['render']>;
let ready: Promise<void> | undefined;

async function wasmBytes() {
  try { return await readFile(new URL('./resvg.wasm', import.meta.url)); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return readFile(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'));
  }
}

async function raster<T>(svg: Uint8Array | string, options: Options, read: (image: Pixels) => T): Promise<T> {
  ready ??= initWasm(wasmBytes());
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
  return raster(svg, { fitTo: { mode: 'width', value: 512 } }, image => {
    const data = image.pixels;
    // resvg returns premultiplied RGB. ImageRGBA uses straight RGB, as ffmpeg does.
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha === 0 || alpha === 255) continue;
      for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] * 255 / alpha);
    }
    return { w: image.width, h: image.height, data };
  });
}

export function svgToPNG(svg: string): Promise<Uint8Array> {
  return raster(svg, {}, image => image.asPng());
}
