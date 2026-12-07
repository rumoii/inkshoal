import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import type { ImageRGBA } from '../core';

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], maxBuffer: number): Buffer {
  const directory = process.env.INKSHOAL_FFMPEG;
  const name = process.platform === 'win32' ? tool + '.exe' : tool;
  const binary = directory ? join(resolve(directory), name) : name;
  const result = spawnSync(binary, args, { maxBuffer, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  if (result.error) {
    if ((result.error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(`Cannot find ${tool}. Install ffmpeg (including ffprobe) or set INKSHOAL_FFMPEG to its directory.`);
    }
    throw result.error;
  }
  if (result.status !== 0) throw new Error(`${tool}: ${result.stderr.toString().trim() || result.signal || result.status}`);
  return result.stdout;
}

export function decodeImage(filename: string): ImageRGBA {
  const file = resolve(filename);
  const info = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
    '-of', 'json', file], 1024 * 1024);
  const stream = JSON.parse(info.toString()).streams?.[0];
  const w = stream?.width, h = stream?.height;
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1) {
    throw new Error('ffprobe: no image dimensions in ' + filename);
  }
  // ffmpeg applies the orientation metadata (a portrait phone photo is stored sideways), which
  // can swap width and height, so the size comes from the PAM header of the decoded frame.
  const size = w * h * 4;
  const pam = run('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-map', '0:v:0',
    '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'pam', '-pix_fmt', 'rgba', 'pipe:1'], size + 65536);
  const end = pam.indexOf('ENDHDR\n');
  const header = end < 0 ? '' : pam.subarray(0, end).toString('latin1');
  const field = (name: string) => Number(new RegExp(`^${name} (\\d+)$`, 'm').exec(header)?.[1]);
  const pw = field('WIDTH'), ph = field('HEIGHT');
  if (!header.startsWith('P7\n') || field('DEPTH') !== 4 || pw * ph !== w * h) {
    throw new Error('ffmpeg: unexpected PAM output for ' + filename);
  }
  const data = pam.subarray(end + 'ENDHDR\n'.length);
  if (data.length !== size) throw new Error(`ffmpeg: expected ${size} RGBA bytes, got ${data.length}`);
  return { w: pw, h: ph, data };
}
