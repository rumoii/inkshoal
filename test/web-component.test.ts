import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { motionPresets } from '../src/core/presets';
import { pattern } from './pattern';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtimePath = join(root, 'dist/inkshoal-art.runtime.js');

function createBrowserSandbox() {
  const defined = new Map<string, unknown>();
  let defineCount = 0;
  const errors: string[] = [];
  const warnings: string[] = [];
  const rafs = new Map<number, (t: number) => void>();
  let nextRaf = 1;
  let canceledRafs = 0;
  let roDisconnected = 0;
  let ioDisconnected = 0;
  const docListeners = new Map<string, Set<Function>>();
  const mqListeners = new Map<string, Set<Function>>();
  const winListeners = new Map<string, Set<Function>>();

  class MockElement {
    tagName: string;
    attrs = new Map<string, string>();
    style: Record<string, string> = {};
    hidden = false;
    textContent = '';
    className = '';
    width = 0;
    height = 0;
    rect = { left: 0, top: 0, width: 320, height: 160 };
    inkColumns = new Set<number>();
    dotColumns = new Set<number>();
    children: MockElement[] = [];
    shadowRoot: MockElement | null = null;
    listeners = new Map<string, Set<Function>>();
    constructor(tag = 'div') {
      this.tagName = tag;
    }
    attachShadow() {
      this.shadowRoot = new MockElement('#shadow');
      return this.shadowRoot;
    }
    append(...nodes: MockElement[]) {
      this.children.push(...nodes);
    }
    setAttribute(k: string, v: string) {
      const old = this.attrs.get(k) ?? null;
      this.attrs.set(k, v);
      (this as unknown as { attributeChangedCallback?: Function }).attributeChangedCallback?.(k, old, v);
    }
    getAttribute(k: string) {
      return this.attrs.get(k) ?? null;
    }
    hasAttribute(k: string) {
      return this.attrs.has(k);
    }
    removeAttribute(k: string) {
      const old = this.attrs.get(k) ?? null;
      this.attrs.delete(k);
      (this as unknown as { attributeChangedCallback?: Function }).attributeChangedCallback?.(k, old, null);
    }
    getBoundingClientRect() {
      return this.rect;
    }
    addEventListener(ev: string, fn: Function) {
      if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
      this.listeners.get(ev)!.add(fn);
    }
    removeEventListener(ev: string, fn: Function) {
      this.listeners.get(ev)?.delete(fn);
    }
    getContext() {
      return {
        setTransform() {},
        clearRect: () => { this.inkColumns.clear(); this.dotColumns.clear(); },
        fillRect() {},
        beginPath() {},
        moveTo() {},
        arc: (x: number) => this.dotColumns.add(x),
        fill() {},
        fillText: (_glyph: string, x: number) => this.inkColumns.add(x),
        getImageData: () => ({ data: new Uint8ClampedArray(24 * 36 * 4) }),
      };
    }
  }

  let ioCallback: ((entries: { target: unknown; isIntersecting: boolean }[]) => void) | null = null;
  let resizeCallback: (() => void) | undefined;

  class MockResizeObserver {
    constructor(cb: () => void) { resizeCallback = cb; }
    observe() {}
    disconnect() {
      roDisconnected++;
    }
  }

  class MockIntersectionObserver {
    constructor(cb: (entries: { target: unknown; isIntersecting: boolean }[]) => void) {
      ioCallback = cb;
    }
    observe() {}
    disconnect() {
      ioDisconnected++;
    }
  }

  const sandbox: Record<string, unknown> = {
    HTMLElement: MockElement,
    ResizeObserver: MockResizeObserver,
    IntersectionObserver: MockIntersectionObserver,
    customElements: {
      get: (name: string) => defined.get(name),
      define: (name: string, ctor: unknown) => {
        if (defined.has(name)) throw new Error(`Already defined: ${name}`);
        defined.set(name, ctor);
        defineCount++;
      },
    },
    document: {
      hidden: false,
      documentElement: new MockElement('html'),
      createElement: (tag: string) => new MockElement(tag),
      addEventListener: (ev: string, fn: Function) => {
        if (!docListeners.has(ev)) docListeners.set(ev, new Set());
        docListeners.get(ev)!.add(fn);
      },
      removeEventListener: (ev: string, fn: Function) => {
        docListeners.get(ev)?.delete(fn);
      },
    },
    window: null as unknown,
    devicePixelRatio: 2,
    matchMedia: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: (_ev: string, fn: Function) => {
        if (!mqListeners.has(query)) mqListeners.set(query, new Set());
        mqListeners.get(query)!.add(fn);
      },
      removeEventListener: (_ev: string, fn: Function) => {
        mqListeners.get(query)?.delete(fn);
      },
    }),
    addEventListener: (ev: string, fn: Function) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev)!.add(fn);
    },
    removeEventListener: (ev: string, fn: Function) => {
      winListeners.get(ev)?.delete(fn);
    },
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb: (t: number) => void) => {
      const id = nextRaf++;
      rafs.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      if (rafs.delete(id)) canceledRafs++;
    },
    performance: { now: () => 100 },
    console: {
      error: (...args: unknown[]) => errors.push(args.map(String).join(' ')),
      warn: (...args: unknown[]) => warnings.push(args.map(String).join(' ')),
      log: () => {},
    },
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s: string) => Buffer.from(s, 'binary').toString('base64'),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  return {
    sandbox,
    errors,
    warnings,
    rafs,
    docListeners,
    mqListeners,
    winListeners,
    MockElement,
    resize(host: MockElement, width: number) {
      host.rect.width = width;
      resizeCallback?.();
    },
    get defineCount() {
      return defineCount;
    },
    get canceledRafs() {
      return canceledRafs;
    },
    get roDisconnected() {
      return roDisconnected;
    },
    get ioDisconnected() {
      return ioDisconnected;
    },
    triggerIntersect(target: unknown, isIntersecting: boolean) {
      ioCallback?.([{ target, isIntersecting }]);
    },
  };
}

describe('inkshoal-art runtime bundle', () => {
  it('registers once across duplicate loads, validates recipes, handles late registration and clean disconnect', () => {
    expect(existsSync(runtimePath)).toBe(true);
    const code = readFileSync(runtimePath, 'utf8');
    // All six styles plus the JetBrains Mono glyph-table fallback (about 5 KB) bring the
    // runtime to ~49.7 KB minified, ~21 KB gzip. Past this budget, load the fallback table
    // lazily instead of raising the limit again.
    expect(code.length).toBeLessThanOrEqual(52 * 1024);

    const env = createBrowserSandbox();
    // Load runtime twice in the same page context
    runInNewContext(code, env.sandbox);
    const firstCtor = env.sandbox.InkshoalArt as {
      new (): Record<string, unknown>;
      register(name: string, recipe: unknown): boolean;
    };
    runInNewContext(code, env.sandbox);
    expect(env.defineCount).toBe(1);
    expect(env.sandbox.InkshoalArt).toBe(firstCtor);
    expect(env.errors).toEqual([]);

    // Invalid recipe logs once and displays single-line error inside element shadow DOM
    expect(firstCtor.register('broken', { inkshoal: 99 })).toBe(false);
    expect(env.errors).toHaveLength(1);
    const badEl = new firstCtor() as unknown as {
      setAttribute(k: string, v: string): void;
      connectedCallback(): void;
      disconnectedCallback(): void;
      shadowRoot: { children: { hidden: boolean; textContent: string; className: string }[] };
    };
    badEl.setAttribute('name', 'broken');
    badEl.connectedCallback();
    const errDiv = badEl.shadowRoot.children.find((c) => c.className === 'error')!;
    expect(errDiv.hidden).toBe(false);
    expect(errDiv.textContent).toContain('inkshoal');
    badEl.disconnectedCallback();

    // Late registration: connect animated element before register(), then register()
    const animated = {
      ...pattern(),
      motion: { breath: { amp: 1, period: 10 }, sway: [], drip: [], assemble: { dur: 0, spread: 0 } },
    };
    const el = new firstCtor() as unknown as {
      setAttribute(k: string, v: string): void;
      connectedCallback(): void;
      disconnectedCallback(): void;
      shadowRoot: { children: { tagName: string; width: number; height: number }[] };
    };
    el.setAttribute('name', 'late');
    el.connectedCallback();
    env.triggerIntersect(el, true);
    expect(env.rafs.size).toBe(0);

    expect(firstCtor.register('late', animated)).toBe(true);
    const canvas = el.shadowRoot.children.find((c) => c.tagName === 'canvas')!;
    expect(canvas.width).toBe(640); // 320 * dpr(2)
    expect(canvas.height).toBe(320); // 160 * dpr(2)
    expect(env.rafs.size).toBe(1);

    // Out of viewport pauses rAF
    env.triggerIntersect(el, false);
    expect(env.rafs.size).toBe(0);

    // Back in viewport resumes rAF
    env.triggerIntersect(el, true);
    expect(env.rafs.size).toBe(1);

    // Disconnect cleans up rAF, observers, and global listeners
    el.disconnectedCallback();
    expect(env.rafs.size).toBe(0);
    expect(env.roDisconnected).toBeGreaterThanOrEqual(2);
    expect(env.ioDisconnected).toBeGreaterThanOrEqual(2);
    expect(env.docListeners.get('visibilitychange')?.size ?? 0).toBe(0);
    for (const set of env.mqListeners.values()) {
      expect(set.size).toBe(0);
    }
  });
});

function mountGrid(source: 'gen' | 'image', width: number, cols?: string, kind: 'ascii' | 'dots' = 'ascii', speed = 0) {
  const env = createBrowserSandbox();
  runInNewContext(readFileSync(runtimePath, 'utf8'), env.sandbox);
  const Art = env.sandbox.InkshoalArt as {
    new(): InstanceType<typeof env.MockElement> & { connectedCallback(): void; disconnectedCallback(): void };
    register(name: string, recipe: unknown): boolean;
    observedAttributes: string[];
  };
  const { field, ...base } = pattern(64, 32);
  const channel = (byte: number) => Buffer.alloc(field.w * field.h, byte).toString('base64');
  expect(Art.register('grid', { ...base, skin: kind === 'ascii' ? { ...base.skin, kind, ramp: 'X' } : { ...base.skin, kind, thr: 0 },
    motion: motionPresets.still.value, ...(source === 'gen' ? { source: { gen: { type: 'expr', lum: '.5', speed } } }
      : { field: { ...field, lum: channel(128), mask: channel(255) } }) })).toBe(true);
  const host = new Art();
  host.rect.width = width;
  host.setAttribute('name', 'grid');
  if (cols !== undefined) host.setAttribute('cols', cols);
  host.connectedCallback();
  env.triggerIntersect(host, true);
  const canvas = host.shadowRoot!.children.find(el => el.tagName === 'canvas')!;
  return { env, Art, host, canvas };
}

describe('component column density', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('uses CSS pixels and coalesces a resize burst into one new grid', () => {
    const { env, host, canvas } = mountGrid('gen', 300);
    expect(canvas.inkColumns.size).toBe(43); // DPR is 2.
    const pointer = () => [...canvas.listeners.get('pointermove')!][0];
    const first = pointer();
    env.resize(host, 301);
    vi.advanceTimersByTime(100);
    expect(pointer()).toBe(first); // Same rounded columns, same grid-bound interactor.

    for (const width of [350, 560, 700]) {
      env.resize(host, width);
      vi.advanceTimersByTime(30);
      expect(canvas.inkColumns.size).toBe(43);
    }
    vi.advanceTimersByTime(10);
    expect(canvas.inkColumns.size).toBe(100);
    expect(pointer()).not.toBe(first);
    expect(canvas.listeners.get('pointermove')!.size).toBe(1);
    expect(host.shadowRoot!.children[1].textContent).toContain('64/32');
    env.resize(host, 140);
    host.disconnectedCallback();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('honors explicit cols and returns to auto on removal or cols="auto"', () => {
    const { env, Art, host, canvas } = mountGrid('gen', 300, '24');
    expect(canvas.inkColumns.size).toBe(24);
    expect(Art.observedAttributes).toContain('cols');
    env.resize(host, 560);
    vi.advanceTimersByTime(100);
    expect(canvas.inkColumns.size).toBe(24);
    host.setAttribute('theme', 'paper');
    expect(canvas.inkColumns.size).toBe(24);
    host.setAttribute('cols', 'auto');
    expect(canvas.inkColumns.size).toBe(80);
    host.setAttribute('cols', '1');
    expect(canvas.inkColumns.size).toBe(1);
    host.removeAttribute('cols');
    expect(canvas.inkColumns.size).toBe(80);
    expect(env.errors).toEqual([]);
    host.disconnectedCallback();
  });

  it('resamples images from the registered field and caps both modes at its original columns', () => {
    const { env, host, canvas } = mountGrid('image', 140);
    expect(canvas.inkColumns.size).toBe(20);
    env.resize(host, 350);
    vi.advanceTimersByTime(100);
    expect(canvas.inkColumns.size).toBe(50);
    env.resize(host, 700);
    vi.advanceTimersByTime(100);
    expect(canvas.inkColumns.size).toBe(64);
    host.setAttribute('cols', '16');
    expect(canvas.inkColumns.size).toBe(16);
    host.setAttribute('cols', '120');
    expect(canvas.inkColumns.size).toBe(64);
    expect(env.errors).toEqual([]);
    host.disconnectedCallback();
  });

  it('caps automatic columns at 80 for animated character art, unless cols is set', () => {
    const moving = mountGrid('gen', 1920, undefined, 'ascii', 1);
    expect(moving.canvas.inkColumns.size).toBe(80);
    moving.host.setAttribute('cols', '200');
    expect(moving.canvas.inkColumns.size).toBe(200);
    expect(moving.env.errors).toEqual([]);
    moving.host.disconnectedCallback();
    const still = mountGrid('gen', 1920);
    expect(still.canvas.inkColumns.size).toBe(274);
    still.host.disconnectedCallback();
  });

  it('keeps the recipe columns for dot styles, where small cells still read well', () => {
    const { env, host, canvas } = mountGrid('image', 140, undefined, 'dots');
    expect(canvas.dotColumns.size).toBe(64);
    env.resize(host, 700);
    vi.advanceTimersByTime(100);
    expect(canvas.dotColumns.size).toBe(64);
    host.setAttribute('cols', '16');
    expect(canvas.dotColumns.size).toBe(16);
    expect(env.errors).toEqual([]);
    host.disconnectedCallback();
  });
});

describe('component touch gestures', () => {
  it('lets the page pan and zoom over interactive art, and leaves touch alone when interaction is off', () => {
    const { host, canvas } = mountGrid('gen', 320);
    expect(canvas.listeners.get('pointerdown')?.size).toBe(1);
    expect(canvas.style.touchAction).toBe('manipulation');
    host.setAttribute('interactive', 'false');
    expect(canvas.style.touchAction).toBe('auto');
    host.removeAttribute('interactive');
    expect(canvas.style.touchAction).toBe('manipulation');
    host.disconnectedCallback();
  });

  it('ripples on a touch only once the finger lifts as a tap, and at once for a mouse click', () => {
    const env = createBrowserSandbox();
    runInNewContext(readFileSync(runtimePath, 'utf8'), env.sandbox);
    const Art = env.sandbox.InkshoalArt as {
      new(): InstanceType<typeof env.MockElement> & { connectedCallback(): void; disconnectedCallback(): void };
      register(name: string, recipe: unknown): boolean;
    };
    expect(Art.register('pond', { ...pattern(), motion: motionPresets.still.value,
      interaction: { mode: 'none', ripple: true } })).toBe(true);
    const host = new Art();
    host.setAttribute('name', 'pond');
    host.connectedCallback();
    env.triggerIntersect(host, true);
    const canvas = host.shadowRoot!.children.find(el => el.tagName === 'canvas')!;
    const fire = (target: Map<string, Set<Function>>, type: string, e: Record<string, unknown>) => {
      for (const fn of [...(target.get(type) ?? [])]) fn({ type, clientX: 100, clientY: 60, button: 0, target: canvas, ...e });
    };
    const settle = () => {
      for (let i = 0; i < 400 && env.rafs.size > 0; i++) {
        const [id, cb] = [...env.rafs][0];
        env.rafs.delete(id);
        cb(100);
      }
    };
    settle();
    expect(env.rafs.size).toBe(0);

    // A drag that the browser turns into a page scroll: no ripple.
    fire(canvas.listeners, 'pointerdown', { pointerType: 'touch', pointerId: 1 });
    fire(env.winListeners, 'pointercancel', { pointerType: 'touch', pointerId: 1 });
    expect(env.rafs.size).toBe(0);

    // A tap: the ripple starts when the finger lifts.
    fire(canvas.listeners, 'pointerdown', { pointerType: 'touch', pointerId: 2 });
    expect(env.rafs.size).toBe(0);
    fire(env.winListeners, 'pointerup', { pointerType: 'touch', pointerId: 2 });
    expect(env.rafs.size).toBe(1);
    settle();

    // A mouse click ripples on press, as before.
    fire(canvas.listeners, 'pointerdown', { pointerType: 'mouse', pointerId: 3 });
    expect(env.rafs.size).toBe(1);
    expect(env.errors).toEqual([]);
    host.disconnectedCallback();
  });
});

describe('component labels and missing recipes', () => {
  it('reads the label attribute first and falls back to the recipe or element name', () => {
    const { host, canvas } = mountGrid('gen', 320);
    expect(canvas.getAttribute('aria-label')).toBe('grid');
    host.setAttribute('label', 'Rotating globe');
    expect(canvas.getAttribute('aria-label')).toBe('Rotating globe');
    host.removeAttribute('label');
    expect(canvas.getAttribute('aria-label')).toBe('grid');
    host.disconnectedCallback();
  });

  it('warns once after page load when a name is never registered', async () => {
    const { env, Art } = mountGrid('gen', 320);
    (env.sandbox.document as { readyState: string }).readyState = 'complete';
    for (let i = 0; i < 2; i++) {
      const missing = new Art();
      missing.setAttribute('name', 'typo');
      missing.connectedCallback();
    }
    await new Promise(resolve => setTimeout(resolve, 5));
    expect(env.warnings).toHaveLength(1);
    expect(env.warnings[0]).toContain('"typo"');
    expect(env.errors).toEqual([]);
  });
});
