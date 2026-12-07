import type { Frame, Interaction, Marks } from '../core/index';
import type { GlyphOffsets, Layout } from './render';

export interface InteractorOptions {
  config: Interaction;
  cols: number;
  rows: number;
  canvas: HTMLCanvasElement;
  getLayout: () => Layout;
  isDisabled: () => boolean;
  isControlTarget: (target: EventTarget | null) => boolean;
  onWake: () => void;
  scope?: 'window' | 'element';
}

export interface Interactor {
  readonly enabled: boolean;
  apply(frame: Frame, dt: number, tNow: number): void;
  applyMarks(marks: Marks, dt: number, tNow: number): GlyphOffsets | null;
  isActive(): boolean;
  needsApply(): boolean;
  reset(): void;
  onLayoutChange(): void;
  onHide(): void;
  destroy(): void;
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
  const {
    config,
    cols,
    rows,
    canvas,
    getLayout,
    isDisabled,
    isControlTarget,
    onWake,
    scope = 'window',
  } = opts;
  const { mode, ripple, radius, strength, spring } = config;
  const enabled = mode !== 'none' || ripple;

  if (!enabled) {
    return {
      enabled: false,
      apply() {},
      applyMarks: () => null,
      isActive: () => false,
      needsApply: () => false,
      reset() {},
      onLayoutChange() {},
      onHide() {},
      destroy() {},
    };
  }

  const usesSprings = mode === 'repel' || mode === 'vortex' || mode === 'scatter';
  const count = cols * rows;
  const ox = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const oy = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const vx = usesSprings ? new Float32Array(count) : new Float32Array(0);
  const vy = usesSprings ? new Float32Array(count) : new Float32Array(0);

  let glyphDx = new Float32Array(0);
  let glyphDy = new Float32Array(0);

  const pointer = { x: -1e9, y: -1e9, vx: 0, vy: 0, inside: false, last: 0 };
  let lastClientX = 0;
  let lastClientY = 0;
  let hasLastClient = false;
  let activeTouchId: number | null = null;
  let destroyed = false;

  const ripples: Ripple[] = [];
  // The component lets the page scroll over the art, so a finger that lands on it may be
  // starting a scroll. Its ripple waits for a pointerup; a pointercancel (the browser took
  // the gesture) drops it. The full-screen page does not scroll and ripples on press.
  const deferTouchRipple = scope === 'element';
  let pendingTap: { id: number; x: number; y: number } | null = null;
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
    if (!wasInside || isDisabled() || destroyed) return;
    if (mode === 'lens') {
      lensDirty = true;
      onWake();
    } else if (usesSprings && hasSpringOffset) {
      springsMoving = true;
      onWake();
    }
  }

  function recordPointer(e: PointerEvent, gx: number, gy: number, now: number): void {
    pointer.x = gx;
    pointer.y = gy;
    pointer.inside = true;
    pointer.last = now;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    hasLastClient = true;
  }

  function handlePointerMove(e: PointerEvent): void {
    if (destroyed || isDisabled()) return;
    if (e.pointerType === 'touch' && activeTouchId !== null && e.pointerId !== activeTouchId) return;
    const pos = toGrid(e.clientX, e.clientY);
    if (!pos) return;
    const [gx, gy] = pos;
    const now = performance.now();
    if (pointer.inside && pointer.last > 0) {
      const dt = Math.max(1, now - pointer.last) / 1000;
      pointer.vx = pointer.vx * (1 - VEL_SMOOTH_K) + ((gx - pointer.x) / dt) * VEL_SMOOTH_K;
      pointer.vy = pointer.vy * (1 - VEL_SMOOTH_K) + ((gy - pointer.y) / dt) * VEL_SMOOTH_K;
    }
    recordPointer(e, gx, gy, now);
    if (mode === 'lens') {
      lensDirty = true;
      onWake();
    } else if (usesSprings) {
      springsMoving = true;
      onWake();
    }
  }

  function handlePointerDown(e: PointerEvent): void {
    if (destroyed || isDisabled()) return;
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
    recordPointer(e, gx, gy, now);

    let shouldWake = false;
    if (ripple && e.pointerType === 'touch' && deferTouchRipple) {
      pendingTap = { id: e.pointerId, x: gx, y: gy };
    } else if (ripple) {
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
    if (destroyed || e.pointerType === 'mouse') return;
    if (activeTouchId !== null && e.pointerId !== activeTouchId) return;
    if (pendingTap && pendingTap.id === e.pointerId) {
      if (e.type === 'pointerup' && !isDisabled()) {
        ripples.push({ x: pendingTap.x, y: pendingTap.y, t0: performance.now() / 1000 });
        onWake();
      }
      pendingTap = null;
    }
    leavePointer();
  }

  const moveTarget: EventTarget = scope === 'element' ? canvas : window;
  const leaveTarget: EventTarget = scope === 'element' ? canvas : document.documentElement;
  const passive = { passive: true };
  const listeners: [EventTarget, string, EventListener, AddEventListenerOptions?][] = [
    [moveTarget, 'pointermove', handlePointerMove as EventListener, passive],
    [moveTarget, 'pointerdown', handlePointerDown as EventListener, passive],
    [window, 'pointerup', handlePointerUpOrCancel as EventListener, passive],
    [window, 'pointercancel', handlePointerUpOrCancel as EventListener, passive],
    [leaveTarget, 'pointerleave', leavePointer],
    [window, 'blur', leavePointer],
  ];
  for (const [target, event, fn, opt] of listeners) target.addEventListener(event, fn, opt);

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

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    for (const [target, event, fn] of listeners) target.removeEventListener(event, fn);
    pointer.inside = false;
    activeTouchId = null;
    reset();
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

  function stepSprings(dt: number, coordX: Float32Array | null, coordY: Float32Array | null): void {
    if (!usesSprings || dt <= 0) return;
    const R = radius;
    const R2 = R * R;
    const St = strength;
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
    if (!active && !springsMoving && !hasSpringOffset) return;

    const px = pointer.x;
    const py = pointer.y;
    const pvx = pointer.vx;
    const pvy = pointer.vy;
    let maxPos = 0;
    let maxVel = 0;
    let maxAcc = 0;
    for (let i = 0; i < count; i++) {
      let fx = 0;
      let fy = 0;
      if (active) {
        const cx = coordX ? coordX[i] : (i % cols) + 0.5;
        const cy = coordY ? coordY[i] : ((i / cols) | 0) + 0.5;
        const dx = cx - px;
        const dy = cy - py;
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
      const ap = Math.max(Math.abs(ox[i]), Math.abs(oy[i]));
      if (ap > maxPos) maxPos = ap;
      const av = Math.max(Math.abs(vx[i]), Math.abs(vy[i]));
      if (av > maxVel) maxVel = av;
      const aa = Math.max(Math.abs(ax), Math.abs(ay));
      if (aa > maxAcc) maxAcc = aa;
    }

    if (!active) {
      if (maxPos < POS_EPS && maxVel < VEL_EPS) {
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
      springsMoving =
        mode === 'repel'
          ? maxVel >= VEL_EPS || maxAcc >= ACC_EPS
          : speed >= VEL_EPS || maxPos >= POS_EPS || maxVel >= VEL_EPS;
    }
  }

  function applyLensPoints(
    x: Float32Array,
    y: Float32Array,
    n: number,
    scaleArr: Float32Array | null,
    boost: number,
    clampOne: boolean,
  ): void {
    if (mode !== 'lens') return;
    lensDirty = false;
    if (!pointer.inside) return;
    const px = pointer.x;
    const py = pointer.y;
    const R = radius;
    const R2 = R * R;
    for (let i = 0; i < n; i++) {
      const dx = x[i] - px;
      const dy = y[i] - py;
      const d2 = dx * dx + dy * dy;
      if (d2 >= R2) continue;
      const w = falloff(Math.sqrt(d2), R);
      const m = 0.45 * strength * w;
      x[i] = px + dx * (1 + m);
      y[i] = py + dy * (1 + m);
      if (scaleArr) {
        const next = scaleArr[i] * (1 + boost * strength * w);
        scaleArr[i] = clampOne && next > 1 ? 1 : next;
      }
    }
  }

  function applyRipplesPoints(x: Float32Array, y: Float32Array, n: number, tNow: number): void {
    for (let j = ripples.length - 1; j >= 0; j--) {
      const r = ripples[j];
      const age = Math.max(0, tNow - r.t0);
      if (age > RIPPLE_MAX_AGE) {
        ripples.splice(j, 1);
        continue;
      }
      const front = age * RIPPLE_SPEED;
      const amp = RIPPLE_AMP * strength * Math.exp(-age * RIPPLE_DECAY);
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
        const s = (amp * g) / d;
        x[i] += dx * s;
        y[i] += dy * s;
      }
    }
  }

  function apply(frame: Frame, dt: number, tNow: number): void {
    const { x, y, V } = frame;
    stepSprings(dt, x, y);
    if (hasSpringOffset) {
      for (let i = 0; i < x.length; i++) {
        x[i] += ox[i];
        y[i] += oy[i];
      }
    }
    applyLensPoints(x, y, x.length, V, 0.8, true);
    applyRipplesPoints(x, y, x.length, tNow);
  }

  function applyMarks(marks: Marks, dt: number, tNow: number): GlyphOffsets | null {
    stepSprings(dt, null, null);

    if (marks.kind === 'squares' || marks.kind === 'dots') {
      const { n, x, y } = marks;
      if (hasSpringOffset) {
        for (let i = 0; i < n; i++) {
          const c = Math.max(0, Math.min(cols - 1, Math.floor(x[i])));
          const r = Math.max(0, Math.min(rows - 1, Math.floor(y[i])));
          const idx = r * cols + c;
          x[i] += ox[idx];
          y[i] += oy[idx];
        }
      }
      applyLensPoints(x, y, n, marks.kind === 'squares' ? marks.size : marks.r, 0.5, false);
      applyRipplesPoints(x, y, n, tNow);
      return null;
    }

    const gCols = marks.cols;
    const gRows = marks.rows;
    const total = gCols * gRows;
    if (!hasSpringOffset && !(mode === 'lens' && pointer.inside) && ripples.length === 0) {
      if (mode === 'lens') lensDirty = false;
      return null;
    }
    if (glyphDx.length !== total) {
      glyphDx = new Float32Array(total);
      glyphDy = new Float32Array(total);
    }
    const rowScale = 1 / (marks.cellAspect > 0 ? marks.cellAspect : 0.5);
    for (let gr = 0, gi = 0; gr < gRows; gr++) {
      const cy = (gr + 0.5) * rowScale;
      const srOff = Math.max(0, Math.min(rows - 1, Math.floor(cy))) * cols;
      for (let gc = 0; gc < gCols; gc++, gi++) {
        const idx = srOff + Math.max(0, Math.min(cols - 1, gc));
        glyphDx[gi] = gc + 0.5 + (hasSpringOffset ? ox[idx] : 0);
        glyphDy[gi] = cy + (hasSpringOffset ? oy[idx] : 0);
      }
    }
    applyLensPoints(glyphDx, glyphDy, total, null, 0, false);
    applyRipplesPoints(glyphDx, glyphDy, total, tNow);
    for (let gr = 0, gi = 0; gr < gRows; gr++) {
      const cy = (gr + 0.5) * rowScale;
      for (let gc = 0; gc < gCols; gc++, gi++) {
        glyphDx[gi] -= gc + 0.5;
        glyphDy[gi] -= cy;
      }
    }
    return { dx: glyphDx, dy: glyphDy, cols: gCols, rows: gRows };
  }

  function isActive(): boolean {
    if (destroyed || isDisabled()) return false;
    return (
      springsMoving ||
      lensDirty ||
      ripples.length > 0 ||
      (pointer.inside && (mode === 'vortex' || mode === 'scatter') && (pointer.vx !== 0 || pointer.vy !== 0))
    );
  }

  function needsApply(): boolean {
    if (destroyed || isDisabled()) return false;
    return isActive() || hasSpringOffset || (mode === 'lens' && pointer.inside);
  }

  return {
    enabled: true,
    apply,
    applyMarks,
    isActive,
    needsApply,
    reset,
    onLayoutChange,
    onHide,
    destroy,
  };
}
