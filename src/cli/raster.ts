import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import type { ImageRGBA } from '../core';
import { escapeXML } from '../core/export/svg';

type Options = NonNullable<ConstructorParameters<typeof Resvg>[1]>;
type Pixels = ReturnType<InstanceType<typeof Resvg>['render']>;
let ready: Promise<void> | undefined;
let fonts: Promise<Uint8Array[]> | undefined;

function readFonts() {
  const regular = 'JetBrainsMono-Regular.ttf', bold = 'JetBrainsMono-Bold.ttf';
  const directory = existsSync(new URL('./resvg.wasm', import.meta.url)) ? './'
    : ['../assets/fonts/', '../../assets/fonts/'].find(path => existsSync(new URL(path + regular, import.meta.url)));
  if (!directory) throw new Error('JetBrains Mono fonts missing: restore assets/fonts or rebuild skill/bin');
  return Promise.all([regular, bold].map(file => readFile(new URL(directory + file, import.meta.url))));
}

async function bundledFont() {
  fonts ??= readFonts();
  return { fontBuffers: await fonts, loadSystemFonts: false, defaultFontFamily: 'JetBrains Mono', monospaceFamily: 'JetBrains Mono' };
}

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

export function svgToRGBA(svg: Uint8Array | string, options: Pick<Options, 'font'> = {}): Promise<ImageRGBA> {
  return raster(svg, { ...options, fitTo: { mode: 'width', value: 512 } }, image => {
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

export async function svgToPNG(svg: string): Promise<Uint8Array> {
  return raster(svg, { font: await bundledFont() }, image => image.asPng());
}

export async function titleToRGBA(title: string, weight: 'regular' | 'bold'): Promise<ImageRGBA> {
  if (!title.length || /[^\x20-\x7e]/.test(title)) {
    throw new Error('text: expected printable ASCII; Chinese titles come in a later version');
  }
  const width = 24 + 60 * title.length;
  return svgToRGBA(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="136">`
    + `<text x="12" y="101" xml:space="preserve" font-family="JetBrains Mono" font-size="100" `
    + `font-weight="${weight === 'bold' ? 700 : 400}" fill="white">${escapeXML(title)}</text></svg>`, { font: await bundledFont() });
}
