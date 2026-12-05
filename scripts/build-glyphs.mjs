import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

const font = 'JetBrains Mono';
const bytes = await readFile(new URL('../assets/fonts/JetBrainsMono-Regular.ttf', import.meta.url));
const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
await initWasm(readFile(wasm));
const chars = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const zones = [];
// A 60 px em advances 36 px in this face. Match the exporter’s 1:2 cell and baseline.
for (const char of chars) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="72"><text x="0" y="56.4"`
    + ` font-family="${font}" font-size="60">&#${char.codePointAt(0)};</text></svg>`;
  const renderer = new Resvg(svg, { font: { fontBuffers: [bytes], loadSystemFonts: false } });
  try {
    const image = renderer.render();
    try {
      const pixels = image.pixels, sums = [0, 0, 0, 0, 0, 0];
      for (let y = 0; y < 72; y++) {
        for (let x = 0; x < 36; x++) sums[2 * Math.floor(y / 24) + Math.floor(x / 18)] += pixels[(y * 36 + x) * 4 + 3];
      }
      zones.push(...sums.map(sum => Number((sum / (18 * 24 * 255)).toFixed(6))));
    } finally { image.free(); }
  } finally { renderer.free(); }
}
const output = process.argv[2] ?? fileURLToPath(new URL('../src/core/glyphs/jetbrains-mono.json', import.meta.url));
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ font, chars, zones }));
