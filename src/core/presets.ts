import type { GenType, SkinKind, Tone } from './recipe';

function choice<T>(value: T, description: string) {
  return { value, description };
}

export const motionPresets = {
  still: choice({ sway: [], breath: { amp: 0 }, drip: [], assemble: { dur: 0, spread: 0 } },
    '关闭呼吸、进场、摆动和滴落，并冻结程序化来源。'),
  breathe: choice({ breath: { amp: 1, period: 10 } }, '以标准幅度呼吸，每轮 10 秒。'),
  'breathe-slow': choice({ breath: { amp: 1, period: 16 } }, '以标准幅度缓慢呼吸，每轮 16 秒。'),
  'breathe-subtle': choice({ breath: { amp: 0.5, period: 10 } }, '以一半幅度呼吸，每轮 10 秒。'),
  assemble: choice({ assemble: { dur: 1.6, spread: 0.55 } }, '墨点分批进场并聚拢。'),
  flow: choice({ speed: 1 }, '程序化来源按实时速度变化，可与呼吸、进场组合。'),
};

export const styles = {
  dots: '圆点半调。', squares: '固定大小的抖动方点。', ascii: 'ASCII 亮度阶梯。', 'ascii-outline': '边缘匹配线条字符，内部取亮度阶梯。',
  microdot: '每字符八个盲文微点。', text: '沿有墨的格子依次填入文字。',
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
  none: choice({ radius: 14, strength: 1, spring: 6 }, '指针经过时保持静止。'),
  vortex: choice({ radius: 16, strength: 1, spring: 4 }, '墨点围绕指针旋转。'),
  repel: choice({ radius: 14, strength: 1, spring: 6 }, '指针推开附近的墨点。'),
  scatter: choice({ radius: 18, strength: 1, spring: 2.5 }, '墨点散开后缓慢归位。'),
  lens: choice({ radius: 16, strength: 1, spring: 6 }, '指针附近呈现透镜效果。'),
};

export const strengths = {
  gentle: choice(0.5, '减弱指针作用力。'), normal: choice(1, '使用标准作用力。'), strong: choice(1.6, '增强指针作用力。'),
};
export const dotSizes = {
  small: choice(0.75, '绘制较小的墨点。'), normal: choice(1, '使用标准墨点半径。'), large: choice(1.3, '绘制较大的墨点。'),
};
const switches = { on: choice(true, '开启。'), off: choice(false, '关闭。') };
const themes = { dark: '使用深色主题。', paper: '使用纸色主题。', auto: '跟随系统配色，PNG 和 TXT 使用深色。' };
export const fits = { contain: '完整显示并居中留边。', cover: '铺满画布并居中裁切。' };

function descriptions(table: Record<string, { description: string }>): Record<string, string> {
  return Object.fromEntries(Object.entries(table).map(([word, entry]) => [word, entry.description]));
}

type OptionInfo = { description: string; values?: Record<string, string> };
export function optionGroups(): Record<string, Record<string, OptionInfo>> {
  return {
    动效: {
      '--motion-preset': { description: '用逗号组合动效，still 单独使用，每次最多选一种呼吸。', values: descriptions(motionPresets) },
      '--motion': { description: 'ingest 从 JSON 文件载入局部动作。' },
    },
    交互: {
      '--interact': { description: '设置指针模式、半径、标准强度和回弹。', values: descriptions(interactionPresets) },
      '--interact-strength': { description: '覆盖当前模式的作用强度。', values: descriptions(strengths) },
      '--ripple': { description: '开启点击涟漪。' },
      '--no-ripple': { description: '关闭点击涟漪。' },
    },
    外观: {
      '--style': { description: '选择配方或导出帧的绘制风格。', values: styles },
      '--fill-text': { description: '指定 text 风格循环使用的填充文字。' },
      '--fill-file': { description: '从 UTF-8 文件读取填充文字，与 --fill-text 互斥。' },
      '--weight': { description: '选择标题字的字重。', values: { regular: '常规字重。', bold: '粗体，默认。' } },
      '--outline': { description: 'ingest 将遮罩内缘一格记为区域 2。' },
      '--paper-ink': { description: 'ingest 设置纸色主题下哪里有墨。', values: {
        keep: '和深色主题一样，越亮墨越多，图标主体完整，黑色部位成为纸色的洞；SVG 默认。',
        invert: '照片式，越暗墨越多，黑眼睛有墨；PNG、JPEG 默认。' } },
      '--theme': { description: '设置配方主题和改色的目标色板。', values: themes },
      '--ink': { description: '用 #RRGGBB 设置目标色板的墨色。' },
      '--bg': { description: '用 #RRGGBB 设置目标色板的背景色。' },
      '--hl': { description: '用 #RRGGBB 设置目标色板的高光色。' },
      '--dot-size': { description: '设置墨点半径，保留各主题的相对倍率。', values: descriptions(dotSizes) },
      '--texture': { description: '控制背景隐纹。', values: descriptions(switches) },
      '--controls': { description: '控制 HTML 页面的控件。', values: descriptions(switches) },
      '--black': { description: '创建配方时设置黑场，取 0 到 1 之间且小于白场的数。' },
      '--white': { description: '创建配方时设置白场，取 0 到 1 之间且大于黑场的数。' },
      '--gamma': { description: '创建配方时设置正数 gamma 以调节中间调。' },
      '--seed': { description: '创建配方时设置随机种子，取安全整数。' },
      '--param': { description: 'gen 的数值参数，按 name=value 重复传入。' },
      '--lum': { description: 'gen expr 的亮度表达式，必填。' },
      '--mask': { description: 'gen expr 的遮罩表达式，省略时亮度大于零处取一。' },
      '--region': { description: 'gen expr 的区域编号表达式，省略时取一。' },
      '--patch': { description: '从 JSON 对象文件覆盖最终配方，嵌套对象按键合并，数组整体替换。' },
    },
    导出: {
      '--output': { description: '用 -o 或 --output 指定输出文件，render 按扩展名导出 SVG、PNG、HTML、TXT，或 .js 网页组件。' },
      '--transparent': { description: 'SVG、PNG 使用透明背景，同时去掉隐纹点。' },
      '--size': { description: 'render 指定 SVG、PNG 画布像素宽高。gen 按每格 8 像素换算，与 --cols、--rows 互斥。' },
      '--fit': { description: '选择图案在指定尺寸内的缩放方式，默认 contain。', values: fits },
      '--cell-px': { description: '设置每格的像素数，与 --size 互斥。' },
      '--cols': { description: '指定正整数列数。图片配方只能维持或减少列数。' },
      '--rows': { description: '指定 gen 的正整数行数，缺省取列数的一半并四舍五入。' },
      '--t': { description: '指定导出帧的时间，单位为秒。' },
      '--title': { description: '指定 HTML 页标题。' },
      '--name': { description: '指定 .js 组件的名字，用于 <inkshoal-art name>，缺省取文件名；只用小写字母、数字和连字符，以字母开头。' },
      '--text': { description: '选择 TXT 字符。', values: { braille: '使用盲文点阵。', ascii: '使用 ASCII 明暗字符。' } },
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
