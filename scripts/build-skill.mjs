import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';

async function readLicense(packageDir, version) {
  try { return await readFile(join(packageDir, 'LICENSE')); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  // The 2.6.2 npm tarball omits LICENSE. Use the text from that same release.
  const file = new URL(`./licenses/resvg-js-${version}.LICENSE`, import.meta.url);
  const text = await readFile(file, 'utf8');
  return Buffer.from(text.replaceAll('\r\n', '\n'));
}

const require = createRequire(import.meta.url);
const wasm = require.resolve('@resvg/resvg-wasm/index_bg.wasm');
const packageDir = dirname(wasm);
const pkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'));
const source = `https://github.com/yisibl/resvg-js/tree/v${pkg.version}`;
const license = await readLicense(packageDir, pkg.version);
const header = `${pkg.name} ${pkg.version}\nLicense: ${pkg.license}\nSource: ${source}\n\n`;
const hasPage = existsSync('src/web/page.ts') && existsSync('src/web/page.html');
const webTemplate = hasPage ? await readFile('dist/web-template.html') : undefined;
const hasComponent = existsSync('src/web/component.ts');
const runtime = hasComponent ? await readFile('dist/inkshoal-art.runtime.js') : undefined;

const bin = resolve('skill/bin'), dist = resolve('dist');
// Publish the executable after its companion files.
const fonts = ['JetBrainsMono-Regular.ttf', 'JetBrainsMono-Bold.ttf', 'OFL.txt'];
const files = ['resvg.wasm', 'THIRD_PARTY_NOTICES.txt', ...fonts, 'web-template.html', 'inkshoal-art.runtime.js', 'inkshoal.mjs'];
await mkdir(dist, { recursive: true });
const stage = await mkdtemp(join(dist, '.skill-build-'));
try {
  await build({ entryPoints: ['src/cli/index.ts'], outfile: join(stage, 'inkshoal.mjs'), bundle: true,
    platform: 'node', format: 'esm', target: 'node22', logLevel: 'warning' });
  await copyFile(wasm, join(stage, 'resvg.wasm'));
  for (const file of fonts) await copyFile(join('assets/fonts', file), join(stage, file));
  await writeFile(join(stage, 'THIRD_PARTY_NOTICES.txt'), Buffer.concat([Buffer.from(header), license]));
  if (webTemplate) await writeFile(join(stage, 'web-template.html'), webTemplate);
  if (runtime) await writeFile(join(stage, 'inkshoal-art.runtime.js'), runtime);

  await mkdir(bin, { recursive: true });
  for (const file of files) {
    const target = join(bin, file);
    if (file === 'web-template.html' && !webTemplate) await rm(target, { force: true });
    else if (file === 'inkshoal-art.runtime.js' && !runtime) await rm(target, { force: true });
    else await rename(join(stage, file), target);
  }
} finally {
  for (const file of files) await rm(join(stage, file), { force: true });
  await rmdir(stage);
}

// The skill ships the component reference so an agent can finish React or Vue setup without
// the repository; links that were relative to docs/ point at GitHub instead.
const docs = 'https://github.com/rumoii/inkshoal/blob/main/docs/';
const reference = (await readFile('docs/component.md', 'utf8'))
  .replace(/\]\((?!https?:|#)([^)]+)\)/g, (_, path) => `](${docs}${path})`);
await writeFile(resolve('skill/references/component.md'), reference);
