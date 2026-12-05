import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { pattern } from './pattern';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtimePath = join(root, 'dist/inkshoal-art.runtime.js');

function createBrowserSandbox() {
  const defined = new Map<string, unknown>();
  let defineCount = 0;
  const errors: string[] = [];
  const rafs = new Map<number, (t: number) => void>();
  let nextRaf = 1;
  let canceledRafs = 0;
  let roDisconnected = 0;
  let ioDisconnected = 0;
  const docListeners = new Map<string, Set<Function>>();
  const mqListeners = new Map<string, Set<Function>>();

  class MockElement {
    tagName: string;
    attrs = new Map<string, string>();
    style: Record<string, string> = {};
    hidden = false;
    textContent = '';
    className = '';
    width = 0;
    height = 0;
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
      return { left: 0, top: 0, width: 320, height: 160 };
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
        clearRect() {},
        fillRect() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        fill() {},
        fillText() {},
        getImageData: () => ({ data: new Uint8ClampedArray(24 * 36 * 4) }),
      };
    }
  }

  let ioCallback: ((entries: { target: unknown; isIntersecting: boolean }[]) => void) | null = null;

  class MockResizeObserver {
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
    addEventListener() {},
    removeEventListener() {},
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
      warn: () => {},
      log: () => {},
    },
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;

  return {
    sandbox,
    errors,
    rafs,
    docListeners,
    mqListeners,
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
