// Renders the README showcase images into docs/showcase/ from sources in this repository,
// through the built CLI, so the pictures always match what the current code produces.
// The spinning torus is rendered frame by frame with --t and joined into a GIF by ffmpeg.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = join('dist', 'cli.js');
if (!existsSync(cli)) throw new Error('dist/cli.js is missing. Run pnpm build first.');

const out = join('docs', 'showcase');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'inkshoal-showcase-'));
const run = (...args) => execFileSync(process.execPath, [cli, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
// One tile size keeps the three images aligned in the README table.
const tile = ['--size', '640x480'];

try {
  run('render', join('fixtures', 'nun.recipe.json'), '-o', join(out, 'nun.png'), ...tile);

  // A lit torus that turns once every 3 seconds; 64 x 40 cells fill the tile best.
  const seconds = 3;
  const fps = 20;
  const torus = join(work, 'torus.json');
  run('gen', 'torus', '--cols', '64', '--rows', '40', '--style', 'ascii', '--param', 'major=0.62',
    '--motion-preset', 'flow', '--param', `spin=${(2 * Math.PI) / seconds}`, '-o', torus);
  const frames = join(work, 'frames');
  mkdirSync(frames);
  for (let i = 0; i < seconds * fps; i++) {
    run('render', torus, '--t', (i / fps).toFixed(4), ...tile, '-o', join(frames, `f${String(i).padStart(4, '0')}.png`));
  }
  // The art is grayscale, so 32 colors without dithering keep the GIF small and the glyphs crisp.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(fps), '-i', join(frames, 'f%04d.png'),
    '-filter_complex', 'split[a][b];[a]palettegen=max_colors=32:stats_mode=full[p];[b][p]paletteuse=dither=none',
    '-loop', '0', join(out, 'torus.gif')]);

  // A ringed planet from an expression: a banded lit sphere plus a tilted torus ring,
  // with the ring hidden where it passes behind the planet.
  const planet = join(work, 'planet.json');
  run('gen', 'expr', '--cols', '80', '--rows', '60', '--style', 'microdot', '--lum',
    'max(sphere(px,py,0.5,0.6)*(0.75+0.25*sin(14*py+2*sin(3*px))), torus(px,py,0.82,0.05,1.25,0.4)*(abs(py)>0.08||length(px,py)>0.5))',
    '-o', planet);
  run('render', planet, '-o', join(out, 'planet.png'), ...tile);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${out}: nun.png, torus.gif, planet.png`);
