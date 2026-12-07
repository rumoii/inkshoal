import { readFileSync } from 'node:fs';
import { serializeRecipe, type Recipe } from '../core';
import { LICENSE_TEXT, NOTICE } from './notice';

function escapeTitle(title: string): string {
  return title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export const pageLanguages = { en: 'en', zh: 'zh-CN' } as const;

export function renderHTML(recipe: Recipe, override?: string, lang: keyof typeof pageLanguages = 'en'): string {
  let template: string;
  try { template = readFileSync(new URL('./web-template.html', import.meta.url), 'utf8'); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    throw new Error('web-template.html not found beside the CLI. Run pnpm build with the web page sources first.');
  }
  const title = override ?? recipe.source.name;
  const data = serializeRecipe(recipe).replaceAll('<', '\\u003c');
  let titles = 0, recipes = 0, langs = 0;
  // Only template markers are slots. Leave the bundled program and all
  // replacement text intact, even if a string contains a marker or "$&".
  const html = template.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<!--INKSHOAL:(TITLE|RECIPE|SCRIPT|LANG)-->/gi,
    (match, slot?: string) => {
      if (slot === undefined) return match;
      if (slot === 'TITLE') {
        titles++;
        return escapeTitle(title.trim() ? title : 'inkshoal');
      }
      if (slot === 'LANG') {
        langs++;
        return pageLanguages[lang];
      }
      if (slot === 'RECIPE') {
        recipes++;
        return `<script id="inkshoal-recipe" type="application/json">${data}</script>`;
      }
      throw new Error('web-template.html contains an unbuilt SCRIPT marker. Run pnpm build first.');
    });
  if (titles !== 1 || recipes !== 1 || langs !== 1) {
    throw new Error('web-template.html requires one TITLE, one RECIPE and one LANG marker. Run pnpm build first.');
  }
  // The notice goes after the doctype so the page stays in standards mode.
  const doctype = /^<!doctype html>\r?\n?/i.exec(html)?.[0] ?? '';
  return `${doctype.trimEnd() || '<!doctype html>'}\n<!-- ${NOTICE}\n\n${LICENSE_TEXT}-->\n${html.slice(doctype.length)}`;
}
