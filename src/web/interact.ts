import type { Frame, Interaction } from '../core/index';
import type { Layout } from './render';

export interface InteractorOptions {
  config: Interaction;
  cols: number;
  rows: number;
  canvas: HTMLCanvasElement;
  getLayout: () => Layout;
  isDisabled: () => boolean;
  isControlTarget: (target: EventTarget | null) => boolean;
  onWake: () => void;
}

export interface Interactor {
  readonly enabled: boolean;
  apply(frame: Frame, dt: number, tNow: number): void;
  isActive(): boolean;
  reset(): void;
  onLayoutChange(): void;
  onHide(): void;
}

interface Ripple {
  x: number;
  y: number;
  t0: number;
}

const VEL_SMOOTH_K = 0.35;
const VEL_DECAY_RATE = 6;
const VEL_EPS = 1e-3;
const POS_EPS = 1e-3;
const ACC_EPS = 1e-2;
const RIPPLE_MAX_AGE = 2.2;
const RIPPLE_SPEED = 38;
const RIPPLE_AMP = 3.2;
const RIPPLE_DECAY = 1.6;
const RIPPLE_WIDTH = 3;
// exp(-((6.5 / 3) ** 2)) ≈ 0.0091 < 0.01, so anything beyond ±6.5 cells from the front is skipped.
const RIPPLE_BAND = 6.5;

function falloff(d: number, radius: number): number {
  if (d >= radius) return 0;
  const q = 1 - d / radius;
  return q * q;
}

export function createInteractor(opts: InteractorOptions): Interactor {
  const { config, cols, rows, canvas, getLayout, isDisabled, isControlTarget, onWake } = opts;
  const { mode, ripple, radius, strength, spring } = config;
  const enabled = mode !== 'none' || ripple;

  if (!enabled) {
    return {
      enabled: false,
      apply() {},
      isActive: () => false,
      reset() {},
      onLayoutChange() {},
      onHide() {},
    };
  }

  const usesSprings = mode === 'repel' || mode === 'vortex' || mode === 'scatter';
  const count = cols * rows;
  const ox = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const oy = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const vx = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const vy = usesSprings ? new Float32Array(count) : new Float32Array(0);

  const pointer = { x: -1e9, y: -1e9, vx: 0, vy: 0, inside: false, last: 0 };
  let lastClientX = 0;
  let lastClientY = 0;
  let hasLastClient = false;
  let activeTouchId: number | null = null;

  const ripples: Ripple[] = [];
  let hasSpringOffset = false;
  let springsMoving = false;
  let lensDirty = false;

  function toGrid(clientX: number, clientY: number): [number, number] | null {
    const layout = getLayout();
    if (layout.cell <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    let px: number;
    let py: number;
    if (rect.width > 0 && rect.height > 0) {
      px = (clientX - rect.left) * (layout.width / rect.width);
      py = (clientY - rect.top) * (layout.height / rect.height);
    } else {
      px = clientX * layout.dpr;
      py = clientY * layout.dpr;
    }
    return [(px - layout.originX) / layout.cell, (py - layout.originY) / layout.cell];
  }

  function leavePointer(): void {
    const wasInside = pointer.inside;
    pointer.inside = false;
    pointer.last = 0;
    activeTouchId = null;
    if (!wasInside || isDisabled()) return;
    if (mode === 'lens') {
      lensDirty = true;
      onWake();
    } else if (usesSprings && hasSpringOffset) {
      springsMoving = true;
      onWake();
    }
  }

  function handlePointerMove(e: PointerEvent): void {
    if (isDisabled()) return;
    if (e.pointerType === 'touch' && activeTouchId !== null && e.pointerId !== activeTouchId) {
      return;
    }
    const pos = toGrid(e.clientX, e.clientY);
    if (!pos) return;
    const [gx, gy] = pos;
    const now = performance.now();
    if (pointer.inside && pointer.last > 0) {
      const dt = Math.max(1, now - pointer.last) / 1000;
      pointer.vx = pointer.vx * (1 - VEL_SMOOTH_K) + ((gx - pointer.x) / dt) * VEL_SMOOTH_K;
      pointer.vy = pointer.vy * (1 - VEL_SMOOTH_K) + ((gy - pointer.y) / dt) * VEL_SMOOTH_K;
    }
    pointer.x = gx;
    pointer.y = gy;
    pointer.inside = true;
    pointer.last = now;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    hasLastClient = true;

    if (mode === 'lens') {
      lensDirty = true;
      onWake();
    } else if (usesSprings) {
      springsMoving = true;
      onWake();
    }
  }

  function handlePointerDown(e: PointerEvent): void {
    if (isDisabled()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isControlTarget(e.target)) return;
    if (e.pointerType === 'touch') {
      if (activeTouchId !== null && e.pointerId !== activeTouchId) return;
      activeTouchId = e.pointerId;
    }
    const pos = toGrid(e.clientX, e.clientY);
    if (!pos) return;
    const [gx, gy] = pos;
    const now = performance.now();
    if (!pointer.inside) {
      pointer.vx = 0;
      pointer.vy = 0;
    }
    pointer.x = gx;
    pointer.y = gy;
    pointer.inside = true;
    pointer.last = now;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    hasLastClient = true;

    let shouldWake = false;
    if (ripple) {
      ripples.push({ x: gx, y: gy, t0: now / 1000 });
      shouldWake = true;
    }
    if (mode === 'lens') {
      lensDirty = true;
      shouldWake = true;
    } else if (mode === 'repel') {
      springsMoving = true;
      shouldWake = true;
    }
    if (shouldWake) onWake();
  }

  function handlePointerUpOrCancel(e: PointerEvent): void {
    if (e.pointerType === 'mouse') return;
    if (activeTouchId !== null && e.pointerId !== activeTouchId) return;
    leavePointer();
  }

  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  window.addEventListener('pointerdown', handlePointerDown, { passive: true });
  window.addEventListener('pointerup', handlePointerUpOrCancel, { passive: true });
  window.addEventListener('pointercancel', handlePointerUpOrCancel, { passive: true });
  document.documentElement.addEventListener('pointerleave', leavePointer);
  window.addEventListener('blur', leavePointer);

  function reset(): void {
    if (usesSprings) {
      ox.fill(0);
      oy.fill(0);
      vx.fill(0);
      vy.fill(0);
    }
    ripples.length = 0;
    pointer.vx = 0;
    pointer.vy = 0;
    pointer.last = 0;
    hasSpringOffset = false;
    springsMoving = false;
    lensDirty = false;
  }

  function onLayoutChange(): void {
    if (!pointer.inside || !hasLastClient) return;
    const pos = toGrid(lastClientX, lastClientY);
    if (!pos) return;
    pointer.x = pos[0];
    pointer.y = pos[1];
    pointer.vx = 0;
    pointer.vy = 0;
    pointer.last = 0;
  }

  function onHide(): void {
    pointer.inside = false;
    pointer.vx = 0;
    pointer.vy = 0;
    pointer.last = 0;
    activeTouchId = null;
  }

  function apply(frame: Frame, dt: number, tNow: number): void {
    const { x, y, V } = frame;
    const n = x.length;
    const R = radius;
    const R2 = R * R;
    const St = strength;

    if (usesSprings) {
      if (dt > 0) {
        const k = spring * spring;
        const c = 2 * spring * 0.55;
        const speed = Math.hypot(pointer.vx, pointer.vy);
        const decay = Math.exp(-dt * VEL_DECAY_RATE);
        pointer.vx *= decay;
        pointer.vy *= decay;
        if (Math.hypot(pointer.vx, pointer.vy) < VEL_EPS) {
          pointer.vx = 0;
          pointer.vy = 0;
        }
        const active = pointer.inside && (mode === 'repel' || speed > 0);
        if (active || springsMoving || hasSpringOffset) {
          const px = pointer.x;
          const py = pointer.y;
          const pvx = pointer.vx;
          const pvy = pointer.vy;
          let maxPos = 0;
          let maxVel = 0;
          let maxAcc = 0;
          for (let i = 0; i < n; i++) {
            let fx = 0;
            let fy = 0;
            if (active) {
              const dx = x[i] - px;
              const dy = y[i] - py;
              const d2 = dx * dx + dy * dy;
              if (d2 < R2 && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                const w = falloff(d, R);
                const nx = dx / d;
                const ny = dy / d;
                if (mode === 'repel') {
                  const f = w * St * k * R * 0.35;
                  fx = nx * f;
                  fy = ny * f;
                } else if (mode === 'vortex') {
                  const spin = Math.min(speed, 120) * 0.9 * St * w;
                  const side = Math.sign(nx * pvy - ny * pvx) || 1;
                  fx = (-ny * side * spin + pvx * 0.25 * w * St) * k * 0.12;
                  fy = (nx * side * spin + pvy * 0.25 * w * St) * k * 0.12;
                } else if (mode === 'scatter') {
                  const push = Math.min(speed, 150) * St * w * 1.4;
                  vx[i] += nx * push * dt;
                  vy[i] += ny * push * dt;
                }
              }
            }
            const ax = fx - k * ox[i] - c * vx[i];
            const ay = fy - k * oy[i] - c * vy[i];
            vx[i] += ax * dt;
            vy[i] += ay * dt;
            ox[i] += vx[i] * dt;
            oy[i] += vy[i] * dt;
            x[i] += ox[i];
            y[i] += oy[i];

            const ap = Math.max(Math.abs(ox[i]), Math.abs(oy[i]));
            if (ap > maxPos) maxPos = ap;
            const av = Math.max(Math.abs(vx[i]), Math.abs(vy[i]));
            if (av > maxVel) maxVel = av;
            const aa = Math.max(Math.abs(ax), Math.abs(ay));
            if (aa > maxAcc) maxAcc = aa;
          }

          if (!active) {
            if (maxPos < POS_EPS && maxVel < VEL_EPS) {
              for (let i = 0; i < n; i++) {
                x[i] -= ox[i];
                y[i] -= oy[i];
              }
              ox.fill(0);
              oy.fill(0);
              vx.fill(0);
              vy.fill(0);
              hasSpringOffset = false;
              springsMoving = false;
            } else {
              hasSpringOffset = true;
              springsMoving = true;
            }
          } else {
            hasSpringOffset = maxPos >= POS_EPS;
            if (mode === 'repel') {
              springsMoving = maxVel >= VEL_EPS || maxAcc >= ACC_EPS;
            } else {
              springsMoving = speed >= VEL_EPS || maxPos >= POS_EPS || maxVel >= VEL_EPS;
            }
          }
        }
      } else if (hasSpringOffset) {
        for (let i = 0; i < n; i++) {
          x[i] += ox[i];
          y[i] += oy[i];
        }
      }
    }

    if (mode === 'lens') {
      lensDirty = false;
      if (pointer.inside) {
        const px = pointer.x;
        const py = pointer.y;
        for (let i = 0; i < n; i++) {
          const dx = x[i] - px;
          const dy = y[i] - py;
          const d2 = dx * dx + dy * dy;
          if (d2 >= R2) continue;
          const w = falloff(Math.sqrt(d2), R);
          const m = 0.45 * St * w;
          x[i] = px + dx * (1 + m);
          y[i] = py + dy * (1 + m);
          V[i] = Math.min(1, V[i] * (1 + 0.8 * St * w));
        }
      }
    }

    for (let j = ripples.length - 1; j >= 0; j--) {
      const r = ripples[j];
      const age = Math.max(0, tNow - r.t0);
      if (age > RIPPLE_MAX_AGE) {
        ripples.splice(j, 1);
        continue;
      }
      const front = age * RIPPLE_SPEED;
      const amp = RIPPLE_AMP * St * Math.exp(-age * RIPPLE_DECAY);
      const minR = Math.max(0, front - RIPPLE_BAND);
      const maxR = front + RIPPLE_BAND;
      const minR2 = minR * minR;
      const maxR2 = maxR * maxR;
      for (let i = 0; i < n; i++) {
        const dx = x[i] - r.x;
        const dy = y[i] - r.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2 || d2 < minR2 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const q = (d - front) / RIPPLE_WIDTH;
        const g = Math.exp(-(q * q));
        if (g < 0.01) continue;
        const scale = (amp * g) / d;
        x[i] += dx * scale;
        y[i] += dy * scale;
      }
    }
  }

  function isActive(): boolean {
    if (isDisabled()) return false;
    return (
      springsMoving ||
      lensDirty ||
      ripples.length > 0 ||
      (pointer.inside && (mode === 'vortex' || mode === 'scatter') && (pointer.vx !== 0 || pointer.vy !== 0))
    );
  }

  return {
    enabled: true,
    apply,
    isActive,
    reset,
    onLayoutChange,
    onHide,
  };
}
