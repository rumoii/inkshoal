import { genTypes, type GenType } from '../core/recipe';
import { genDefaults } from '../core/scene-field';

const appearance = 'Appearance, motion and interaction options (--style, --theme, --motion-preset, --interact, ...)\n'
  + 'also work here; run inkshoal options to list them with their preset words.';

const overview = `inkshoal <command> [options]

Commands:
  ingest <image> -o <recipe.json>   Turn a PNG, JPEG or SVG into a recipe
  gen <type> -o <recipe.json>       Procedural source: ${genTypes.join(', ')}
  text "<title>" -o <recipe.json>   Dot or character lettering of an ASCII title
  render <recipe.json> -o <file>    Export by extension: .js web component, .html page, .png, .svg, .txt
  options [--json]                  List every option and preset word

Run inkshoal <command> --help for details, or inkshoal --version.
Example: inkshoal gen wave -o wave.json && inkshoal render wave.json -o wave.html`;

const commands: Record<string, string> = {
  ingest: `inkshoal ingest <image> -o <recipe.json> [options]

  --cols N          Columns sampled from the image (default 140)
  --outline         Add a region channel for outline and body colors
  --paper-ink keep|invert
                    Where paper theme puts ink: keep = brighter is denser, as on
                    dark (SVG default); invert = darker is denser (photo default)
  --motion <file>   Merge a local motion patch (hair, tears and similar)

SVG needs nothing else. PNG and JPEG need ffmpeg and ffprobe on PATH, or
INKSHOAL_FFMPEG set to the directory that holds them.
${appearance}`,
  gen: `inkshoal gen <type> -o <recipe.json> [options]

Types and their --param defaults:
${genTypes.map(type => `  ${type.padEnd(7)} ${type === 'expr' ? 'your own --lum expression; see skill/references/expressions.md'
    : Object.entries(genDefaults(type)).map(([name, value]) => `${name}=${value}`).join(' ')}`).join('\n')}

  --cols N --rows N     Grid size (default 100 × 50; loader 16 × 8)
  --size WxH            Grid from a pixel size, one cell per 8 px
  --param name=value    Override a parameter; repeat for several
  --lum/--mask/--region Channel expressions (gen expr only)

Run inkshoal gen <type> --help for one type.
${appearance}`,
  text: `inkshoal text "<title>" -o <recipe.json> [options]

  --cols N                  Columns (default 140)
  --weight regular|bold     JetBrains Mono weight (default bold)

Titles must be printable ASCII.
${appearance}`,
  render: `inkshoal render <recipe.json> -o <file> [options]

The output extension picks the format:
  .js     zero-dependency <inkshoal-art> web component (--name sets its name)
  .html   single-file page (--title sets the page title, --lang en|zh its buttons)
  .png    image (--size WxH, --fit contain|cover, --transparent, --cell-px N)
  .svg    vector image (same options as .png)
  .txt    terminal text (--text braille|ascii for dot styles)

  --cols N   Resample to N columns
  --t S      Time in seconds of the still frame for .png, .svg and .txt
${appearance}`,
  options: `inkshoal options [--json]

Lists every appearance, motion and interaction option with its preset words.
--json prints the same list as JSON.`,
};

export function helpText(command?: string, type?: string): string {
  if (command === 'gen' && type && (genTypes as readonly string[]).includes(type)) {
    const params = Object.entries(genDefaults(type as GenType));
    return `inkshoal gen ${type} -o <recipe.json> [options]\n\n`
      + (params.length ? params.map(([name, value]) => `  --param ${name}=${value}`).join('\n')
        : '  --lum "<expression>"  required; see skill/references/expressions.md')
      + '\n\nRun inkshoal gen --help for grid and other options.';
  }
  return (command && commands[command]) ?? overview;
}
