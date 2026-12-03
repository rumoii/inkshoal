#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { buildField, createScene, dots, parseRecipe, resampleRecipe, sample, serializeRecipe, stillTime, toSVG, toText } from '../core';
import { DEFAULT_PALETTE, DEFAULT_SKIN, integer, parseTone } from '../core/recipe';
import { decodeImage } from './ffmpeg';
import { renderHTML } from './html';
import { svgToPNG, svgToRGBA } from './raster';

const output = { type: 'string', short: 'o' } as const;

function paths(positionals: string[], out: string | undefined) {
  if (positionals.length !== 1 || !out) throw new Error('Expected one input file and -o <output>');
  return { input: positionals[0], out };
}

function numberOption(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n)) throw new Error(name + ': expected a finite number');
  return n;
}

function writeOutput(out: string, data: string | Uint8Array) {
  const directory = dirname(out);
  mkdirSync(directory, { recursive: true });
  const temporary = join(directory, '.inkshoal-' + randomUUID() + '.tmp');
  const file = openSync(temporary, 'wx');
  try {
    try { writeFileSync(file, data); }
    finally { closeSync(file); }
    renameSync(temporary, out);
  } catch (err) {
    unlinkSync(temporary);
    throw err;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mergePatch(base: unknown, patch: unknown): unknown {
  if (!isObject(base) || !isObject(patch)) return patch;
  const entries = Object.entries(patch).map(([key, value]) =>
    [key, Object.hasOwn(base, key) ? mergePatch(base[key], value) : value]);
  return { ...base, ...Object.fromEntries(entries) };
}

async function ingest(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    output, cols: { type: 'string' }, seed: { type: 'string' }, motion: { type: 'string' }, patch: { type: 'string' },
    black: { type: 'string' }, white: { type: 'string' }, gamma: { type: 'string' },
  } });
  const { input, out } = paths(positionals, values.output);
  const cols = integer(numberOption(values.cols, 140, '--cols'), '--cols', 1);
  const seed = integer(numberOption(values.seed, 7, '--seed'), '--seed');
  const overrides: Record<string, unknown> = {};
  for (const key of ['black', 'white', 'gamma'] as const) {
    if (values[key] !== undefined) overrides[key] = numberOption(values[key], 0, '--' + key);
  }
  const tone = parseTone(overrides);
  const motion = values.motion === undefined ? undefined : JSON.parse(readFileSync(values.motion, 'utf8'));
  const img = extname(input).toLowerCase() === '.svg' ? await svgToRGBA(readFileSync(input)) : decodeImage(input);
  const field = buildField(img, { cols });
  let recipe = parseRecipe({
    inkshoal: 1, seed, grid: { cols, rows: field.h / 2 }, field, skin: DEFAULT_SKIN,
    tone, palette: DEFAULT_PALETTE, theme: 'dark', motion, source: { name: basename(input) },
  });
  if (values.patch !== undefined) {
    const patch: unknown = JSON.parse(readFileSync(values.patch, 'utf8'));
    if (!isObject(patch)) throw new Error('--patch: expected a JSON object');
    recipe = parseRecipe(mergePatch(recipe, patch));
  }
  writeOutput(out, serializeRecipe(recipe));
  console.log(`${out} (${recipe.grid.cols} × ${recipe.grid.rows} cells)`);
}

async function render(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    output, t: { type: 'string' }, theme: { type: 'string' }, 'cell-px': { type: 'string' },
    cols: { type: 'string' }, text: { type: 'string' }, title: { type: 'string' },
  } });
  const { input, out } = paths(positionals, values.output);
  const ext = extname(out).toLowerCase();
  if (!['.svg', '.png', '.html', '.txt'].includes(ext)) throw new Error('-o: expected an .svg, .png, .html or .txt filename');
  const original = parseRecipe(readFileSync(input, 'utf8'));
  const recipe = resampleRecipe(original, numberOption(values.cols, original.grid.cols, '--cols'));
  const theme = values.theme ?? recipe.theme;
  if (theme !== 'dark' && theme !== 'paper' && theme !== 'auto') throw new Error('--theme: expected dark, paper or auto');
  if (ext === '.html') {
    writeOutput(out, renderHTML({ ...recipe, theme }, values.title));
    console.log(out);
    return;
  }
  const t = numberOption(values.t, stillTime(recipe), '--t');
  const cellPx = numberOption(values['cell-px'], 6, '--cell-px');
  if (theme === 'auto' && ext === '.svg') {
    writeOutput(out, toSVG(recipe, t, { theme, cellPx }));
    console.log(`${out} (dark + paper)`);
    return;
  }
  const scene = createScene(recipe, { theme: theme === 'auto' ? 'dark' : theme });
  const frame = sample(scene, t);
  if (ext === '.txt') {
    const mode = values.text ?? 'braille';
    if (mode !== 'braille' && mode !== 'ascii') throw new Error('--text: expected braille or ascii');
    writeOutput(out, toText(scene, frame, { mode }));
    console.log(`${out} (${scene.cols} columns, ${mode})`);
    return;
  }
  const list = dots(scene, frame);
  const svg = toSVG(scene, list, { cellPx });
  writeOutput(out, ext === '.png' ? await svgToPNG(svg) : svg);
  console.log(`${out} (${list.n} dots)`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'ingest') return ingest(args);
  if (command === 'render') return render(args);
  throw new Error('Usage: inkshoal ingest <image> -o <recipe.json> | render <recipe.json> -o <out.svg|out.png|out.html|out.txt>');
}

main().catch((err: unknown) => {
  console.error((err instanceof Error ? err.message : String(err)).replace(/[\r\n]+/g, ' '));
  process.exitCode = 1;
});
