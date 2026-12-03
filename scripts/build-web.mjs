import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export async function buildWeb(entry, page, output) {
  if (!existsSync(entry) || !existsSync(page)) {
    console.log('web page not found, skipped');
    return;
  }
  const html = await readFile(page, 'utf8');
  for (const name of ['TITLE', 'RECIPE', 'SCRIPT']) {
    const marker = `<!--INKSHOAL:${name}-->`, first = html.indexOf(marker);
    if (first === -1 || first !== html.lastIndexOf(marker)) {
      throw new Error(`${page}: expected exactly one ${marker}`);
    }
  }
  const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false,
    format: 'iife', platform: 'browser', target: 'es2020', minify: true, supported: { 'inline-script': true } });
  const compiled = html.replace('<!--INKSHOAL:SCRIPT-->', () => `<script>${outputFiles[0].text}</script>`);
  await mkdir(dirname(output), { recursive: true });
  const temp = `${output}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx');
  try {
    try { await file.writeFile(compiled); }
    finally { await file.close(); }
    await rename(temp, output);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await buildWeb('src/web/page.ts', 'src/web/page.html', 'dist/web-template.html');
}
