import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import * as core from '../src/core';

it('exports only the v1 runtime API', () => {
  expect(Object.keys(core).sort()).toEqual([
    'RecipeError', 'buildField', 'createScene', 'defaultGlyphTable', 'dots', 'marks', 'parseRecipe', 'resampleRecipe', 'sample', 'sampleSub', 'serializeRecipe',
    'stillTime', 'toSVG', 'toText',
  ]);
});

it('keeps every core module free of Node imports and browser-specific globals', () => {
  function scan(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) scan(path);
      else if (path.endsWith('.ts')) {
        expect(readFileSync(path, 'utf8'), path).not.toMatch(/(?:from\s*|import\s*\(?\s*)['"]node:|document|window|Buffer/);
      }
    }
  }
  scan(fileURLToPath(new URL('../src/core/', import.meta.url)));
});
