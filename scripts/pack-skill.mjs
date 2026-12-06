// Packs skill/ (with its built bin/) and LICENSE into release/inkshoal-skill-v<version>.zip,
// unpacking to a single inkshoal/ folder. Pass an output path to write elsewhere.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const out = resolve(process.argv[2] ?? join('release', `inkshoal-skill-v${version}.zip`));

for (const file of ['SKILL.md', 'bin/inkshoal.mjs', 'bin/resvg.wasm', 'bin/web-template.html', 'bin/inkshoal-art.runtime.js']) {
  if (!existsSync(join('skill', file))) throw new Error(`skill/${file} is missing. Run pnpm build first.`);
}

async function walk(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await walk(path));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

const sources = (await walk('skill')).map(path => [path, 'inkshoal/' + relative('skill', path).replaceAll('\\', '/')]);
sources.push(['LICENSE', 'inkshoal/LICENSE']);
sources.sort((a, b) => a[1] < b[1] ? -1 : 1);

// A fixed timestamp keeps the archive identical for identical inputs.
const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const UTF8_NAMES = 0x0800, DEFLATE = 8, VERSION_NEEDED = 20;
const locals = [], centrals = [];
let offset = 0;
for (const [path, name] of sources) {
  const data = await readFile(path);
  const packed = deflateRawSync(data, { level: 9 });
  const nameBytes = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(VERSION_NEEDED, 4);
  local.writeUInt16LE(UTF8_NAMES, 6);
  local.writeUInt16LE(DEFLATE, 8);
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(VERSION_NEEDED, 4);
  central.writeUInt16LE(VERSION_NEEDED, 6);
  central.writeUInt16LE(UTF8_NAMES, 8);
  central.writeUInt16LE(DEFLATE, 10);
  central.writeUInt16LE(DOS_TIME, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE(offset, 42);
  locals.push(local, nameBytes, packed);
  centrals.push(central, nameBytes);
  offset += local.length + nameBytes.length + packed.length;
}
const directory = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(sources.length, 8);
end.writeUInt16LE(sources.length, 10);
end.writeUInt32LE(directory.length, 12);
end.writeUInt32LE(offset, 16);

await mkdir(dirname(out), { recursive: true });
const temporary = out + '.tmp';
await writeFile(temporary, Buffer.concat([...locals, directory, end]));
await rename(temporary, out);
console.log(`${out} (${sources.length} files)`);
