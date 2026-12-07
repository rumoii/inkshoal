import {
  createScene,
  parseRecipe,
  resampleRecipe,
  stillTime,
  type Recipe,
  type Scene,
  type SceneTheme,
} from '../core/index';
import { DEFAULT_MONO_FONT, onFontsChanged } from './glyphs';
import { createInteractor, type Interactor } from './interact';
import { computeLayout, type Layout } from './render';
import { isGlyphSkin, isInteractionNone, isMotionStatic, renderSceneFrame } from './scene-render';

const TAG_NAME = 'inkshoal-art';
const MAX_DT = 0.1;
const INTERACT_MAX_DT = 0.05;
const COMPONENT_MARGIN_RATIO = 0.02;
const TARGET_CELL_PX = 7;
const MAX_ANIMATED_GLYPH_COLS = 80;
const RESIZE_INTERVAL_MS = 100;

const BASE_STYLES =
  `:host{display:block;width:100%;background:var(--inkshoal-bg,transparent);overflow:hidden;line-height:0}` +
  `:host([hidden]),[hidden]{display:none}` +
  `canvas{display:block;width:100%;height:100%}` +
  `.error{display:flex;align-items:center;justify-content:center;width:100%;height:100%;min-height:2.5em;padding:8px 12px;` +
  `box-sizing:border-box;font:13px/1.4 ${DEFAULT_MONO_FONT};color:#f87171;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`;

type RegistryEntry = { ok: true; recipe: Recipe } | { ok: false; error: string };

interface Controller {
  connect(): void;
  disconnect(): void;
  attr(name: string, oldVal: string | null, newVal: string | null): void;
  onRecipe(entry: RegistryEntry): void;
}

const registry = new Map<string, RegistryEntry>();
const subscribers = new Map<string, Set<Controller>>();

function subscribe(name: string, ctrl: Controller): void {
  let set = subscribers.get(name);
  if (!set) {
    set = new Set();
    subscribers.set(name, set);
  }
  set.add(ctrl);
}

const warnedNames = new Set<string>();

// Registration may legitimately come later than the element, so only complain once the page
// has finished loading: by then a missing name is a missing script or a misspelled name.
function warnIfNeverRegistered(name: string): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const check = () => {
    if (registry.has(name) || warnedNames.has(name)) return;
    warnedNames.add(name);
    console.warn(`[inkshoal-art] no recipe named "${name}" is registered. `
      + `Load the component file exported for it (${name}.js, or the file rendered with --name ${name}) and check the spelling of name="${name}".`);
  };
  if (document.readyState === 'complete') setTimeout(check, 0);
  else window.addEventListener('load', () => setTimeout(check, 0), { once: true });
}

function unsubscribe(name: string, ctrl: Controller): void {
  const set = subscribers.get(name);
  if (!set) return;
  set.delete(ctrl);
  if (set.size === 0) subscribers.delete(name);
}

function componentColumns(recipe: Recipe, width: number, attr: string | null): number {
  const pinned = Number(attr);
  const kind = recipe.skin.kind;
  // Characters become unreadable below ~7px, so only character styles follow the container.
  // Dots and squares still read at 2–3px, and photos need that density to keep a face.
  let auto = kind === 'dots' || kind === 'squares' ? recipe.grid.cols : Math.max(1, Math.round(width / TARGET_CELL_PX));
  // Drawing every glyph each frame costs ~121ms at 1920px (274 columns) and ~18ms at 80.
  // Lift this cap once glyphs are pre-rendered; `cols` still overrides it.
  if (auto > MAX_ANIMATED_GLYPH_COLS && !isMotionStatic(recipe) && kind !== 'dots' && kind !== 'squares') auto = MAX_ANIMATED_GLYPH_COLS;
  const cols = pinned > 0 && Number.isSafeInteger(pinned) ? pinned : auto;
  return recipe.field ? Math.min(cols, recipe.grid.cols) : cols;
}

function createController(host: HTMLElement): Controller {
  let aspectStyle: HTMLStyleElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let errorEl: HTMLDivElement | null = null;

  if (typeof host.attachShadow === 'function') {
    const shadow = host.attachShadow({ mode: 'open' });
    const baseStyle = document.createElement('style');
    baseStyle.textContent = BASE_STYLES;
    aspectStyle = document.createElement('style');
    canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    errorEl = document.createElement('div');
    errorEl.className = 'error';
    errorEl.setAttribute('role', 'alert');
    errorEl.hidden = true;
    shadow.append(baseStyle, aspectStyle, canvas, errorEl);
    ctx = canvas.getContext('2d', { alpha: true });
  }

  let connected = false;
  let subscribedName: string | null = null;
  let recipe: Recipe | null = null;
  let scene: Scene | null = null;
  let currentTheme: SceneTheme = 'dark';
  let followSystem = false;
  let motionStatic = true;
  let noInteraction = true;
  let interactor: Interactor | null = null;

  let layout: Layout = { dpr: 1, width: 0, height: 0, originX: 0, originY: 0, cell: 0 };
  let tAnim = 0;
  let rafId = 0;
  let resizeTimer = 0;
  let lastNow = 0;
  let inView = true;
  let reducedMotion = false;
  let dirty = false;
  let runtimeErrorLogged = false;

  const cleanups: (() => void)[] = [];
  let mqLight: MediaQueryList | null = null;
  let unsubDpr: (() => void) | null = null;
  let unsubFonts: (() => void) | null = null;

  function listen<T extends Event>(
    target: EventTarget,
    event: string,
    fn: (e: T) => void,
  ): () => void {
    target.addEventListener(event, fn as EventListener);
    return () => target.removeEventListener(event, fn as EventListener);
  }

  const isPausedAttr = (): boolean => host.hasAttribute('paused');
  const isInteractiveDisabled = (): boolean =>
    reducedMotion ||
    noInteraction ||
    host.getAttribute('interactive')?.toLowerCase() === 'false';

  // The page keeps scrolling and zooming over the art: a tap still reaches the
  // interactor, and a drag ends in pointercancel once the browser starts to pan.
  function syncTouchAction(): void {
    if (canvas) canvas.style.touchAction = isInteractiveDisabled() ? 'auto' : 'manipulation';
  }

  function setError(message: string): void {
    const hasErr = Boolean(message);
    if (canvas) canvas.hidden = hasErr;
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = !hasErr;
    }
  }

  function stopLoop(): void {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastNow = 0;
  }

  function needsLoop(): boolean {
    if (!connected || !scene || !inView || document.hidden || reducedMotion) return false;
    if (!motionStatic && !isPausedAttr()) return true;
    return !isInteractiveDisabled() && Boolean(interactor?.isActive());
  }

  function renderFrame(now: number, interactDt: number): void {
    if (!ctx || !scene || layout.width <= 0 || layout.height <= 0) return;
    dirty = false;
    try {
      renderSceneFrame(
        ctx,
        scene,
        tAnim,
        layout,
        isInteractiveDisabled() ? null : interactor,
        interactDt,
        now / 1000,
        { background: false },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (!runtimeErrorLogged) {
        runtimeErrorLogged = true;
        console.error(`[inkshoal-art] "${subscribedName ?? ''}": ${message}`);
      }
      stopLoop();
      setError(message);
    }
  }

  function paint(forceSize = false): void {
    if (forceSize || layout.width <= 0 || layout.height <= 0) {
      syncSize(true);
      return;
    }
    if (document.hidden || !inView) dirty = true;
    else renderFrame(performance.now(), 0);
  }

  function tick(now: number): void {
    rafId = 0;
    if (!connected || !scene || !inView || document.hidden || reducedMotion) {
      lastNow = 0;
      return;
    }
    const rawDt = lastNow > 0 ? Math.max(0, (now - lastNow) / 1000) : 0;
    lastNow = now;
    if (!motionStatic && !isPausedAttr()) {
      tAnim += Math.min(MAX_DT, rawDt);
    }
    renderFrame(now, rawDt > 0 ? Math.min(INTERACT_MAX_DT, rawDt) : 1 / 60);
    if (needsLoop()) rafId = requestAnimationFrame(tick);
    else lastNow = 0;
  }

  function ensureLoop(): void {
    if (!rafId && needsLoop()) {
      lastNow = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  function buildGrid(source: Recipe, cols: number, surface: HTMLCanvasElement): Scene {
    const next = createScene(resampleRecipe(source, cols), { theme: currentTheme });
    interactor?.destroy();
    interactor = createInteractor({
      config: source.interaction,
      cols,
      rows: next.rows,
      canvas: surface,
      getLayout: () => layout,
      isDisabled: isInteractiveDisabled,
      isControlTarget: () => false,
      scope: 'element',
      onWake: () => {
        if (connected && inView && !document.hidden && !isInteractiveDisabled()) ensureLoop();
      },
    });
    return next;
  }

  function syncSize(forceRender: boolean): void {
    if (!recipe || !canvas) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cols = componentColumns(recipe, rect.width, host.getAttribute('cols'));
    const previousScene = scene;
    if (!scene || cols !== scene.cols) {
      scene = buildGrid(recipe, cols, canvas);
      ensureLoop();
    }
    const next = computeLayout(
      rect.width,
      rect.height,
      window.devicePixelRatio || 1,
      scene.cols,
      scene.rows,
      COMPONENT_MARGIN_RATIO,
    );
    const changed =
      next.width !== layout.width ||
      next.height !== layout.height ||
      next.cell !== layout.cell ||
      next.originX !== layout.originX ||
      next.originY !== layout.originY ||
      next.dpr !== layout.dpr;
    if (changed) {
      layout = next;
      canvas.width = next.width;
      canvas.height = next.height;
      interactor?.onLayoutChange();
    }
    if (changed || scene !== previousScene || forceRender) {
      if (document.hidden || (!inView && !forceRender)) dirty = true;
      else renderFrame(performance.now(), 0);
    }
  }

  function resolveTheme(r: Recipe): SceneTheme {
    const attr = host.getAttribute('theme');
    const pref = attr === 'dark' || attr === 'paper' || attr === 'auto' ? attr : r.theme;
    followSystem = pref === 'auto';
    return pref === 'auto' ? (mqLight?.matches ? 'paper' : 'dark') : pref;
  }

  function rebuildScene(theme: SceneTheme): void {
    if (!recipe || theme === currentTheme) return;
    currentTheme = theme;
    if (!scene) return;
    scene = createScene(scene.recipe, { theme });
    interactor?.reset();
    paint();
  }

  function teardownRecipe(): void {
    stopLoop();
    window.clearTimeout(resizeTimer);
    resizeTimer = 0;
    interactor?.destroy();
    interactor = null;
    unsubFonts?.();
    unsubFonts = null;
    recipe = null;
    scene = null;
    dirty = false;
    runtimeErrorLogged = false;
    layout = { dpr: 1, width: 0, height: 0, originX: 0, originY: 0, cell: 0 };
    if (aspectStyle) aspectStyle.textContent = '';
    if (ctx && canvas && canvas.width > 0 && canvas.height > 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function syncLabel(): void {
    if (!canvas || !recipe) return;
    canvas.setAttribute('aria-label', host.getAttribute('label') || recipe.source.name || subscribedName || 'inkshoal');
  }

  function mountRecipe(nextRecipe: Recipe): void {
    teardownRecipe();
    setError('');
    recipe = nextRecipe;
    motionStatic = isMotionStatic(nextRecipe);
    noInteraction = isInteractionNone(nextRecipe);
    currentTheme = resolveTheme(nextRecipe);
    tAnim = motionStatic || reducedMotion ? stillTime(nextRecipe) : 0;

    if (aspectStyle) {
      aspectStyle.textContent = `:host{aspect-ratio:${nextRecipe.grid.cols}/${nextRecipe.grid.rows}}`;
    }
    if (canvas) {
      syncLabel();
    }
    syncTouchAction();
    if (isGlyphSkin(nextRecipe.skin.kind)) {
      unsubFonts = onFontsChanged(() => {
        if (connected && scene) paint();
      });
    }
    syncSize(true);
  }

  function onRecipe(entry: RegistryEntry): void {
    if (!connected) return;
    if (!entry.ok) {
      teardownRecipe();
      setError(entry.error);
      return;
    }
    mountRecipe(entry.recipe);
  }

  function unbindName(): void {
    if (subscribedName !== null) {
      unsubscribe(subscribedName, ctrl);
      subscribedName = null;
    }
  }

  function bindName(rawName: string | null): void {
    const next = rawName && rawName.trim() ? rawName.trim() : null;
    if (next === subscribedName && recipe) return;
    unbindName();
    teardownRecipe();
    if (!next) {
      setError('');
      return;
    }
    subscribedName = next;
    subscribe(next, ctrl);
    const entry = registry.get(next);
    if (entry) onRecipe(entry);
    else {
      setError('');
      warnIfNeverRegistered(next);
    }
  }

  function watchDpr(): void {
    unsubDpr?.();
    unsubDpr = null;
    if (!connected || typeof window === 'undefined' || !window.matchMedia) return;
    unsubDpr = listen(window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`), 'change', () => {
      watchDpr();
      syncSize(true);
    });
  }

  const ctrl: Controller = {
    connect() {
      if (connected) return;
      connected = true;
      mqLight = window.matchMedia('(prefers-color-scheme: light)');
      const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotion = mqReduce.matches;
      cleanups.push(
        listen(mqLight, 'change', () => {
          if (followSystem && recipe) rebuildScene(resolveTheme(recipe));
        }),
        listen<MediaQueryListEvent>(mqReduce, 'change', (e) => {
          reducedMotion = e.matches;
          syncTouchAction();
          if (reducedMotion) {
            stopLoop();
            interactor?.reset();
            if (recipe) {
              tAnim = stillTime(recipe);
              paint();
            }
          } else {
            ensureLoop();
          }
        }),
        listen(document, 'visibilitychange', () => {
          if (document.hidden) {
            stopLoop();
            interactor?.onHide();
          } else if (inView) {
            if (dirty) renderFrame(performance.now(), 0);
            ensureLoop();
          }
        }),
      );
      watchDpr();

      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => {
          if (resizeTimer || !recipe) return;
          resizeTimer = window.setTimeout(() => {
            resizeTimer = 0;
            syncSize(false);
          }, RESIZE_INTERVAL_MS);
        });
        ro.observe(host);
        cleanups.push(() => ro.disconnect());
      }
      if (typeof IntersectionObserver !== 'undefined') {
        inView = false;
        const io = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.target !== host || entry.isIntersecting === inView) continue;
              inView = entry.isIntersecting;
              if (inView) {
                syncSize(false);
                if (dirty) paint();
                ensureLoop();
              } else {
                stopLoop();
                interactor?.onHide();
              }
            }
          },
          { threshold: 0.01 },
        );
        io.observe(host);
        cleanups.push(() => io.disconnect());
      } else {
        inView = true;
      }
      bindName(host.getAttribute('name'));
    },

    disconnect() {
      if (!connected) return;
      connected = false;
      stopLoop();
      teardownRecipe();
      unbindName();
      unsubDpr?.();
      unsubDpr = null;
      mqLight = null;
      while (cleanups.length) cleanups.pop()!();
    },

    attr(name, oldVal, newVal) {
      if (oldVal === newVal || !connected) return;
      if (name === 'name') {
        bindName(newVal);
      } else if (name === 'cols') {
        syncSize(false);
      } else if (name === 'label') {
        syncLabel();
      } else if (name === 'theme') {
        if (recipe) rebuildScene(resolveTheme(recipe));
      } else if (name === 'paused') {
        if (isPausedAttr()) {
          if (!needsLoop()) stopLoop();
        } else {
          ensureLoop();
        }
      } else if (name === 'interactive') {
        syncTouchAction();
        if (isInteractiveDisabled()) {
          interactor?.reset();
          if (!needsLoop()) stopLoop();
          paint();
        }
      }
    },

    onRecipe,
  };

  return ctrl;
}

const BaseElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined'
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

export class InkshoalArt extends BaseElement {
  static observedAttributes = ['name', 'cols', 'theme', 'paused', 'interactive', 'label'];

  static register(name: string, recipeJson: unknown): boolean {
    if (typeof name !== 'string' || !name.trim()) {
      console.error('[inkshoal-art] register: expected a non-empty recipe name');
      return false;
    }
    let entry: RegistryEntry;
    try {
      entry = { ok: true, recipe: parseRecipe(recipeJson) };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[inkshoal-art] "${name}": ${message}`);
      entry = { ok: false, error: message };
    }
    registry.set(name, entry);
    const subs = subscribers.get(name);
    if (subs) {
      for (const ctrl of [...subs]) ctrl.onRecipe(entry);
    }
    return entry.ok;
  }

  private _c: Controller;

  constructor() {
    super();
    this._c = createController(this);
  }

  connectedCallback(): void {
    this._c.connect();
  }

  disconnectedCallback(): void {
    this._c.disconnect();
  }

  attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    this._c.attr(name, oldVal, newVal);
  }
}

export function defineInkshoalElement(): typeof InkshoalArt {
  const g = globalThis as unknown as { InkshoalArt?: typeof InkshoalArt };
  if (typeof customElements !== 'undefined') {
    const existing = customElements.get(TAG_NAME) as typeof InkshoalArt | undefined;
    if (existing) {
      if (!g.InkshoalArt) g.InkshoalArt = existing;
      return existing;
    }
    customElements.define(TAG_NAME, InkshoalArt);
  }
  if (!g.InkshoalArt) g.InkshoalArt = InkshoalArt;
  return g.InkshoalArt;
}

defineInkshoalElement();
