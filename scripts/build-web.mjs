import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

async function atomicWrite(output, content) {
  await mkdir(dirname(output), { recursive: true });
  const temp = `${output}.${randomUUID()}.tmp`;
  const file = await open(temp, 'wx');
  try {
    try { await file.writeFile(content); }
    finally { await file.close(); }
    await rename(temp, output);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}

export async function buildWeb(entry, page, output) {
  if (!existsSync(entry) || !existsSync(page)) {
    console.log('web page not found, skipped');
    return false;
  }
  const html = await readFile(page, 'utf8');
  for (const name of ['TITLE', 'RECIPE', 'SCRIPT', 'LANG']) {
    const marker = `<!--INKSHOAL:${name}-->`, first = html.indexOf(marker);
    if (first === -1 || first !== html.lastIndexOf(marker)) {
      throw new Error(`${page}: expected exactly one ${marker}`);
    }
  }
  const { outputFiles } = await build({
    entryPoints: [entry], bundle: true, write: false,
    format: 'iife', platform: 'browser', target: 'es2020', minify: true, supported: { 'inline-script': true },
  });
  const compiled = html.replace('<!--INKSHOAL:SCRIPT-->', () => `<script>${outputFiles[0].text}</script>`);
  await atomicWrite(output, compiled);
  return true;
}

export async function buildComponent(entry, output) {
  if (!existsSync(entry)) {
    return false;
  }
  const { outputFiles } = await build({
    entryPoints: [entry], bundle: true, write: false,
    format: 'iife', platform: 'browser', target: 'es2022', minify: true,
  });
  await atomicWrite(output, outputFiles[0].text);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = 'dist/web-template.html';
  const built = await buildWeb('src/web/page.ts', 'src/web/page.html', output);
  if (!built) await rm(output, { force: true });

  const runtimeOutput = 'dist/inkshoal-art.runtime.js';
  const runtimeBuilt = await buildComponent('src/web/component.ts', runtimeOutput);
  if (!runtimeBuilt) await rm(runtimeOutput, { force: true });
}
