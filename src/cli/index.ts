#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { buildField, createScene, marks, parseRecipe, resampleRecipe, sample, serializeRecipe, stillTime, toSVG, toText,
  type GenSource, type GenType, type Recipe, type RecipeField, type SVGOptions } from '../core';
import { checkExport } from '../core/marks';
import { validParamName } from '../core/expression';
import { applyRecipeOptions, defaultStyles, defaultTones, fits, interactionPresets, isObject, mergePatch, motionPresets, optionGroups, selectWord,
  type RecipeOptions } from '../core/presets';
import { DEFAULT_HL_AMT, DEFAULT_PALETTE, DEFAULT_SKIN, DEFAULT_TEXTURE, DEFAULT_TONE, genTypes, integer } from '../core/recipe';
import { decodeImage } from './ffmpeg';
import { helpText } from './help';
import { VERSION } from './notice';
import { componentName, renderComponent } from './component';
import { pageLanguages, renderHTML } from './html';
import { svgToPNG, svgToRGBA, titleToRGBA } from './raster';

const output = { type: 'string', short: 'o' } as const;
const string = { type: 'string' } as const;
const flag = { type: 'boolean' } as const;
const recipeOptions = {
  'motion-preset': string, interact: string, 'interact-strength': string, ripple: flag, 'no-ripple': flag,
  theme: string, ink: string, bg: string, hl: string, 'dot-size': string, texture: string, controls: string, patch: string,
  style: string, 'fill-text': string, 'fill-file': string,
};
const creationOptions = { ...recipeOptions, output, cols: string, seed: string, black: string, white: string, gamma: string };

function paths(positionals: string[], out: string | undefined) {
  if (positionals.length !== 1 || !out) throw new Error('Expected one input file and -o <output>');
  return { input: positionals[0], out };
}

function requireDistinctOutput(input: string, out: string, kind: string) {
  if (existsSync(input) && existsSync(out) && !relative(realpathSync(input), realpathSync(out))) {
    throw new Error('-o: choose an output path different from the input ' + kind);
  }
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

function configure(base: Record<string, unknown>, values: RecipeOptions & { patch?: string; 'fill-file'?: string },
  explicitControls = Object.hasOwn(base, 'controls')) {
  const file = values['fill-file'];
  if (file !== undefined && values['fill-text'] !== undefined) throw new Error('--fill-file / --fill-text: choose one');
  const edited = applyRecipeOptions(base, file === undefined ? values
    : { ...values, 'fill-text': readFileSync(file, 'utf8').replace(/^\uFEFF/u, '') });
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

function saveNewRecipe(out: string, grid: Recipe['grid'], source: Recipe['source'], field: RecipeField | undefined,
  motion: unknown, values: RecipeOptions & { seed?: string; black?: string; white?: string; gamma?: string; patch?: string },
  category: GenType | 'text' | undefined = source.gen?.type,
  // Paper normally inverts brightness, which suits photos. Drawn sources keep their ink.
  keepInk = category === 'text' || category === 'rain' || category === 'helix' || category === 'loader') {
  const seed = integer(numberOption(values.seed, 7, '--seed'), '--seed');
  const tone = { ...(source.gen ? defaultTones[source.gen.type] : DEFAULT_TONE) };
  for (const key of ['black', 'white', 'gamma'] as const) {
    tone[key] = numberOption(values[key], tone[key], '--' + key);
  }
  const { recipe, saveControls } = configure({
    inkshoal: 1, seed, grid, ...(field ? { field } : {}), skin: category ? { ...DEFAULT_SKIN, kind: defaultStyles[category] } : DEFAULT_SKIN,
    tone, palette: keepInk ? { ...DEFAULT_PALETTE, paper: { ...DEFAULT_PALETTE.paper, invert: false } }
      : DEFAULT_PALETTE, theme: 'dark', motion, source,
    hlAmt: DEFAULT_HL_AMT, texture: DEFAULT_TEXTURE,
    interaction: { mode: 'none', ripple: false, ...interactionPresets.none.value }, controls: true,
  }, values, false);
  writeOutput(out, serializeRecipe(forFile(recipe, saveControls)));
  console.log(`${out} (${recipe.grid.cols} × ${recipe.grid.rows} cells)`);
}

async function ingest(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { ...creationOptions, motion: string, outline: flag, 'paper-ink': string } });
  const { input, out } = paths(positionals, values.output);
  requireDistinctOutput(input, out, 'image');
  const cols = integer(numberOption(values.cols, 140, '--cols'), '--cols', 1);
  const baseMotion = motionPresets.still.value;
  const motion = values.motion === undefined ? baseMotion : mergePatch(baseMotion, readObject(values.motion, '--motion'));
  const svg = extname(input).toLowerCase() === '.svg';
  // Drawn SVGs read like stencils, so paper keeps their ink; photos read like film, so paper inverts.
  const keepInk = selectWord({ keep: 1, invert: 1 }, values['paper-ink'] ?? (svg ? 'keep' : 'invert'), '--paper-ink') === 'keep';
  const img = svg ? await svgToRGBA(readFileSync(input)) : decodeImage(input);
  const field = buildField(img, { cols, outline: values.outline });
  saveNewRecipe(out, { cols, rows: field.h / 2 }, { name: basename(input) }, field, motion, values, undefined, keepInk);
}

async function title(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { ...creationOptions, weight: string } });
  if (positionals.length !== 1 || !values.output) throw new Error('text: use text "<title>" -o <recipe.json>');
  const cols = integer(numberOption(values.cols, 140, '--cols'), '--cols', 1);
  const weight = selectWord({ regular: 400, bold: 700 }, values.weight ?? 'bold', '--weight');
  const field = buildField(await titleToRGBA(positionals[0], weight), { cols });
  saveNewRecipe(values.output, { cols, rows: field.h / 2 }, { name: positionals[0] }, field, motionPresets.still.value, values, 'text');
}

function pixelSize(size: string) {
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) throw new Error('--size: use WIDTHxHEIGHT in pixels, for example 512x512');
  return { width: integer(Number(match[1]), '--size', 1), height: integer(Number(match[2]), '--size', 1) };
}

function genGrid(values: { size?: string; cols?: string; rows?: string }, type: GenType) {
  if (values.size !== undefined) {
    if (values.cols !== undefined || values.rows !== undefined) throw new Error('--size cannot be combined with --cols or --rows');
    const { width, height } = pixelSize(values.size);
    return { cols: Math.max(1, Math.round(width / 8)), rows: Math.max(1, Math.round(height / 8)) };
  }
  const cols = integer(numberOption(values.cols, type === 'loader' ? 16 : 100, '--cols'), '--cols', 1);
  return { cols, rows: integer(numberOption(values.rows, Math.round(cols / 2), '--rows'), '--rows', 1) };
}

function generate(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    ...creationOptions, rows: string, size: string, param: { type: 'string', multiple: true },
    lum: string, mask: string, region: string,
  } });
  const type = genTypes.find(type => type === positionals[0]);
  if (!type || positionals.length !== 1 || !values.output) throw new Error('gen: use gen <' + genTypes.join('|') + '> -o <recipe.json>');
  if (type === 'expr' && values.lum === undefined) throw new Error('gen expr requires --lum');
  const gen: GenSource = { type, speed: 0 };
  for (const key of ['lum', 'mask', 'region'] as const) {
    if (values[key] === undefined) continue;
    if (type !== 'expr') throw new Error('--' + key + ': only gen expr accepts channel expressions');
    gen[key] = values[key];
  }
  if (values.param) gen.params = Object.fromEntries(values.param.map(pair => {
    const match = /^([^=]+)=(.+)$/.exec(pair);
    if (!match || !validParamName(match[1])) throw new Error('--param: expected name=number with a distinct variable name');
    return [match[1], numberOption(match[2], 0, '--param')];
  }));
  saveNewRecipe(values.output, genGrid(values, type), { name: type, gen }, undefined, motionPresets.still.value, values);
}

async function render(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    ...recipeOptions, output, t: string, 'cell-px': string, cols: string, text: string, title: string, lang: string,
    transparent: flag, size: string, fit: string, name: string,
  } });
  const { input, out } = paths(positionals, values.output);
  const ext = extname(out).toLowerCase();
  if (!['.svg', '.png', '.html', '.js', '.txt'].includes(ext)) throw new Error('-o: expected an .svg, .png, .html, .js or .txt filename');
  if (values.name !== undefined && ext !== '.js') throw new Error('--name: only applies to a .js component output');
  if (values.lang !== undefined && ext !== '.html') throw new Error('--lang: only applies to an .html output');
  const lang = selectWord(pageLanguages, values.lang ?? 'en', '--lang');
  const name = ext === '.js' ? componentName(values.name ?? basename(out, extname(out))) : '';
  requireDistinctOutput(input, out, 'recipe');
  const { recipe: original, saveControls } = configure(readObject(input, 'input recipe'), values);
  checkExport(original, ext);
  if (ext === '.html' || ext === '.js' || ext === '.txt') {
    const imageOption = (['transparent', 'size', 'fit'] as const).find(key => values[key] !== undefined);
    if (imageOption) throw new Error(`--${imageOption}: choose an .svg or .png output`);
  }
  const recipe = resampleRecipe(original, numberOption(values.cols, original.grid.cols, '--cols'));
  const theme = recipe.theme;
  if (ext === '.js') {
    writeOutput(out, renderComponent(forFile(recipe, saveControls), name, basename(out)));
    console.log(`${out} (<inkshoal-art name="${name}">)`);
    return;
  }
  if (ext === '.html') {
    writeOutput(out, renderHTML(forFile(recipe, saveControls), values.title, lang));
    console.log(out);
    return;
  }
  const t = numberOption(values.t, stillTime(recipe), '--t');
  const svgOptions: Omit<SVGOptions, 'theme'> = { background: !values.transparent };
  if (values['cell-px'] !== undefined) svgOptions.cellPx = numberOption(values['cell-px'], 6, '--cell-px');
  if (values.size !== undefined) {
    svgOptions.size = pixelSize(values.size);
  }
  if (values.fit !== undefined) svgOptions.fit = selectWord(fits, values.fit, '--fit');
  const artwork = values.transparent ? { ...recipe, texture: { ...recipe.texture, on: false } } : recipe;
  if (theme === 'auto' && ext === '.svg') {
    writeOutput(out, toSVG(artwork, t, { ...svgOptions, theme }));
    console.log(`${out} (dark + paper)`);
    return;
  }
  const scene = createScene(artwork);
  if (ext === '.txt') {
    const mode = values.text ?? 'braille';
    if (mode !== 'braille' && mode !== 'ascii') throw new Error('--text: expected braille or ascii');
    writeOutput(out, toText(scene, sample(scene, t), { mode }));
    const kind = recipe.skin.kind;
    console.log(`${out} (${scene.cols} columns, ${kind === 'dots' || kind === 'squares' ? mode : kind})`);
    return;
  }
  const list = marks(scene, t), svg = toSVG(scene, list, svgOptions);
  writeOutput(out, ext === '.png' ? await svgToPNG(svg) : svg);
  console.log(`${out} (${list.kind === 'glyphs' ? list.chars.length : list.n} ${list.kind})`);
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--version' || command === '-v') return console.log(VERSION);
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') return console.log(helpText(args[0]));
  if (args.includes('--help') || args.includes('-h')) {
    if (!['ingest', 'gen', 'text', 'render', 'options'].includes(command)) throw new Error(`Unknown command '${command}'. Run inkshoal --help.`);
    return console.log(helpText(command, args[0]));
  }
  if (command === 'ingest') return ingest(args);
  if (command === 'gen') return generate(args);
  if (command === 'text') return title(args);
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
  throw new Error(`Unknown command '${command}'. Run inkshoal --help.`);
}

main().catch((err: unknown) => {
  console.error((err instanceof Error ? err.message : String(err)).replace(/[\r\n]+/g, ' '));
  process.exitCode = 1;
});
