import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, existsSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { svgToPNG } from '../src/cli/raster';
import { decodeImage } from '../src/cli/ffmpeg';
import { createScene, marks, parseRecipe, sample, sampleSub, stillTime, toSVG } from '../src/core';
import { pattern } from './pattern';

const root = fileURLToPath(new URL('../', import.meta.url));
const notice = `inkshoal v${JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version} | MIT License | (c) 2026 rumoii | https://github.com/rumoii/inkshoal`;
// Exported files may be copied alone, so each carries the full LICENSE text after the one-line notice.
const license = readFileSync(join(root, 'LICENSE'), 'utf8').replaceAll('\r\n', '\n');
let script: string, dir: string;
const files = ['cli.mjs', 'input.svg', 'recipe.json', 'frame.png', 'frame.svg', 'missing.json',
  'web-template.html', 'fixture-entry.ts', 'fixture-label.ts', 'page.json', 'page.html', 'missing.html', 'small.txt',
  'eye.svg', 'eye.png', 'eye.svg.json', 'eye.png.json', 'paper-ink.svg', 'lang.png', 'lang.html', 'patch-input.svg', 'motion.json', 'patch.json', 'patched.json',
  'rebuilt.json', 'transparent.json', 'transparent.png', 'adaptive.svg', 'layout.json', 'layout.png',
  'resvg.wasm', 'wave.json', 'expr.json', 'glyphs.txt', 'gen-patch.json',
  'catalog.json', 'catalog.svg', 'catalog.png', 'catalog.txt', 'fill.txt', 'self.svg', 'plain.jpg', 'rotated.jpg', 'JetBrainsMono-Regular.ttf', 'JetBrainsMono-Bold.ttf'];

beforeAll(() => {
  // Run the current entry point even on a fresh checkout before pnpm build.
  dir = mkdtempSync(join(tmpdir(), 'inkshoal-cli-'));
  script = join(dir, 'cli.mjs');
  buildSync({ entryPoints: [join(root, 'src/cli/index.ts')], bundle: true, outfile: script,
    platform: 'node', format: 'esm', target: 'node22' });
  copyFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm'), join(dir, 'resvg.wasm'));
  for (const name of ['JetBrainsMono-Regular.ttf', 'JetBrainsMono-Bold.ttf']) {
    copyFileSync(join(root, 'assets/fonts', name), join(dir, name));
  }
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

it('creates a still wave, applies source flow and writes ASCII via a render style override', () => {
  const out = join(dir, 'wave.json'), txt = join(dir, 'glyphs.txt');
  expect(cli('gen', 'wave', '-o', out).stderr).toBe('');
  const first = readFileSync(out, 'utf8');
  expect(JSON.parse(first)).toMatchObject({ grid: { cols: 100, rows: 50 }, source: { gen: { type: 'wave', speed: 0 } },
    skin: { kind: 'ascii' }, motion: { breath: { amp: 0 }, assemble: { dur: 0 } } });
  expect(cli('gen', 'wave', '-o', out).status).toBe(0);
  expect(readFileSync(out, 'utf8')).toBe(first);
  expect(cli('gen', 'wave', '-o', out, '--cols', '17', '--rows', '7', '--param', 'freq=4', '--param', 'amp=.4',
    '--motion-preset', 'flow', '--style', 'dots').stderr).toBe('');
  expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ grid: { cols: 17, rows: 7 }, skin: { kind: 'dots' },
    source: { gen: { params: { freq: 4, amp: .4 }, speed: 1 } } });
  expect(cli('render', out, '--style', 'ascii', '-o', txt).stderr).toBe('');
  const glyphs = readFileSync(txt, 'utf8');
  expect(glyphs.trim()).not.toBe('');
  expect(glyphs.split('\n').map(s => s.length)).toEqual([17, 17, 17, 17]);
  expect(glyphs).toMatch(/^[ .:\-=+*#%@\n]+$/);
});

it('creates expr from pixel size, honors explicit options then patch, and rejects unsupported exports atomically', () => {
  const out = join(dir, 'expr.json'), txt = join(dir, 'glyphs.txt'), patch = join(dir, 'gen-patch.json');
  expect(cli('gen', 'expr', '--lum', '1', '--gamma', '.9', '-o', out).status).toBe(0);
  expect(JSON.parse(readFileSync(out, 'utf8')).tone).toEqual({ black: 0, white: 1, gamma: .9 });
  writeFileSync(patch, '{"skin":{"ramp":" @"},"source":{"gen":{"speed":2}},"tone":{"gamma":0.75}}');
  const result = cli('gen', 'expr', '-o', out, '--size', '80x40', '--lum', 'x<cut?0:1', '--mask', '1',
    '--region', '4', '--param', 'cut=.5', '--seed', '42', '--motion-preset', 'flow', '--patch', patch,
    '--black', '.02', '--white', '.95', '--gamma', '.9', '--ink', '#123456');
  expect(result.stderr).toBe('');
  const saved = readFileSync(out, 'utf8');
  expect(JSON.parse(saved)).toMatchObject({ grid: { cols: 10, rows: 5 }, seed: 42, tone: { black: .02, white: .95, gamma: .75 },
    palette: { dark: { ink: '#123456' } }, source: { gen: { speed: 2, mask: '1', region: '4' } } });
  expect(cli('render', out, '-o', txt).status).toBe(0);
  expect(readFileSync(txt, 'utf8')).toBe(Array(3).fill('     @@@@@').join('\n'));
  for (const [type, args, hint] of [
    ['expr', [], '--lum'], ['expr', ['--lum', 'x.y'], 'source.gen.lum'],
    ['wave', ['--lum', '1'], '--lum'], ['wave', ['--mask', '1'], '--mask'],
    ['wave', ['--region', '1'], '--region'], ['wave', ['--size', '8x8', '--rows', '1'], '--size'],
    ['wave', ['--size', '8x8', '--cols', '1'], '--size'], ['wave', ['--param', 'k=NaN'], '--param'],
  ] as const) {
    const failure = cli('gen', type, '-o', out, ...args);
    expect(failure.status).toBe(1);
    expect(failure.stderr.trim().split(/\r?\n/)).toHaveLength(1);
    expect(failure.stderr).toContain(hint);
    expect(readFileSync(out, 'utf8')).toBe(saved);
  }
});

it.each([
  ['wave', 'ascii', 1], ['expr', 'ascii', 1], ['helix', 'microdot', 1], ['rain', 'text', .8],
  ['sphere', 'ascii', .8], ['torus', 'ascii-outline', .8], ['loader', 'microdot', .8],
] as const)('selects the catalog style and tone for gen %s', (source, kind, gamma) => {
  const out = join(dir, 'catalog.json');
  expect(cli('gen', source, '-o', out, ...(source === 'expr' ? ['--lum', '1'] : [])).stderr).toBe('');
  const saved = JSON.parse(readFileSync(out, 'utf8'));
  expect(saved.skin.kind).toBe(kind);
  expect(saved.tone).toEqual({ black: 0, white: 1, gamma });
  if (source === 'loader') expect(saved.grid).toEqual({ cols: 16, rows: 8 });
  if (['rain', 'helix', 'loader'].includes(source)) expect(saved.palette.paper.invert).toBe(false);
});

it('keeps at least 90% of the masked sphere inked across themes and light angles', () => {
  const out = join(dir, 'catalog.json');
  function sphere(...options: string[]) {
    expect(cli('gen', 'sphere', '-o', out, ...options).status).toBe(0);
    return parseRecipe(readFileSync(out, 'utf8'));
  }
  const frozen = sphere(), moving = sphere('--motion-preset', 'flow');
  for (const theme of ['dark', 'paper'] as const) {
    for (const [recipe, t] of [[frozen, stillTime(frozen)], [moving, 1.25], [moving, 3.5]] as const) {
      const scene = createScene(recipe, { theme }), glyphs = marks(scene, t);
      if (glyphs.kind !== 'glyphs') throw new Error('expected ASCII sphere');
      const { mask } = sampleSub(scene, t, glyphs.cols, glyphs.rows, 1, 1, true);
      const inside = glyphs.chars.filter((_, i) => mask[i] >= .5);
      const inked = glyphs.chars.filter((c, i) => mask[i] >= .5 && c !== ' ' && glyphs.a[i] > 0);
      // Reserve up to a tenth of the silhouette for blank highlights on paper.
      expect(inked.length / inside.length, theme + ' at ' + t).toBeGreaterThanOrEqual(.90);
      expect(new Set(inked).size).toBeGreaterThanOrEqual(4);
    }
  }
});

it('uses bundled weights for ASCII titles, accepts appearance options and rejects invalid titles before writing', () => {
  const out = join(dir, 'catalog.json');
  const title = (...args: string[]) => cli('text', 'INK <&>', '--cols', '40', '-o', out, ...args);
  expect(title().stderr).toBe('');
  const bold = JSON.parse(readFileSync(out, 'utf8'));
  expect(bold).toMatchObject({ skin: { kind: 'dots' }, grid: { cols: 40 }, tone: { black: .06, white: .9, gamma: 1.2 } });
  expect(Buffer.from(bold.field.mask, 'base64')).toContain(255);
  expect(title('--weight', 'bold').status).toBe(0);
  expect(JSON.parse(readFileSync(out, 'utf8')).field).toEqual(bold.field);
  expect(title('--weight', 'regular', '--style', 'ascii', '--ink', '#123456').status).toBe(0);
  const saved = readFileSync(out, 'utf8');
  expect(JSON.parse(saved)).toMatchObject({ skin: { kind: 'ascii' }, palette: { dark: { ink: '#123456' } } });
  expect(JSON.parse(saved).field.mask).not.toBe(bold.field.mask);
  for (const bad of ['中文', 'A\nB', '\x7f']) {
    const result = cli('text', bad, '-o', out);
    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toMatch(/^.*printable ASCII.*Chinese.*later.*$/);
    expect(readFileSync(out, 'utf8')).toBe(saved);
  }
});

it('adds only a region channel to ingest --outline, including an inner hole and solid interior', () => {
  const input = join(dir, 'input.svg'), out = join(dir, 'catalog.json');
  writeFileSync(input, '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path fill="white" fill-rule="evenodd" d="M2 2h20v20H2z M10 10h4v4h-4z"/></svg>');
  const run = (...args: string[]) => cli('ingest', input, '--cols', '12', '-o', out, ...args);
  expect(run().stderr).toBe('');
  const plain = readFileSync(out, 'utf8');
  expect(JSON.parse(plain).skin.kind).toBe('dots');
  expect(JSON.parse(plain).tone).toEqual({ black: .06, white: .9, gamma: 1.2 });
  expect(run('--outline').stderr).toBe('');
  const recipe = JSON.parse(readFileSync(out, 'utf8')), region = Buffer.from(recipe.field.region, 'base64');
  expect([0, 2, 3, 5, 8, 9, 10, 11].map(x => region[12 * 24 + x])).toEqual([0, 2, 2, 1, 2, 2, 0, 0]);
  delete recipe.field.region;
  expect(recipe).toEqual(JSON.parse(plain));
  expect(run().status).toBe(0);
  expect(readFileSync(out, 'utf8')).toBe(plain);
});

it('preserves legacy SVG ingestion when the input references a font', () => {
  const input = join(dir, 'input.svg'), out = join(dir, 'catalog.json');
  writeFileSync(input, '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="30"><text x="4" y="24" font-family="JetBrains Mono" font-size="20">ABC</text></svg>');
  expect(cli('ingest', input, '--cols', '16', '-o', out).stderr).toBe('');
  const mask = Buffer.from(JSON.parse(readFileSync(out, 'utf8')).field.mask, 'base64');
  expect(mask.every(byte => byte === 0)).toBe(true);
});

it('treats a UTF-8 file signature as metadata and CRLF as one fill cell', () => {
  const file = join(dir, 'fill.txt'), out = join(dir, 'catalog.json'), txt = join(dir, 'catalog.txt');
  writeFileSync(file, '\ufeffA\r\nB');
  expect(cli('gen', 'expr', '--lum', '1', '--style', 'text', '--cols', '3', '--rows', '2', '--fill-file', file, '-o', out).stderr).toBe('');
  expect(cli('render', out, '-o', txt).stderr).toBe('');
  expect(readFileSync(txt, 'utf8')).toBe('A B');
  expect(cli('render', out, '-o', join(dir, 'catalog.svg')).stderr).toBe('');
});

it('round trips Unicode fill from arguments and files through TXT and rejects graphics atomically', () => {
  const out = join(dir, 'catalog.json'), file = join(dir, 'fill.txt');
  writeFileSync(file, '墨🞄');
  for (const args of [['--fill-text', '墨🞄'], ['--fill-file', file]]) {
    expect(cli('gen', 'expr', '--lum', '1', '--style', 'text', '--cols', '4', '--rows', '2', '-o', out, ...args).stderr).toBe('');
    expect(JSON.parse(readFileSync(out, 'utf8')).skin.text).toBe('墨🞄');
    const txt = join(dir, 'catalog.txt');
    expect(cli('render', out, '-o', txt).stderr).toBe('');
    expect(readFileSync(txt, 'utf8')).toBe('墨🞄墨🞄');
    for (const ext of ['svg', 'png']) {
      const dest = join(dir, 'catalog.' + ext);
      writeFileSync(dest, 'existing');
      const failure = cli('render', out, '-o', dest);
      expect(failure.status).toBe(1);
      expect(failure.stderr.trim()).toBe('non-ASCII fill text: SVG/PNG export comes in a later version; use .txt, .html or .js');
      expect(readFileSync(dest, 'utf8')).toBe('existing');
    }
  }
  const conflict = cli('render', out, '--fill-text', 'AB', '--fill-file', file, '-o', join(dir, 'catalog.txt'));
  expect(conflict.status).toBe(1);
  expect(conflict.stderr.trim()).toBe('--fill-file / --fill-text: choose one');
  expect(readFileSync(join(dir, 'catalog.txt'), 'utf8')).toBe('墨🞄墨🞄');
  const png = join(dir, 'catalog.png');
  const render = () => cli('render', out, '-o', png, '--fill-text', '<&A', '--size', '75x45', '--fit', 'cover', '--transparent');
  expect(render().stderr).toBe('');
  const first = readFileSync(png);
  expect(render().stderr).toBe('');
  expect(readFileSync(png)).toEqual(first);
  expect([first.readUInt32BE(16), first.readUInt32BE(20)]).toEqual([75, 45]);
});

it.each([['svg', ['--paper-ink', 'invert'], true], ['png', [], true], ['svg', [], false]] as const)(
  'paper ink in a black eye on a transparent %s with %j: %s', async (format, flags, inked) => {
  // The cropped black body reaches into the corner swatches, but its four tips are transparent.
  const face = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <rect width="512" height="512" rx="4" fill="black"/>
    <circle cx="272" cy="272" r="112" fill="#bbb"/>
    <circle cx="272" cy="272" r="48" fill="black"/>
  </svg>`;
  const input = join(dir, 'eye.' + format), out = input + '.json';
  writeFileSync(input, format === 'svg' ? face : await svgToPNG(face));
  const result = spawnSync(process.execPath, [script, 'ingest', input, '-o', out, '--cols', '16', ...flags],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  const recipe = parseRecipe(readFileSync(out, 'utf8'));
  const paper = sample(createScene(recipe, { theme: 'paper' }), stillTime(recipe));
  // keep: the eye is a paper-colored hole, as it is a dark hole on the dark theme.
  if (inked) expect(paper.V[8 * paper.cols + 8]).toBeGreaterThan(0);
  else expect(paper.V[8 * paper.cols + 8]).toBe(0);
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
    controls: true, theme: 'dark',
    interaction: { mode: 'none', ripple: false, radius: 14, strength: 1, spring: 6 },
    motion: { sway: [], drip: [], breath: { amp: 0 }, assemble: { dur: 0, spread: 0 } } });
  expect(r.source).toEqual({ name: 'input.svg' });
  // Icons drawn light on transparent would lose their body if paper inverted them.
  expect(r.palette.paper.invert).toBe(false);
  if (!r.field) throw new Error('ingest must produce an image field');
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
  expect(text).toContain('<path');
  expect(cli('render', recipe, '-o', svg, '--theme', 'auto', '--motion-preset', 'assemble', '--t', '0').status).toBe(0);
  expect(readFileSync(svg, 'utf8')).not.toContain('<path');
});

it('accepts --lang only for .html, with the words en and zh', () => {
  const png = join(dir, 'lang.png'), page = join(dir, 'lang.html');
  const wrongFormat = cli('render', 'fixtures/nun.recipe.json', '-o', png, '--lang', 'zh');
  expect(wrongFormat.status).toBe(1);
  expect(wrongFormat.stderr).toContain('--lang');
  expect(existsSync(png)).toBe(false);
  const wrongWord = cli('render', 'fixtures/nun.recipe.json', '-o', page, '--lang', 'fr');
  expect(wrongWord.status).toBe(1);
  expect(wrongWord.stderr).toMatch(/--lang: expected one of en, zh/);
  expect(existsSync(page)).toBe(false);
});

it('rejects an unknown --paper-ink word before writing', () => {
  const input = join(dir, 'paper-ink.svg'), out = join(dir, 'paper-ink.json');
  writeFileSync(input, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="1"/></svg>');
  const result = cli('ingest', input, '-o', out, '--paper-ink', 'negative');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('--paper-ink');
  expect(existsSync(out)).toBe(false);
});

it('rejects the removed ingest --invert flag', () => {
  const result = cli('ingest', 'fixtures/nun-d01-512.jpg', '-o', join(dir, 'missing.json'), '--invert');
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/unknown option.*--invert/i);
});

it('rebuilds the archived nun recipe byte for byte', () => {
  const out = join(dir, 'rebuilt.json');
  const r = spawnSync(process.execPath, [script, 'ingest', 'fixtures/nun-d01-512.jpg', '-o', out,
    '--motion', 'fixtures/nun.motion.json', '--motion-preset', 'breathe,assemble', '--patch', 'fixtures/nun.patch.json'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  expect(readFileSync(out).equals(readFileSync(join(root, 'fixtures/nun.recipe.json')))).toBe(true);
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
  expect(recipe.palette.paper).toMatchObject({ ink: '#1d1a24', invert: false, edge: 0.8 });
  expect(recipe.motion).toMatchObject({ breath: { amp: 0.5, period: 7 }, drip: [], sway: [{ amp: 4, r0: 0.17 }] });
  expect(recipe.motion.sway).toHaveLength(1);

  writeFileSync(patch, JSON.stringify({ motion: { breath: { period: 9 } }, interaction: { strength: 0.25 },
    controls: true, theme: 'dark' }));
  const configured = cli(...args, '--motion-preset', 'breathe-slow,assemble', '--controls', 'off',
    '--interact-strength', 'strong', '--interact', 'scatter', '--ink', '#fedcba', '--theme', 'paper');
  expect(configured.stderr).toBe('');
  expect(configured.status).toBe(0);
  const configuredFile = readFileSync(out, 'utf8');
  expect(JSON.parse(configuredFile)).toMatchObject({
    controls: true, theme: 'dark', palette: { paper: { ink: '#fedcba' } },
    motion: { breath: { amp: 1, period: 9 }, assemble: { dur: 1.6 }, sway: [{ amp: 2 }, { amp: 3 }] },
    interaction: { mode: 'scatter', radius: 18, strength: 0.25, spring: 2.5, ripple: false },
  });

  for (const [bad, path] of [['{"motion":{"breath":{"period":0}}}', 'motion.breath.period'], ['[]', '--patch']]) {
    writeFileSync(patch, bad);
    const rejected = cli(...args);
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain(path);
    expect(readFileSync(out, 'utf8')).toBe(configuredFile);
  }

  writeFileSync(motion, '{"breath":{"period":0}}');
  writeFileSync(patch, '{"motion":{"breath":{"period":23}}}');
  const repaired = cli(...args, '--controls', 'on', '--ripple');
  expect(repaired.stderr).toBe('');
  expect(repaired.status).toBe(0);
  expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({
    controls: true, motion: { breath: { amp: 0, period: 23 } }, interaction: { mode: 'none', ripple: true },
  });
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
    expect(built).toContain('<!--INKSHOAL:LANG-->');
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
    expect(html).not.toMatch(/<!--INKSHOAL:(?:TITLE|RECIPE|SCRIPT|LANG)-->/);
    expect(html).toContain('<html lang="en">');
    expect(html.match(/<script>([\s\S]*?)<\/script>/)?.[1]).toBe(code);
    expect(html).toContain('<title>&lt;title&gt; &quot; &#39; &amp; $&amp;</title>');
    expect(html.startsWith('<!doctype html>\n<!-- ' + notice + '\n\n' + license + '-->\n')).toBe(true);
    const data = html.match(/<script id="inkshoal-recipe" type="application\/json">([\s\S]*?)<\/script>/)?.[1];
    expect(data).toContain('\\u003c/script>');
    expect(JSON.parse(data!)).toEqual(recipe);
    const alternate = cli('render', input, '-o', out, '--cols', '6', '--theme', 'paper', '--lang', 'zh');
    expect(alternate.status).toBe(0);
    const alt = readFileSync(out, 'utf8');
    expect(alt).toContain('<html lang="zh-CN">');
    expect(alt).toContain('<title>R&amp;D</title>');
    expect(JSON.parse(alt.match(/type="application\/json">([\s\S]*?)<\/script>/)![1]))
      .toMatchObject({ grid: { cols: 6, rows: 4 }, theme: 'paper' });
    const source = readFileSync(input);
    const patch = join(dir, 'patch.json');
    writeFileSync(patch, JSON.stringify({ theme: 'auto', motion: { breath: { period: 19 } } }));
    const edited = cli('render', input, '-o', out, '--patch', patch, '--interact-strength', 'gentle',
      '--motion-preset', 'breathe-subtle', '--interact', 'lens', '--no-ripple', '--theme', 'paper',
      '--ink', '#998877', '--bg', '#112233', '--hl', '#abcdef', '--dot-size', 'large', '--texture', 'off', '--controls', 'off');
    expect(edited.stderr).toBe('');
    expect(edited.status).toBe(0);
    const embedded = readFileSync(out, 'utf8').match(/type="application\/json">([\s\S]*?)<\/script>/)![1];
    expect(JSON.parse(embedded)).toMatchObject({ theme: 'auto', controls: false,
      palette: { paper: { ink: '#998877', bg: '#112233', hl: '#abcdef' } }, skin: { dotScale: 1.3 },
      texture: { on: false }, motion: { breath: { amp: 0.5, period: 19 } },
      interaction: { mode: 'lens', ripple: false, radius: 16, strength: 0.5, spring: 6 } });
    expect(readFileSync(input)).toEqual(source);
    writeFileSync(input, JSON.stringify(pattern()));
    expect(cli('render', input, '-o', out).status).toBe(0);
    expect(readFileSync(out, 'utf8')).toContain('<title>inkshoal</title>');

    // Every source and style renders as a page now that the page draws all Marks.
    const wave = join(dir, 'wave.json');
    expect(cli('gen', 'wave', '--cols', '12', '-o', wave).status).toBe(0);
    const genPage = cli('render', wave, '--style', 'microdot', '-o', out);
    expect(genPage.stderr).toBe('');
    expect(genPage.status).toBe(0);
    const genData = readFileSync(out, 'utf8').match(/type="application\/json">([\s\S]*?)<\/script>/)![1];
    expect(JSON.parse(genData)).toMatchObject({ skin: { kind: 'microdot' }, source: { gen: { type: 'wave' } } });
  } finally {
    unlinkSync(template);
  }
  // An esbuild bundle plus six CLI runs: about 1s alone, past 5s when the full suite runs in parallel.
}, 30_000);

it('writes a component file that registers the recipe with the bundled runtime', () => {
  const runtime = join(dir, 'inkshoal-art.runtime.js'), input = join(dir, 'wave.json');
  const out = join(dir, 'wave-card.js'), named = join(dir, 'Card One.js');
  expect(cli('gen', 'wave', '--cols', '12', '-o', input).status).toBe(0);
  const missing = cli('render', input, '-o', out);
  expect(missing.status).toBe(1);
  expect(missing.stderr).toMatch(/inkshoal-art\.runtime\.js.*pnpm build/i);
  expect(existsSync(out)).toBe(false);

  writeFileSync(runtime, 'globalThis.InkshoalArt = { register(name, recipe) { globalThis.got.push([name, recipe]); } };\n');
  try {
    const result = cli('render', input, '--style', 'ascii-outline', '--ink', '#336699', '-o', out);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const code = readFileSync(out, 'utf8');
    expect(code).toContain('<inkshoal-art name="wave-card"></inkshoal-art>');
    expect(code.startsWith('/*! ' + notice + '\n\n' + license + '*/\n')).toBe(true);
    const sandbox = { got: [] as [string, unknown][] };
    runInNewContext(code, sandbox);
    expect(sandbox.got).toHaveLength(1);
    expect(sandbox.got[0][0]).toBe('wave-card');
    expect(parseRecipe(sandbox.got[0][1])).toMatchObject({ skin: { kind: 'ascii-outline' },
      palette: { dark: { ink: '#336699' } }, source: { gen: { type: 'wave' } } });

    // Recipe text cannot close a surrounding script element when the file is inlined.
    const note = 'x </script> y';
    writeFileSync(input, JSON.stringify({ ...JSON.parse(readFileSync(input, 'utf8')), note }));
    expect(cli('render', input, '--name', 'noted', '-o', out).status).toBe(0);
    const escaped = readFileSync(out, 'utf8');
    expect(escaped).not.toContain('</script>');
    const again = { got: [] as [string, unknown][] };
    runInNewContext(escaped, again);
    expect(again.got[0]).toMatchObject(['noted', { note }]);

    const badName = cli('render', input, '-o', named);
    expect(badName.status).toBe(1);
    expect(badName.stderr.trim()).toMatch(/^--name: /);
    expect(existsSync(named)).toBe(false);
    expect(cli('render', input, '--name', '9lives', '-o', out).status).toBe(1);
    const sized = cli('render', input, '--size', '64x64', '-o', out);
    expect(sized.status).toBe(1);
    expect(sized.stderr.trim()).toBe('--size: choose an .svg or .png output');
  } finally {
    for (const file of [runtime, out]) if (existsSync(file)) unlinkSync(file);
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

it('exports only foreground dots to a transparent PNG and both layers of an adaptive SVG', async () => {
  const input = join(dir, 'transparent.json'), png = join(dir, 'transparent.png'), svg = join(dir, 'adaptive.svg');
  const recipe = parseRecipe({ ...pattern(24, 16), texture: { on: true, amt: 1 } });
  writeFileSync(input, JSON.stringify(recipe));
  const t = stillTime(recipe);
  const clean = { ...recipe, texture: { ...recipe.texture, on: false } };
  const opts = { cellPx: 4, background: false };
  const foreground = toSVG(clean, t, opts);
  expect(toSVG(recipe, t, opts)).not.toBe(foreground);
  const r = cli('render', input, '-o', png, '--size', '96x64', '--fit', 'cover', '--transparent');
  expect(r.stderr).toBe('');
  expect(r.status).toBe(0);
  const image = decodeImage(png);
  expect([image.w, image.h]).toEqual([96, 64]);
  const alpha = (x: number, y: number) => image.data[(y * image.w + x) * 4 + 3];
  expect([alpha(0, 0), alpha(95, 0), alpha(0, 63), alpha(95, 63)]).toEqual([0, 0, 0, 0]);
  expect(image.data.some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
  expect(readFileSync(png).equals(Buffer.from(await svgToPNG(foreground)))).toBe(true);
  const adaptive = cli('render', input, '-o', svg, '--size', '96x64', '--theme', 'auto', '--transparent');
  expect(adaptive.stderr).toBe('');
  expect(adaptive.status).toBe(0);
  const result = readFileSync(svg, 'utf8');
  expect(result).not.toContain('<rect');
  const paths = (s: string) => s.match(/<path [^>]+>/g);
  expect(paths(result)).toEqual(paths(toSVG(clean, t, { ...opts, theme: 'auto' })));
});

it('fills the PNG canvas with background and crops the outer column in cover', () => {
  const input = join(dir, 'layout.json'), png = join(dir, 'layout.png');
  const r = pattern(4, 2), { w, h } = r.field;
  // The left column and the cell immediately to its upper right contain ink.
  const mask = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) mask.fill(255, y * w, y * w + (y < 2 ? 4 : 2));
  writeFileSync(input, JSON.stringify({ ...r, texture: { on: false }, field: { ...r.field,
    mask: mask.toString('base64'), lum: Buffer.alloc(w * h, 255).toString('base64') } }));
  const background = [32, 64, 96, 255];
  for (const fit of ['contain', 'cover']) {
    const result = cli('render', input, '-o', png, '--size', '80x80', '--fit', fit, '--motion-preset', 'still',
      '--bg', '#204060', '--ink', '#ffffff');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const { w, h, data } = decodeImage(png);
    expect([w, h]).toEqual([80, 80]);
    const pixel = (x: number, y: number) => [...data.slice(4 * (y * w + x), 4 * (y * w + x + 1))];
    if (fit === 'contain') {
      expect(pixel(20, 5)).toEqual(background);
      expect(pixel(10, 50)[0]).toBeGreaterThan(200);
    } else {
      expect(pixel(20, 5)[0]).toBeGreaterThan(200);
      expect(pixel(10, 50)).toEqual(background);
    }
  }
});

it('preserves the input when the export path names the recipe itself', () => {
  const input = join(dir, 'frame.svg'), original = JSON.stringify(pattern());
  writeFileSync(input, original);
  const r = cli('render', input, '-o', input);
  expect(r.status).toBe(1);
  expect(r.stderr).toMatch(/-o:.*different/);
  expect(readFileSync(input, 'utf8')).toBe(original);
});

it('decodes a photo upright when its EXIF orientation says it was taken rotated', () => {
  // 200 × 100 with a black band on the left; Orientation 6 shows it turned 90° clockwise, 100 × 200.
  const plain = join(dir, 'plain.jpg'), rotated = join(dir, 'rotated.jpg');
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i',
    'color=c=white:s=200x100,drawbox=x=0:y=0:w=60:h=100:color=black:t=fill', '-frames:v', '1', plain]);
  expect(made.status).toBe(0);
  const tiff = Buffer.from([0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const jpeg = readFileSync(plain);
  writeFileSync(rotated, Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif, jpeg.subarray(2)]));
  const { w, h, data } = decodeImage(rotated);
  expect([w, h]).toEqual([100, 200]);
  const red = (x: number, y: number) => data[(y * w + x) * 4];
  expect(red(50, 20)).toBeLessThan(40);
  expect(red(50, 180)).toBeGreaterThan(215);
});

it('preserves the source image when ingest writes over its own input', () => {
  const input = join(dir, 'self.svg');
  const original = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><circle cx="10" cy="5" r="3"/></svg>';
  writeFileSync(input, original);
  const r = cli('ingest', input, '-o', input, '--cols', '12');
  expect(r.status).toBe(1);
  expect(r.stderr.trim()).toBe('-o: choose an output path different from the input image');
  expect(readFileSync(input, 'utf8')).toBe(original);
});

it.each([
  ['html', ['--transparent'], '--transparent'], ['txt', ['--transparent'], '--transparent'],
  ['html', ['--size', '80x80'], '--size'], ['txt', ['--fit', 'contain'], '--fit'],
  ['svg', ['--size', '15x0'], '--size'], ['png', ['--size', '2.5x4'], '--size'],
  ['svg', ['--size', '24x16', '--cell-px', '3'], '--cell-px'],
  ['svg', ['--fit', 'cover'], '--size'], ['png', ['--size', '24x16', '--fit', 'stretch'], '--fit'],
  ['svg', ['--theme', 'auto', '--ink', '#ffffff'], '--patch'], ['svg', ['--hl', '#abc'], '--hl'],
  ['svg', ['--motion-preset', 'still,assemble'], '--motion-preset'],
  ['svg', ['--motion-preset', 'breathe,breathe-slow'], '--motion-preset'],
  ['svg', ['--ripple', '--no-ripple'], '--no-ripple'],
  ['svg', ['--interact-strength', 'high'], 'gentle'], ['png', ['--texture', 'true'], 'on'],
] as const)('rejects %s export with %j on one line', (ext, args, hint) => {
  const out = join(dir, 'invalid.' + ext);
  const r = cli('render', 'fixtures/nun.recipe.json', '-o', out, ...args);
  expect(r.status).toBe(1);
  expect(r.stderr.trim().split(/\r?\n/)).toHaveLength(1);
  expect(r.stderr).toContain(hint);
  expect(r.stderr).not.toMatch(/unknown option/i);
  expect(existsSync(out)).toBe(false);
});

it('lists the same four groups, words and English descriptions in options and options --json', () => {
  const json = cli('options', '--json'), plain = cli('options');
  expect(json.stderr).toBe('');
  expect(plain.stderr).toBe('');
  expect(json.status).toBe(0);
  expect(plain.status).toBe(0);
  const groups = JSON.parse(json.stdout);
  expect(Object.keys(groups)).toEqual(['Motion', 'Interaction', 'Appearance', 'Export']);
  const expected = {
    '--motion-preset': ['still', 'breathe', 'breathe-slow', 'breathe-subtle', 'assemble', 'flow'],
    '--style': ['dots', 'squares', 'ascii', 'ascii-outline', 'microdot', 'text'],
    '--interact': ['none', 'vortex', 'repel', 'scatter', 'lens'], '--interact-strength': ['gentle', 'normal', 'strong'],
    '--dot-size': ['small', 'normal', 'large'], '--theme': ['dark', 'paper', 'auto'], '--fit': ['contain', 'cover'],
    '--texture': ['on', 'off'], '--controls': ['on', 'off'], '--paper-ink': ['keep', 'invert'], '--lang': ['en', 'zh'], '--ripple': [], '--no-ripple': [],
    '--ink': [], '--bg': [], '--hl': [], '--transparent': [], '--size': [], '--patch': [], '--name': [],
  };
  const entries = Object.assign({}, ...Object.values(groups));
  expect(entries['--output'].description).toContain('.js');
  for (const [flag, words] of Object.entries(expected)) {
    const entry = entries[flag];
    expect(entry.description).toMatch(/^[ -~]+\.$/);
    expect(plain.stdout).toContain(flag);
    expect(plain.stdout).toContain(entry.description);
    for (const word of words) {
      expect(entry.values[word]).toMatch(/^[ -~]+\.$/);
      expect(plain.stdout).toContain(word);
      expect(plain.stdout).toContain(entry.values[word]);
    }
  }
});

it('prints help and the version with exit code 0 and lists each built-in parameter', () => {
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  for (const args of [[], ['--help'], ['-h'], ['help']]) {
    const r = cli(...args);
    expect(r.status, args.join(' ')).toBe(0);
    expect(r.stdout).toContain('Commands:');
    expect(r.stdout).toMatch(/render <recipe.json> -o/);
  }
  for (const flag of ['--version', '-v']) {
    const r = cli(flag);
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe(version);
  }
  for (const command of ['ingest', 'gen', 'text', 'render', 'options']) {
    const r = cli(command, '--help');
    expect(r.status, command).toBe(0);
    expect(r.stdout, command).toContain('inkshoal ' + command);
  }
  const wave = cli('gen', 'wave', '--help');
  expect(wave.status).toBe(0);
  expect(wave.stdout).toContain('--param freq=3');
  expect(wave.stdout).toContain('--param amp=0.85');
  expect(wave.stdout).toContain('--param layers=3');
  expect(cli('gen', '--help').stdout).toContain('torus');
  expect(cli('render', '-h').stdout).toContain('.js');
  const unknown = cli('paint');
  expect(unknown.status).toBe(1);
  expect(unknown.stderr).toContain('inkshoal --help');
});
