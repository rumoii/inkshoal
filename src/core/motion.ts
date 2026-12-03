import type { Drip, Motion, Recipe } from './recipe';
import { clamp, rng, smooth, TAU } from './rng';
import type { Scene } from './scene';

export function stillTime(recipe: Recipe): number {
  const { dur, spread } = recipe.motion.assemble;
  return dur + spread + 1 / 60;
}

export function displacement(motion: Motion, u: number, v: number, t: number, breath: number, out: number[]) {
  const b = motion.breath;
  let du = (u - b.cx) * 0.005 * breath;
  let dv = -0.010 * breath * smooth(b.liftV0, b.liftV1, v) + (v - b.cy) * 0.005 * breath;
  for (const s of motion.sway) {
    const weight = smooth(s.r0, s.r1, Math.abs(u - s.cx)) * smooth(s.v0, s.v1, v);
    if (weight === 0 || s.amp === 0) continue;
    const wave = 0.65 * Math.sin(t * 1.1 + v * 7 + (u > s.cx ? 1.3 : 0))
      + 0.35 * Math.sin(t * 0.53 + v * 13 + u * 4);
    du += s.amp * 0.016 * weight * wave;
    dv += s.amp * 0.004 * weight * Math.cos(t * 0.9 + u * 9);
  }
  out[0] = du;
  out[1] = dv;
}

export function assemblyProgress(scene: Scene, i: number, t: number): number {
  const { dur } = scene.recipe.motion.assemble;
  const local = t - scene.delay[i];
  return dur === 0 ? Number(local >= 0) : clamp(local / dur, 0, 1);
}

const DECAY = 1.3, ACCEL = 0.01, MIN_SPEED = 0.018;
// At this age, even a trail of strength 1 rounds to zero in a Float32Array.
const TRAIL_LIFETIME = 150 * Math.LN2 * DECAY;

export function prepareEmitter(d: Drip, seed: number, index: number) {
  const stream = seed + 99 + index, first = 0.6 + index * 0.8;
  const { u, rate } = d;
  // The nth drop owns four draws. A seek can reconstruct it without advancing
  // any earlier drop, including beyond the precomputed prefix.
  function emission(n: number) {
    const random = rng(stream, n * 4);
    const origin = u + (random() - 0.5) * 0.01;
    const speed = MIN_SPEED + random() * 0.012, phase = random() * TAU;
    const jitter = (random() - 0.5) * 0.4;
    const offset = n === 0 ? 0 : (n + jitter) / rate;
    return { origin, speed, phase, offset };
  }
  const prefix = Array.from({ length: rate === 0 ? 0 : 64 }, (_, n) => emission(n));
  return { ...d, first, emissionAt: (n: number) => prefix[n] ?? emission(n) };
}

function passageTime(distance: number, speed: number): number {
  return 2 * distance / (speed + Math.sqrt(speed * speed + 2 * ACCEL * distance));
}

export function dripTrail(scene: Scene, t: number): Float32Array {
  const { cols, rows } = scene;
  const trail = new Float32Array(cols * rows);
  for (const e of scene.emitters) {
    const elapsed = t - e.first;
    if (e.rate === 0 || elapsed < 0) continue;
    const visibleLen = Math.min(e.len, 1 - e.v);
    const maxAge = passageTime(visibleLen, MIN_SPEED) + TRAIL_LIFETIME;
    // Jitter is at most ±0.2 beats, including beyond the precomputed prefix.
    const first = Math.max(0, Math.ceil((elapsed - maxAge) * e.rate - 0.2));
    const last = Math.floor(elapsed * e.rate + 0.2);
    if (!Number.isSafeInteger(last)) throw new RangeError('t × drip.rate exceeds exact event indices');
    for (let n = first; n <= last; n++) {
      const { origin, speed, phase, offset } = e.emissionAt(n);
      const age = elapsed - offset;
      if (age < 0 || age > maxAge) continue;
      const distance = Math.min(visibleLen, speed * age + 0.5 * ACCEL * age * age);
      const startRow = Math.min(rows - 1, Math.floor(e.v * rows));
      const lastRow = Math.min(rows - 1, Math.floor((e.v + distance) * rows));
      for (let row = startRow; row <= lastRow; row++) {
        // Each row has one fixed track cell. Seeking while the head is in the
        // row must not move an already deposited trail into another column.
        const entry = Math.max(0, row / rows - e.v);
        const end = Math.min(distance, (row + 1) / rows - e.v);
        const passed = passageTime(end, speed);
        const fade = 1 - smooth(0.7, 1, entry / e.len);
        const strength = fade * Math.exp(-Math.max(0, age - passed) / DECAY);
        const u = origin + 0.015 * (Math.cos(e.v * 40 + phase) - Math.cos((e.v + entry) * 40 + phase));
        const col = clamp(Math.floor(u * cols), 0, cols - 1), cell = row * cols + col;
        if (strength > trail[cell]) trail[cell] = strength;
      }
    }
  }
  return trail;
}
