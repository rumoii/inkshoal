import type { GenType, SkinKind, Tone } from './recipe';

function choice<T>(value: T, description: string) {
  return { value, description };
}

export const motionPresets = {
  still: choice({ sway: [], breath: { amp: 0 }, drip: [], assemble: { dur: 0, spread: 0 } },
    'No breathing, entrance, sway or drips; generated sources are frozen.'),
  breathe: choice({ breath: { amp: 1, period: 10 } }, 'Breathes at full amplitude, 10 seconds per breath.'),
  'breathe-slow': choice({ breath: { amp: 1, period: 16 } }, 'Breathes slowly at full amplitude, 16 seconds per breath.'),
  'breathe-subtle': choice({ breath: { amp: 0.5, period: 10 } }, 'Breathes at half amplitude, 10 seconds per breath.'),
  assemble: choice({ assemble: { dur: 1.6, spread: 0.55 } }, 'Dots arrive in waves and gather into the shape.'),
  flow: choice({ speed: 1 }, 'Generated sources move in real time; combines with breathing and entrance.'),
};

export const styles = {
  dots: 'Halftone dots.', squares: 'Dithered squares of a fixed size.', ascii: 'ASCII brightness ramp.',
  'ascii-outline': 'Line characters matched to edges, brightness ramp inside.',
  microdot: 'Eight braille dots per character.', text: 'Text filled in order through the inked cells.',
};

export const defaultStyles = {
  wave: 'ascii', helix: 'microdot', rain: 'text', sphere: 'ascii', torus: 'ascii-outline', loader: 'microdot',
  text: 'dots', expr: 'ascii',
} as const satisfies Record<GenType | 'text', SkinKind>;

const linearTone = { black: 0, white: 1, gamma: 1 };
const shadowTone = { black: 0, white: 1, gamma: .8 };
export const defaultTones = {
  wave: linearTone, helix: linearTone, rain: shadowTone, sphere: shadowTone, torus: shadowTone,
  loader: shadowTone, expr: linearTone,
} satisfies Record<GenType, Tone>;

export const interactionPresets = {
  none: choice({ radius: 14, strength: 1, spring: 6 }, 'Stays still under the pointer.'),
  vortex: choice({ radius: 16, strength: 1, spring: 4 }, 'Dots swirl around the pointer.'),
  repel: choice({ radius: 14, strength: 1, spring: 6 }, 'The pointer pushes nearby dots away.'),
  scatter: choice({ radius: 18, strength: 1, spring: 2.5 }, 'Dots scatter, then drift slowly back.'),
  lens: choice({ radius: 16, strength: 1, spring: 6 }, 'A magnifying lens follows the pointer.'),
};

export const strengths = {
  gentle: choice(0.5, 'Weaker pointer force.'), normal: choice(1, 'Standard pointer force.'), strong: choice(1.6, 'Stronger pointer force.'),
};
export const dotSizes = {
  small: choice(0.75, 'Smaller dots.'), normal: choice(1, 'Standard dot radius.'), large: choice(1.3, 'Larger dots.'),
};
const switches = { on: choice(true, 'On.'), off: choice(false, 'Off.') };
const themes = { dark: 'Dark theme.', paper: 'Paper theme.', auto: 'Follows the system color scheme; PNG and TXT use dark.' };
export const fits = { contain: 'Shows the whole image, centered with margins.', cover: 'Fills the canvas, centered and cropped.' };

function descriptions(table: Record<string, { description: string }>): Record<string, string> {
  return Object.fromEntries(Object.entries(table).map(([word, entry]) => [word, entry.description]));
}

type OptionInfo = { description: string; values?: Record<string, string> };
export function optionGroups(): Record<string, Record<string, OptionInfo>> {
  return {
    Motion: {
      '--motion-preset': { description: 'Comma-separated motion words; still stands alone, and at most one breathing word.', values: descriptions(motionPresets) },
      '--motion': { description: 'ingest: merge local motion from a JSON file.' },
    },
    Interaction: {
      '--interact': { description: 'Pointer mode, with its radius, standard strength and spring.', values: descriptions(interactionPresets) },
      '--interact-strength': { description: 'Overrides the strength of the current mode.', values: descriptions(strengths) },
      '--ripple': { description: 'Ripples on click.' },
      '--no-ripple': { description: 'No ripples on click.' },
    },
    Appearance: {
      '--style': { description: 'Drawing style of the recipe or the exported frame.', values: styles },
      '--fill-text': { description: 'Fill text that the text style repeats.' },
      '--fill-file': { description: 'Reads fill text from a UTF-8 file; not with --fill-text.' },
      '--weight': { description: 'Title weight.', values: { regular: 'Regular weight.', bold: 'Bold, the default.' } },
      '--outline': { description: 'ingest: marks the cells along the inner edge of the mask as region 2.' },
      '--paper-ink': { description: 'ingest: where the paper theme puts ink.', values: {
        keep: 'Brighter is denser, as on dark; icons stay whole and black parts become holes. SVG default.',
        invert: 'Photo-like: darker is denser, so black eyes carry ink. PNG and JPEG default.' } },
      '--theme': { description: 'Recipe theme, and the palette that color options change.', values: themes },
      '--ink': { description: 'Ink color of that palette, as #RRGGBB.' },
      '--bg': { description: 'Background color of that palette, as #RRGGBB.' },
      '--hl': { description: 'Highlight color of that palette, as #RRGGBB.' },
      '--dot-size': { description: 'Dot radius, keeping the relative scale of each theme.', values: descriptions(dotSizes) },
      '--texture': { description: 'Faint background texture.', values: descriptions(switches) },
      '--controls': { description: 'Buttons on the HTML page.', values: descriptions(switches) },
      '--black': { description: 'Black point when creating a recipe: 0 to 1, below the white point.' },
      '--white': { description: 'White point when creating a recipe: 0 to 1, above the black point.' },
      '--gamma': { description: 'Midtone curve when creating a recipe, a positive number: below 1 gives midtones more ink, above 1 less, 1 is linear.' },
      '--seed': { description: 'Random seed when creating a recipe, a safe integer.' },
      '--param': { description: 'gen: a numeric parameter as name=value; repeatable.' },
      '--lum': { description: 'gen expr: the brightness expression; required.' },
      '--mask': { description: 'gen expr: the mask expression; when omitted, 1 wherever brightness is above 0.' },
      '--region': { description: 'gen expr: the region number expression; 1 when omitted.' },
      '--patch': { description: 'Overrides the final recipe from a JSON object file; objects merge by key, arrays are replaced.' },
    },
    Export: {
      '--output': { description: 'Output file, as -o or --output; render exports SVG, PNG, HTML, TXT or a .js web component by extension.' },
      '--transparent': { description: 'Transparent background for SVG and PNG, without the texture dots.' },
      '--size': { description: 'render: SVG or PNG canvas size in pixels. gen: converted at 8 pixels per cell; not with --cols or --rows.' },
      '--fit': { description: 'How the art fits the given size; contain by default.', values: fits },
      '--cell-px': { description: 'Pixels per cell; not with --size.' },
      '--cols': { description: 'Number of columns, a positive integer. Image recipes can keep or reduce their columns only.' },
      '--rows': { description: 'gen: number of rows, a positive integer; half the columns, rounded, by default.' },
      '--t': { description: 'Time of the exported frame, in seconds.' },
      '--title': { description: 'Title of the HTML page.' },
      '--lang': { description: 'render: language of the buttons and labels on an .html page; en by default.',
        values: { en: 'English.', zh: 'Chinese.' } },
      '--name': { description: 'Name of the .js component for <inkshoal-art name>; the file name by default. Lowercase letters, digits and hyphens, starting with a letter.' },
      '--text': { description: 'Characters for TXT.', values: { braille: 'Braille dots.', ascii: 'ASCII brightness characters.' } },
    },
  };
}

export function selectWord<T extends object>(table: T, word: string, flag: string): keyof T & string {
  if (!Object.hasOwn(table, word)) throw new Error(flag + ': expected one of ' + Object.keys(table).join(', '));
  return word as keyof T & string;
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mergePatch(base: unknown, patch: Record<string, unknown>): Record<string, unknown>;
export function mergePatch(base: unknown, patch: unknown): unknown;
export function mergePatch(base: unknown, patch: unknown): unknown {
  if (!isObject(base) || !isObject(patch)) return patch;
  const entries = Object.entries(patch).map(([key, value]) =>
    [key, Object.hasOwn(base, key) ? mergePatch(base[key], value) : value]);
  return { ...base, ...Object.fromEntries(entries) };
}

function motionPatch(list: string, generated: boolean) {
  const words = new Set(list.split(',').map(word => selectWord(motionPresets, word.trim(), '--motion-preset')));
  if (words.has('still') && words.size > 1) throw new Error('--motion-preset: use still alone');
  if ([...words].filter(word => word.startsWith('breathe')).length > 1) {
    throw new Error('--motion-preset: choose only one of breathe, breathe-slow, breathe-subtle');
  }
  if (words.has('flow') && !generated) throw new Error('--motion-preset: flow requires source.gen');
  const motion = Object.assign({}, ...[...words].filter(word => word !== 'flow').map(word => motionPresets[word].value));
  if (generated && (words.has('flow') || words.has('still'))) {
    return { motion, source: { gen: { speed: words.has('flow') ? motionPresets.flow.value.speed : 0 } } };
  }
  return { motion };
}

type StringOption = 'motion-preset' | 'interact' | 'interact-strength' | 'theme' | 'ink' | 'bg' | 'hl'
  | 'dot-size' | 'texture' | 'controls' | 'style' | 'fill-text';
export type RecipeOptions = Partial<Record<StringOption, string>> & { ripple?: boolean; 'no-ripple'?: boolean };

function dotSizePatch(recipe: Record<string, unknown>, word: string) {
  const size = dotSizes[selectWord(dotSizes, word, '--dot-size')].value;
  const old = isObject(recipe.skin) ? recipe.skin.dotScale : undefined;
  if (typeof old !== 'number' || !Number.isFinite(old) || old <= 0) {
    throw new Error('--dot-size: set skin.dotScale to a positive number in the input recipe');
  }
  const palette: Record<string, { dotScale: number }> = {};
  if (old !== size && isObject(recipe.palette)) {
    for (const theme of ['dark', 'paper']) {
      const colors = recipe.palette[theme];
      if (isObject(colors) && typeof colors.dotScale === 'number') {
        palette[theme] = { dotScale: colors.dotScale / old * size };
      }
    }
  }
  return { skin: { dotScale: size }, palette };
}

export function applyRecipeOptions(base: object, options: RecipeOptions): Record<string, unknown> {
  let recipe: Record<string, unknown> = { ...base };
  if (options['motion-preset'] !== undefined) {
    recipe = mergePatch(recipe, motionPatch(options['motion-preset'], isObject(recipe.source) && isObject(recipe.source.gen)));
  }
  if (options.interact !== undefined) {
    const mode = selectWord(interactionPresets, options.interact, '--interact');
    recipe = mergePatch(recipe, { interaction: { mode, ...interactionPresets[mode].value } });
  }
  if (options['interact-strength'] !== undefined) {
    const word = selectWord(strengths, options['interact-strength'], '--interact-strength');
    recipe = mergePatch(recipe, { interaction: { strength: strengths[word].value } });
  }
  if (options.ripple && options['no-ripple']) throw new Error('--ripple / --no-ripple: choose one');
  if (options.ripple !== undefined || options['no-ripple']) {
    recipe = mergePatch(recipe, { interaction: { ripple: options.ripple ?? false } });
  }
  if (options.theme !== undefined) recipe.theme = selectWord(themes, options.theme, '--theme');
  if (options.style !== undefined) recipe = mergePatch(recipe, { skin: { kind: selectWord(styles, options.style, '--style') } });
  if (options['fill-text'] !== undefined) recipe = mergePatch(recipe, { skin: { text: options['fill-text'] } });
  const colors: Record<string, string> = {};
  for (const key of ['ink', 'bg', 'hl'] as const) {
    const color = options[key];
    if (color === undefined) continue;
    if (recipe.theme !== 'dark' && recipe.theme !== 'paper') {
      throw new Error(`--${key}: choose --theme dark|paper or use --patch to edit a palette`);
    }
    if (!/^#[\da-f]{6}$/i.test(color)) throw new Error(`--${key}: expected #RRGGBB`);
    colors[key] = color;
  }
  if (Object.keys(colors).length) recipe = mergePatch(recipe, { palette: { [String(recipe.theme)]: colors } });
  if (options['dot-size'] !== undefined) recipe = mergePatch(recipe, dotSizePatch(recipe, options['dot-size']));
  if (options.texture !== undefined) {
    recipe = mergePatch(recipe, { texture: { on: switches[selectWord(switches, options.texture, '--texture')].value } });
  }
  if (options.controls !== undefined) recipe.controls = switches[selectWord(switches, options.controls, '--controls')].value;
  return recipe;
}
