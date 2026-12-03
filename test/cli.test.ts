import { spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { svgToPNG } from '../src/cli/raster';
import { createScene, parseRecipe, sample, stillTime } from '../src/core';
import { pattern } from './pattern';

const root = fileURLToPath(new URL('../', import.meta.url));
let script: string, dir: string;
const files = ['cli.mjs', 'input.svg', 'recipe.json', 'frame.png', 'frame.svg', 'missing.json',
  'web-template.html', 'fixture-entry.ts', 'fixture-label.ts', 'page.json', 'page.html', 'missing.html', 'small.txt',
  'eye.svg', 'eye.png', 'eye.svg.json', 'eye.png.json', 'patch-input.svg', 'motion.json', 'patch.json', 'patched.json'];

beforeAll(() => {
  // Run the current entry point even on a fresh checkout before pnpm build.
  dir = mkdtempSync(join(root, 'node_modules', '.inkshoal-cli-'));
  script = join(dir, 'cli.mjs');
  buildSync({ entryPoints: [join(root, 'src/cli/index.ts')], bundle: true, outfile: script,
    platform: 'node', format: 'esm', target: 'node20', packages: 'external' });
});

afterAll(() => {
  if (!dir) return;
  for (const file of files) {
    const path = join(dir, file);
    if (existsSync(path)) unlinkSync(path);
  }
  rmdirSync(dir);
});

function cli(...args: string[]) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !['PATH', 'INKSHOAL_FFMPEG'].includes(key.toUpperCase())));
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root, env: { ...env, PATH: '', INKSHOAL_FFMPEG: '' }, encoding: 'utf8', windowsHide: true,
  });
}

function buildFixture(entry: string, page: string, output: string) {
  return spawnSync(process.execPath, ['--input-type=module', '-e',
    "import {buildWeb} from './scripts/build-web.mjs'; await buildWeb(...process.argv.slice(1));",
    entry, page, output], { cwd: root, encoding: 'utf8' });
}

it('reports missing ffmpeg on exactly one stderr line and leaves no output', () => {
  const out = join(dir, 'missing.json');
  const result = cli('ingest', 'fixtures/nun-d01-512.jpg', '-o', out);
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(1);
  expect(result.stderr.trim().split(/\r?\n/)).toHaveLength(1);
  expect(result.stderr).toMatch(/install ffmpeg/i);
  expect(result.stderr).toContain('INKSHOAL_FFMPEG');
  expect(result.stdout).toBe('');
  expect(existsSync(out)).toBe(false);
});

it.each(['svg', 'png'])('keeps paper ink in a black eye on a transparent %s', async format => {
  // The cropped black body reaches into the corner swatches, but its four tips are transparent.
  const face = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <rect width="512" height="512" rx="4" fill="black"/>
    <circle cx="272" cy="272" r="112" fill="#bbb"/>
    <circle cx="272" cy="272" r="48" fill="black"/>
  </svg>`;
  const input = join(dir, 'eye.' + format), out = input + '.json';
  writeFileSync(input, format === 'svg' ? face : await svgToPNG(face));
  const result = spawnSync(process.execPath, [script, 'ingest', input, '-o', out, '--cols', '16'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const recipe = parseRecipe(readFileSync(out, 'utf8'));
  const paper = sample(createScene(recipe, { theme: 'paper' }), stillTime(recipe));
  expect(paper.V[8 * paper.cols + 8]).toBeGreaterThan(0);
});

it('ingests transparent SVG and renders SVG and PNG entirely through the CLI without ffmpeg', () => {
  const input = join(dir, 'input.svg'), recipe = join(dir, 'recipe.json');
  const svg = join(dir, 'frame.svg'), png = join(dir, 'frame.png');
  writeFileSync(input, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><circle cx="10" cy="5" r="3"/></svg>');
  const ingest = cli('ingest', input, '-o', recipe, '--cols', '12', '--seed', '27',
    '--black', '0.12', '--white', '0.88', '--gamma', '1.5');
  expect(ingest.stderr).toBe('');
  expect(ingest.status).toBe(0);
  const r = parseRecipe(readFileSync(recipe, 'utf8'));
  expect(r).toMatchObject({ seed: 27, grid: { cols: 12, rows: 6 },
    tone: { black: 0.12, white: 0.88, gamma: 1.5 },
    motion: { sway: [], drip: [] } });
  expect(r.source).toEqual({ name: 'input.svg' });
  const lum = Buffer.from(r.field.lum, 'base64'), mask = Buffer.from(r.field.mask, 'base64');
  expect([lum[0], mask[0], lum[6 * 24 + 12], mask[6 * 24 + 12]]).toEqual([0, 0, 0, 255]);
  const still = cli('render', recipe, '-o', png, '--theme', 'paper', '--cell-px', '3');
  expect(still.stderr).toBe('');
  expect(still.status).toBe(0);
  const image = readFileSync(png);
  expect([image.readUInt32BE(16), image.readUInt32BE(20)]).toEqual([36, 18]);
  const start = cli('render', recipe, '-o', svg, '--theme', 'auto', '--t', '0');
  expect(start.status).toBe(0);
  expect(start.stderr).toBe('');
  const text = readFileSync(svg, 'utf8');
  expect(text).toContain('prefers-color-scheme');
  expect(text).not.toContain('<path');
});

it('rejects the removed ingest --invert flag', () => {
  const result = cli('ingest', 'fixtures/nun-d01-512.jpg', '-o', join(dir, 'missing.json'), '--invert');
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/unknown option.*--invert/i);
});

it('deep merges a patch after motion, replaces arrays, and validates before writing', () => {
  const input = join(dir, 'patch-input.svg'), motion = join(dir, 'motion.json');
  const patch = join(dir, 'patch.json'), out = join(dir, 'patched.json');
  writeFileSync(input, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="1"/></svg>');
  writeFileSync(motion, JSON.stringify({ breath: { amp: 0.5 }, sway: [{ amp: 2, r0: 0.1 }, { amp: 3 }],
    drip: [{ u: 0.4, v: 0.5 }] }));
  writeFileSync(patch, JSON.stringify({ tone: { gamma: 1.5 }, palette: { paper: { edge: 0.8 } },
    motion: { breath: { period: 7 }, sway: [{ amp: 4 }], drip: [] } }));
  const args = ['ingest', input, '-o', out, '--cols', '4', '--patch', patch, '--motion', motion];
  const result = cli(...args);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const saved = readFileSync(out, 'utf8');
  const recipe = parseRecipe(saved);
  expect(recipe.tone).toEqual({ black: 0.06, white: 0.9, gamma: 1.5 });
  expect(recipe.palette.paper).toMatchObject({ ink: '#1d1a24', invert: true, edge: 0.8 });
  expect(recipe.motion).toMatchObject({ breath: { amp: 0.5, period: 7 }, drip: [], sway: [{ amp: 4, r0: 0.17 }] });
  expect(recipe.motion.sway).toHaveLength(1);

  for (const [bad, path] of [['{"motion":{"breath":{"period":0}}}', 'motion.breath.period'], ['[]', '--patch']]) {
    writeFileSync(patch, bad);
    const rejected = cli(...args);
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain(path);
    expect(readFileSync(out, 'utf8')).toBe(saved);
  }
});

it('skips the web build with exactly one line when the page sources are absent', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/build-web.mjs')], { cwd: dir, encoding: 'utf8' });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  expect(r.stdout.trimEnd()).toBe('web page not found, skipped');
  const absent = join(dir, 'absent'), output = join(dir, 'web-template.html');
  const onlyPage = buildFixture(absent, join(root, 'test/fixtures/web-template.html'), output);
  const onlyEntry = buildFixture(join(root, 'test/pattern.ts'), absent, output);
  for (const result of [onlyPage, onlyEntry]) {
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trimEnd()).toBe('web page not found, skipped');
  }
  expect(existsSync(output)).toBe(false);
});

it('explains how to build a missing HTML template and creates no output', () => {
  const target = join(dir, 'missing.html');
  const r = cli('render', 'fixtures/nun.recipe.json', '-o', target);
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/web-template\.html.*pnpm build/i);
  expect(existsSync(target)).toBe(false);
});

it('bundles the fixture page, escapes titles, and round trips inert recipe data through HTML', () => {
  const entry = join(dir, 'fixture-entry.ts'), template = join(dir, 'web-template.html');
  const fixture = join(root, 'test/fixtures/web-template.html');
  writeFileSync(join(dir, 'fixture-label.ts'), 'export const label: string = "fixture $& </script>";');
  writeFileSync(entry, 'import { label } from "./fixture-label"; globalThis.fixtureLabel = label;');
  const build = buildFixture(entry, fixture, template);
  expect(build.stderr).toBe('');
  expect(build.status).toBe(0);
  try {
    const built = readFileSync(template, 'utf8');
    expect(built).toContain('<!--INKSHOAL:TITLE-->');
    expect(built).toContain('<!--INKSHOAL:RECIPE-->');
    expect(built).not.toContain('<!--INKSHOAL:SCRIPT-->');
    const code = built.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(code).toBeTruthy();
    const sandbox = { fixtureLabel: '' };
    runInNewContext(code!, sandbox);
    expect(sandbox.fixtureLabel).toBe('fixture $& </script>');

    const input = join(dir, 'page.json'), out = join(dir, 'page.html');
    const note = 'literal </script> $& <!--INKSHOAL:TITLE-->';
    const recipe = parseRecipe({ ...pattern(), note, source: { name: 'R&D' } });
    writeFileSync(input, JSON.stringify(recipe));
    const title = `<title> " ' & $&`;
    const result = cli('render', input, '-o', out, '--title', title);
    expect(result.status).toBe(0);
    const html = readFileSync(out, 'utf8');
    expect(html).not.toMatch(/<!--INKSHOAL:(?:TITLE|RECIPE|SCRIPT)-->/);
    expect(html.match(/<script>([\s\S]*?)<\/script>/)?.[1]).toBe(code);
    expect(html).toContain('<title>&lt;title&gt; &quot; &#39; &amp; $&amp;</title>');
    const data = html.match(/<script id="inkshoal-recipe" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    expect(data).toContain('\\u003c/script>');
    expect(JSON.parse(data!)).toEqual(recipe);
    const alternate = cli('render', input, '-o', out, '--cols', '6', '--theme', 'paper');
    expect(alternate.status).toBe(0);
    const alt = readFileSync(out, 'utf8');
    expect(alt).toContain('<title>R&amp;D</title>');
    expect(JSON.parse(alt.match(/type="application\/json">([\s\S]*?)<\/script>/)![1]))
      .toMatchObject({ grid: { cols: 6, rows: 4 }, theme: 'paper' });
    writeFileSync(input, JSON.stringify(pattern()));
    expect(cli('render', input, '-o', out).status).toBe(0);
    expect(readFileSync(out, 'utf8')).toContain('<title>inkshoal</title>');
  } finally {
    unlinkSync(template);
  }
});

it('renders fixed-width text and rejects invalid modes or upscaling before overwriting it', () => {
  const out = join(dir, 'small.txt');
  expect(cli('render', 'fixtures/nun.recipe.json', '-o', out, '--cols', '20').status).toBe(0);
  const braille = readFileSync(out, 'utf8');
  expect(braille.split('\n').map(line => line.length)).toEqual(Array(10).fill(20));
  expect(braille).toMatch(/^[\u2800-\u28ff\n]+$/u);
  for (const args of [['--text', 'emoji'], ['--cols', '141']]) {
    const r = cli('render', 'fixtures/nun.recipe.json', '-o', out, ...args);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/text|cols/i);
    expect(readFileSync(out, 'utf8')).toBe(braille);
  }
});
