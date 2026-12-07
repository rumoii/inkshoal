import { readFileSync } from 'node:fs';
import { serializeRecipe, type Recipe } from '../core';
import { LICENSE_TEXT, NOTICE } from './notice';

const NAME = /^[a-z][a-z0-9-]*$/;

export function componentName(name: string): string {
  if (!NAME.test(name)) {
    throw new Error(`--name: "${name}" is not a valid component name; use lowercase letters, digits and hyphens, starting with a letter`);
  }
  return name;
}

// One self-contained file: the runtime (it skips re-defining <inkshoal-art> when another
// file already did) followed by the registration of this recipe under `name`.
export function renderComponent(recipe: Recipe, name: string, file: string): string {
  let runtime: string;
  try { runtime = readFileSync(new URL('./inkshoal-art.runtime.js', import.meta.url), 'utf8'); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    throw new Error('inkshoal-art.runtime.js not found beside the CLI. Run pnpm build with the web component sources first.');
  }
  // Escaping "<" keeps the file safe to paste inside a <script> element.
  const data = serializeRecipe(recipe).replaceAll('<', '\\u003c');
  const usage = `<script src="${file.replaceAll('<', '\\u003c')}"><\\/script> <inkshoal-art name="${name}"></inkshoal-art>`;
  return `/*! ${NOTICE}\n\n${LICENSE_TEXT}*/\n/* inkshoal component. Usage: ${usage.replaceAll('*/', '* /')} */\n${runtime.trimEnd()}\n`
    + `;globalThis.InkshoalArt.register(${JSON.stringify(name)}, ${data});\n`;
}
