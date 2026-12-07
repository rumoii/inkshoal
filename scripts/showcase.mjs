// Renders the README showcase images into docs/showcase/ from sources in this repository,
// through the built CLI, so the pictures always match what the current code produces.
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

  const lock = join(work, 'lock.json');
  run('ingest', join('fixtures', 'lock.svg'), '--style', 'squares', '--cols', '40', '-o', lock);
  run('render', lock, '-o', join(out, 'lock.png'), ...tile);

  const wave = join(work, 'wave.json');
  run('gen', 'wave', '--cols', '64', '--rows', '48', '-o', wave);
  run('render', wave, '--t', '2', '-o', join(out, 'wave.png'), ...tile);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${out}: nun.png, lock.png, wave.png`);
