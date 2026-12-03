import { spawnSync } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseRecipe } from '../src/core';

const root = fileURLToPath(new URL('../', import.meta.url));
let script: string, dir: string;
const files = ['input.svg', 'recipe.json', 'frame.png', 'frame.svg', 'missing.json'];

beforeAll(() => {
  // Run the current entry point even on a fresh checkout before pnpm build.
  script = buildSync({ entryPoints: [join(root, 'src/cli/index.ts')], bundle: true, write: false,
    platform: 'node', format: 'esm', target: 'node20', packages: 'external' }).outputFiles[0].text;
  dir = mkdtempSync(join(root, 'node_modules', '.inkshoal-cli-'));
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
  return spawnSync(process.execPath, ['--input-type=module', '-', ...args], {
    cwd: root, env: { ...env, PATH: '', INKSHOAL_FFMPEG: '' }, input: script, encoding: 'utf8', windowsHide: true,
  });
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
  expect([lum[0], mask[0], lum[6 * 24 + 12], mask[6 * 24 + 12]]).toEqual([255, 0, 0, 255]);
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
