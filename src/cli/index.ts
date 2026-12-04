#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { buildField, createScene, dots, parseRecipe, resampleRecipe, sample, serializeRecipe, stillTime, toSVG, toText,
  type Recipe, type SVGOptions } from '../core';
import { applyRecipeOptions, fits, interactionPresets, isObject, mergePatch, motionPresets, optionGroups, selectWord,
  type RecipeOptions } from '../core/presets';
import { DEFAULT_HL_AMT, DEFAULT_PALETTE, DEFAULT_SKIN, DEFAULT_TEXTURE, integer } from '../core/recipe';
import { decodeImage } from './ffmpeg';
import { renderHTML } from './html';
import { svgToPNG, svgToRGBA } from './raster';

const output = { type: 'string', short: 'o' } as const;
const string = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const recipeOptions = {
  'motion-preset': string, interact: string, 'interact-strength': string, ripple: flag, 'no-ripple': flag,
  theme: string, ink: string, bg: string, hl: string, 'dot-size': string, texture: string, controls: string, patch: string,
};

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

function readObject(file: string, option: string): Record<string, unknown> {
  let value: unknown;
  try { value = JSON.parse(readFileSync(file, 'utf8')); }
  catch (err) { throw new Error(`${option}: use a readable JSON file (${err instanceof Error ? err.message : err})`); }
  if (!isObject(value)) throw new Error(option + ': expected a JSON object');
  return value;
}

function configure(base: Record<string, unknown>, values: RecipeOptions & { patch?: string },
  explicitControls = Object.hasOwn(base, 'controls')) {
  const edited = applyRecipeOptions(base, values);
  const patch = values.patch === undefined ? {} : readObject(values.patch, '--patch');
  return {
    recipe: parseRecipe(mergePatch(edited, patch)),
    saveControls: explicitControls || values.controls !== undefined || Object.hasOwn(patch, 'controls'),
  };
}

function forFile(recipe: Recipe, saveControls: boolean): Recipe {
  // v1 encodes an implicit true by omitting controls. Keep explicit on and off in the file.
  return saveControls ? recipe : { ...recipe, controls: undefined };
}

async function ingest(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    ...recipeOptions, output, cols: string, seed: string, motion: string, black: string, white: string, gamma: string,
  } });
  const { input, out } = paths(positionals, values.output);
  const cols = integer(numberOption(values.cols, 140, '--cols'), '--cols', 1);
  const seed = integer(numberOption(values.seed, 7, '--seed'), '--seed');
  const overrides: Record<string, unknown> = {};
  for (const key of ['black', 'white', 'gamma'] as const) {
    if (values[key] !== undefined) overrides[key] = numberOption(values[key], 0, '--' + key);
  }
  const baseMotion = motionPresets.still.value;
  const motion = values.motion === undefined ? baseMotion : mergePatch(baseMotion, readObject(values.motion, '--motion'));
  const img = extname(input).toLowerCase() === '.svg' ? await svgToRGBA(readFileSync(input)) : decodeImage(input);
  const field = buildField(img, { cols });
  const { recipe, saveControls } = configure({
    inkshoal: 1, seed, grid: { cols, rows: field.h / 2 }, field, skin: DEFAULT_SKIN,
    tone: overrides, palette: DEFAULT_PALETTE, theme: 'dark', motion, source: { name: basename(input) },
    hlAmt: DEFAULT_HL_AMT, texture: DEFAULT_TEXTURE,
    interaction: { mode: 'none', ripple: false, ...interactionPresets.none.value }, controls: true,
  }, values, false);
  writeOutput(out, serializeRecipe(forFile(recipe, saveControls)));
  console.log(`${out} (${recipe.grid.cols} × ${recipe.grid.rows} cells)`);
}

async function render(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    ...recipeOptions, output, t: string, 'cell-px': string, cols: string, text: string, title: string,
    transparent: flag, size: string, fit: string,
  } });
  const { input, out } = paths(positionals, values.output);
  const ext = extname(out).toLowerCase();
  if (!['.svg', '.png', '.html', '.txt'].includes(ext)) throw new Error('-o: expected an .svg, .png, .html or .txt filename');
  if (existsSync(out) && !relative(realpathSync(input), realpathSync(out))) {
    throw new Error('-o: choose an output path different from the input recipe');
  }
  if (ext === '.html' || ext === '.txt') {
    const imageOption = (['transparent', 'size', 'fit'] as const).find(key => values[key] !== undefined);
    if (imageOption) throw new Error(`--${imageOption}: choose an .svg or .png output`);
  }
  const { recipe: original, saveControls } = configure(readObject(input, 'input recipe'), values);
  const recipe = resampleRecipe(original, numberOption(values.cols, original.grid.cols, '--cols'));
  const theme = recipe.theme;
  if (ext === '.html') {
    writeOutput(out, renderHTML(forFile(recipe, saveControls), values.title));
    console.log(out);
    return;
  }
  const t = numberOption(values.t, stillTime(recipe), '--t');
  const svgOptions: Omit<SVGOptions, 'theme'> = { background: !values.transparent };
  if (values['cell-px'] !== undefined) svgOptions.cellPx = numberOption(values['cell-px'], 6, '--cell-px');
  if (values.size !== undefined) {
    const match = /^(\d+)x(\d+)$/.exec(values.size);
    if (!match) throw new Error('--size: use WIDTHxHEIGHT in pixels, for example 512x512');
    svgOptions.size = { width: Number(match[1]), height: Number(match[2]) };
  }
  if (values.fit !== undefined) svgOptions.fit = selectWord(fits, values.fit, '--fit');
  const artwork = values.transparent ? { ...recipe, texture: { ...recipe.texture, on: false } } : recipe;
  if (theme === 'auto' && ext === '.svg') {
    writeOutput(out, toSVG(artwork, t, { ...svgOptions, theme }));
    console.log(`${out} (dark + paper)`);
    return;
  }
  const scene = createScene(artwork, { theme: theme === 'auto' ? 'dark' : theme });
  const frame = sample(scene, t);
  if (ext === '.txt') {
    const mode = values.text ?? 'braille';
    if (mode !== 'braille' && mode !== 'ascii') throw new Error('--text: expected braille or ascii');
    writeOutput(out, toText(scene, frame, { mode }));
    console.log(`${out} (${scene.cols} columns, ${mode})`);
    return;
  }
  const list = dots(scene, frame);
  const svg = toSVG(scene, list, svgOptions);
  writeOutput(out, ext === '.png' ? await svgToPNG(svg) : svg);
  console.log(`${out} (${list.n} dots)`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'ingest') return ingest(args);
  if (command === 'render') return render(args);
  if (command === 'options') {
    const { values } = parseArgs({ args, options: { json: flag } });
    const groups = optionGroups();
    if (values.json) console.log(JSON.stringify(groups, null, 2));
    else for (const [group, entries] of Object.entries(groups)) {
      console.log(group);
      for (const [name, entry] of Object.entries(entries)) {
        console.log(`  ${name}  ${entry.description}`);
        for (const [word, desc] of Object.entries(entry.values ?? {})) console.log(`    ${word}  ${desc}`);
      }
    }
    return;
  }
  throw new Error('Usage: inkshoal ingest <image> -o <recipe.json> | render <recipe.json> -o <out.svg|out.png|out.html|out.txt> | options [--json]');
}

main().catch((err: unknown) => {
  console.error((err instanceof Error ? err.message : String(err)).replace(/[\r\n]+/g, ' '));
  process.exitCode = 1;
});
