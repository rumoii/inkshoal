import { encodeBytes } from './field';
import { integer, type GeneratedRecipe, type ImageRecipe, type Recipe } from './recipe';

function areaAverage(encoded: string, sw: number, sh: number, w: number, h: number): string {
  const source = atob(encoded), result = new Uint8Array(w * h);
  // On this integer lattice a source pixel is w × h and a destination pixel
  // is sw × sh. Their overlap is exact even when the size ratio is fractional.
  const area = sw * sh;
  for (let y = 0; y < h; y++) {
    const top = y * sh, bottom = top + sh;
    const y0 = Math.floor(top / h), y1 = Math.ceil(bottom / h);
    for (let x = 0; x < w; x++) {
      const left = x * sw, right = left + sw;
      const x0 = Math.floor(left / w), x1 = Math.ceil(right / w);
      let sum = 0;
      for (let sy = y0; sy < y1; sy++) {
        const overlapY = Math.min(bottom, (sy + 1) * h) - Math.max(top, sy * h);
        for (let sx = x0; sx < x1; sx++) {
          const overlapX = Math.min(right, (sx + 1) * w) - Math.max(left, sx * w);
          sum += source.charCodeAt(sy * sw + sx) * overlapX * overlapY;
        }
      }
      result[y * w + x] = Math.round(sum / area);
    }
  }
  return encodeBytes(result);
}

function nearestRegions(encoded: string, sw: number, sh: number, w: number, h: number): string {
  const source = atob(encoded), result = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    const row = Math.floor((y + .5) * sh / h) * sw;
    for (let x = 0; x < w; x++, i++) result[i] = source.charCodeAt(row + Math.floor((x + .5) * sw / w));
  }
  return encodeBytes(result);
}

export function resampleRecipe(recipe: ImageRecipe, cols: number): ImageRecipe;
export function resampleRecipe(recipe: GeneratedRecipe, cols: number): GeneratedRecipe;
export function resampleRecipe(recipe: Recipe, cols: number): Recipe;
export function resampleRecipe(recipe: Recipe, cols: number): Recipe {
  integer(cols, 'cols', 1);
  if (cols === recipe.grid.cols) return recipe;
  const rows = Math.max(1, Math.round(recipe.grid.rows * cols / recipe.grid.cols));
  const grid = { ...recipe.grid, cols, rows };
  if (!recipe.field) return { ...recipe, grid };
  if (cols > recipe.grid.cols) throw new RangeError(`cols: cannot upscale from ${recipe.grid.cols} to ${cols}`);
  const f = recipe.field, w = 2 * cols, h = 2 * rows;
  return {
    ...recipe,
    grid,
    field: { ...f, w, h,
      lum: areaAverage(f.lum, f.w, f.h, w, h),
      mask: areaAverage(f.mask, f.w, f.h, w, h),
      hl: areaAverage(f.hl, f.w, f.h, w, h),
      ...(f.region === undefined ? {} : { region: nearestRegions(f.region, f.w, f.h, w, h) }) },
  };
}
