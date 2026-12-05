import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['inkshoal.mjs', 'resvg.wasm', 'web-template.html', 'inkshoal-art.runtime.js', 'THIRD_PARTY_NOTICES.txt'];
// 24 × 24 RGBA, a 12 × 12 white square centered on black.
const square = 'iVBORw0KGgoAAAANSUhEUgAAABgAAAAYCAYAAADgdz34AAAACXBIWXMAAAAAAAAAAQCEeRdzAAAAQklEQVR4nO2UgQkAMAjDWvD/lx07YBRBwUFzgIEoEkBikJgcfrFgcaLM2nGRrAm6CAsUTiRxosWJ+PgtVbxkyf+JDu8iBGA4o0LkAAAAAElFTkSuQmCC';

it('ingests PNG and SVG and renders every format from a detached skill/bin', ({ skip }) => {
  for (const script of ['build-web.mjs', 'build-skill.mjs']) {
    execFileSync(process.execPath, [join(root, 'scripts', script)], { cwd: root, windowsHide: true });
  }
  skip(!existsSync(join(root, 'src/web/page.ts')) || !existsSync(join(root, 'src/web/page.html')),
    'The four-format round trip requires the optional web page sources.');

  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, 'inkshoal-bundle-'));
  try {
    const bin = join(dir, 'bin');
    cpSync(join(root, 'skill/bin'), bin, { recursive: true });
    for (const file of files) expect(lstatSync(join(bin, file)).isFile(), file).toBe(true);
    for (const name of ['JetBrainsMono-Regular.ttf', 'JetBrainsMono-Bold.ttf', 'OFL.txt']) {
      expect(readFileSync(join(bin, name))).toEqual(readFileSync(join(root, 'assets/fonts', name)));
    }
    const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
    expect(readFileSync(join(bin, 'resvg.wasm')).equals(readFileSync(wasm))).toBe(true);
    expect(readFileSync(join(bin, 'web-template.html')).equals(readFileSync(join(root, 'dist/web-template.html')))).toBe(true);
    expect(readFileSync(join(bin, 'inkshoal-art.runtime.js')).equals(readFileSync(join(root, 'dist/inkshoal-art.runtime.js')))).toBe(true);
    const pkg = JSON.parse(readFileSync(join(dirname(wasm), 'package.json'), 'utf8'));
    const notice = readFileSync(join(bin, 'THIRD_PARTY_NOTICES.txt'), 'utf8');
    expect(notice).toContain(`@resvg/resvg-wasm ${pkg.version}`);
    expect(notice).toContain('MPL-2.0');
    expect(notice).toContain(`https://github.com/yisibl/resvg-js/tree/v${pkg.version}`);
    const license = join(dirname(wasm), 'LICENSE');
    const original = existsSync(license) ? readFileSync(license, 'utf8')
      : readFileSync(join(root, 'scripts/licenses', `resvg-js-${pkg.version}.LICENSE`), 'utf8').replaceAll('\r\n', '\n');
    expect(notice.endsWith(original)).toBe(true);
    for (let parent = bin; ; parent = dirname(parent)) {
      expect(existsSync(join(parent, 'node_modules')), parent).toBe(false);
      if (parent === dirname(parent)) break;
    }
    const entry = join(bin, 'inkshoal.mjs');
    const options = { cwd: dir, windowsHide: true, env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' } };
    const node = (...args: string[]) => execFileSync(process.execPath, ['--no-global-search-paths', ...args], options);
    node('-e', `const r=require('node:module').createRequire(process.argv[1]);
      require('node:assert/strict').throws(() => r.resolve('@resvg/resvg-wasm'), {code:'MODULE_NOT_FOUND'});`, entry);

    writeFileSync(join(dir, 'square.png'), Buffer.from(square, 'base64'));
    node(entry, 'text', 'INKSHOAL', '-o', 'title.json', '--cols', '40');
    expect(Buffer.from(JSON.parse(readFileSync(join(dir, 'title.json'), 'utf8')).field.mask, 'base64')).toContain(255);
    node(entry, 'render', 'title.json', '--style', 'text', '--fill-text', 'AB', '-o', 'title.png');
    expect(readFileSync(join(dir, 'title.png')).length).toBeGreaterThan(200);
    writeFileSync(join(dir, 'disc.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="red"/></svg>');
    for (const [input, recipe] of [['square.png', 'square.json'], ['disc.svg', 'disc.json']]) {
      node(entry, 'ingest', input, '-o', recipe, '--cols', '12');
      const saved = JSON.parse(readFileSync(join(dir, recipe), 'utf8'));
      expect(saved.grid).toEqual({ cols: 12, rows: 12 });
      expect(Buffer.from(saved.field.mask, 'base64')).toContain(255);
    }
    for (const [ext, recipe] of [['svg', 'square.json'], ['png', 'disc.json'], ['html', 'disc.json'], ['txt', 'square.json']]) {
      node(entry, 'render', recipe, '-o', 'frame.' + ext);
      expect(readFileSync(join(dir, 'frame.' + ext)).length).toBeGreaterThan(0);
    }
    expect(readFileSync(join(dir, 'frame.svg'), 'utf8')).toContain('<path ');
    const png = readFileSync(join(dir, 'frame.png'));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([72, 72]);
    const html = readFileSync(join(dir, 'frame.html'), 'utf8');
    expect(html).toContain('<title>disc.svg</title>');
    expect(html).toContain('id="inkshoal-recipe" type="application/json"');
    expect(html).not.toMatch(/<!--INKSHOAL:(TITLE|RECIPE|SCRIPT)-->/);
    node(entry, 'render', 'disc.json', '-o', 'disc-card.js');
    const component = readFileSync(join(dir, 'disc-card.js'), 'utf8');
    expect(component).toContain('<inkshoal-art name="disc-card">');
    expect(component).toContain(';globalThis.InkshoalArt.register("disc-card", {');
    expect(readFileSync(join(dir, 'frame.txt'), 'utf8')).toMatch(/^[\u2800-\u28ff]{12}(?:\n[\u2800-\u28ff]{12}){5}$/u);
  } finally {
    expect(dirname(realpathSync(dir))).toBe(temp);
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
