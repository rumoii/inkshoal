import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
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
    expect(html).not.toMatch(/<!--INKSHOAL:(TITLE|RECIPE|SCRIPT|LANG)-->/);
    expect(html).toContain('<html lang="en">');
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

// Reads the archive the way an unzip tool does: central directory first, then each local entry.
function unzip(zip: Buffer): Map<string, Buffer> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const [method, crc, size, nameLength] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 16),
      zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28)];
    const extra = zip.readUInt16LE(at + 30), comment = zip.readUInt16LE(at + 32), local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(at + 20)));
    expect([method, data.length, crc32(data)], name).toEqual([8, size, crc]);
    files.set(name, data);
    at += 46 + nameLength + extra + comment;
  }
  return files;
}

it('packs the skill and LICENSE into a zip whose CLI runs on its own', () => {
  for (const script of ['build-web.mjs', 'build-skill.mjs']) {
    execFileSync(process.execPath, [join(root, 'scripts', script)], { cwd: root, windowsHide: true });
  }
  const temp = realpathSync(tmpdir());
  const dir = mkdtempSync(join(temp, 'inkshoal-zip-'));
  try {
    const zip = join(dir, 'skill.zip');
    execFileSync(process.execPath, [join(root, 'scripts/pack-skill.mjs'), zip], { cwd: root, windowsHide: true });
    const packed = unzip(readFileSync(zip));
    for (const name of ['SKILL.md', 'LICENSE', 'references/expressions.md', 'references/svg.md', 'references/component.md',
      'bin/OFL.txt', ...files.map(name => 'bin/' + name)]) {
      expect(packed.has('inkshoal/' + name), name).toBe(true);
    }
    // The component reference is copied from docs/, where its links are relative to the repository.
    const reference = packed.get('inkshoal/references/component.md')!.toString('utf8');
    expect(reference).toContain('# ');
    expect(reference.match(/\]\((?!https:\/\/)[^)#]+\)/g)).toBeNull();
    expect(readFileSync(join(root, 'skill/SKILL.md'), 'utf8')).toContain('references/component.md');
    expect([...packed.keys()].every(name => name.startsWith('inkshoal/'))).toBe(true);
    expect(packed.get('inkshoal/SKILL.md')).toEqual(readFileSync(join(root, 'skill/SKILL.md')));
    expect(packed.get('inkshoal/LICENSE')!.toString('utf8')).toContain('MIT License');

    const skill = join(dir, 'skills');
    for (const [name, data] of packed) {
      mkdirSync(dirname(join(skill, name)), { recursive: true });
      writeFileSync(join(skill, name), data);
    }
    const entry = join(skill, 'inkshoal/bin/inkshoal.mjs');
    const options = { cwd: dir, windowsHide: true, env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' } };
    const node = (...args: string[]) => execFileSync(process.execPath, ['--no-global-search-paths', ...args], options);
    node(entry, 'gen', 'wave', '--cols', '16', '-o', 'wave.json');
    for (const ext of ['js', 'html', 'png']) node(entry, 'render', 'wave.json', '-o', 'wave.' + ext);
    expect(readFileSync(join(dir, 'wave.js'), 'utf8')).toMatch(/^\/\*! inkshoal v[\d.]+ \| MIT License/);
    expect([...readFileSync(join(dir, 'wave.png')).subarray(0, 4)]).toEqual([137, 80, 78, 71]);
    writeFileSync(join(dir, 'disc.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="7"/></svg>');
    node(entry, 'ingest', 'disc.svg', '-o', 'disc.json', '--cols', '12');
    node(entry, 'render', 'disc.json', '-o', 'disc.png');
    expect(readFileSync(join(dir, 'disc.png')).length).toBeGreaterThan(100);
  } finally {
    expect(dirname(realpathSync(dir))).toBe(temp);
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
