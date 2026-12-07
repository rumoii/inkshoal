import {
  createScene,
  parseRecipe,
  stillTime,
  type Recipe,
  type Scene,
  type SceneTheme,
} from '../core/index';
import { onFontsChanged } from './glyphs';
import { createInteractor } from './interact';
import { computeLayout, hexToRgb, type Layout } from './render';
import { isGlyphSkin, isInteractionNone, isMotionStatic, renderSceneFrame } from './scene-render';

const TRANSITION_MS = 300;
const HUD_HIDE_MS = 2500;
const MAX_DT = 0.1;
const INTERACT_MAX_DT = 0.05;

function easeInOut(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

function hasControls(recipe: Recipe): boolean {
  const value = (recipe as unknown as Record<string, unknown>).controls;
  return typeof value === 'boolean' ? value : true;
}

function readRecipe(): Recipe {
  const el = document.getElementById('inkshoal-recipe');
  if (!el) throw new Error('Missing #inkshoal-recipe script element');
  return parseRecipe(el.textContent ?? '');
}

function showFatalError(message: string): void {
  const box = document.getElementById('error');
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

const strings = {
  en: {
    art: 'inkshoal art', named: (name: string) => `inkshoal art: ${name}`, controls: 'Playback controls',
    wordmark: 'inkshoal', toPaper: 'Switch to the paper theme (T)', toDark: 'Switch to the dark theme (T)',
    play: 'Play (Space)', pause: 'Pause (Space)', replay: 'Replay the entrance (R)',
  },
  zh: {
    art: 'inkshoal 点阵图', named: (name: string) => `inkshoal 点阵图：${name}`, controls: '画面控制',
    wordmark: 'inkshoal 墨群', toPaper: '切换到纸色主题 (T)', toDark: '切换到深色主题 (T)',
    play: '播放 (空格)', pause: '暂停 (空格)', replay: '重播进场 (R)',
  },
};

function main(): void {
  // `render --lang` writes <html lang>; the page speaks the language the user asked in.
  const text = document.documentElement.lang.toLowerCase().startsWith('zh') ? strings.zh : strings.en;
  let recipe: Recipe;
  try {
    recipe = readRecipe();
  } catch (err) {
    showFatalError(err instanceof Error ? err.message : 'Unable to parse inkshoal recipe.');
    return;
  }

  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  const motionStatic = isMotionStatic(recipe);
  const noInteraction = isInteractionNone(recipe);
  const controlsVisible = hasControls(recipe);

  const hud = document.getElementById('hud');
  let btnTheme: HTMLButtonElement | null = null;
  let btnPlay: HTMLButtonElement | null = null;
  let btnReplay: HTMLButtonElement | null = null;

  if (!controlsVisible) {
    hud?.remove();
  } else {
    btnTheme = document.getElementById('btn-theme') as HTMLButtonElement | null;
    btnPlay = document.getElementById('btn-play') as HTMLButtonElement | null;
    btnReplay = document.getElementById('btn-replay') as HTMLButtonElement | null;
    hud?.setAttribute('aria-label', text.controls);
    const wordmark = hud?.querySelector('.wordmark');
    if (wordmark) wordmark.textContent = text.wordmark;
    btnReplay?.setAttribute('aria-label', text.replay);
    if (btnReplay) btnReplay.title = text.replay;
    if (motionStatic) {
      btnPlay?.remove();
      btnReplay?.remove();
      btnPlay = null;
      btnReplay = null;
    }
  }

  canvas.setAttribute(
    'aria-label',
    recipe.source.name ? text.named(recipe.source.name) : text.art,
  );

  const mqLight = window.matchMedia('(prefers-color-scheme: light)');
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  const systemTheme = (): SceneTheme => (mqLight.matches ? 'paper' : 'dark');

  let followSystem = recipe.theme === 'auto';
  let currentTheme: SceneTheme = recipe.theme === 'auto' ? systemTheme() : recipe.theme;
  let scene: Scene = createScene(recipe, { theme: currentTheme });
  let reducedMotion = mqReduce.matches;
  let paused = motionStatic || reducedMotion;
  let started = false;
  let tAnim = motionStatic || reducedMotion ? stillTime(recipe) : 0;
  let rafId = 0;
  let lastNow = 0;

  let layout: Layout = computeLayout(
    window.innerWidth,
    window.innerHeight,
    window.devicePixelRatio || 1,
    scene.cols,
    scene.rows,
  );
  canvas.width = layout.width;
  canvas.height = layout.height;

  // Offscreen snapshot used for smooth 300ms crossfade between themes.
  let snapshotCanvas: HTMLCanvasElement | null = null;
  let snapshotCtx: CanvasRenderingContext2D | null = null;
  let transitionStart = 0;
  let transitioning = false;

  const interactor = createInteractor({
    config: recipe.interaction,
    cols: scene.cols,
    rows: scene.rows,
    canvas,
    getLayout: () => layout,
    isDisabled: () => reducedMotion || noInteraction,
    isControlTarget: (target) =>
      controlsVisible && target instanceof Element && target.closest('#hud .controls, button') !== null,
    onWake: () => {
      if (!document.hidden && !reducedMotion && !noInteraction) {
        started = true;
        ensureLoop();
      }
    },
  });

  function applyThemeVars(theme: SceneTheme): void {
    const palette = recipe.palette[theme];
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.setProperty('--bg', palette.bg);
    root.style.setProperty('--ink', palette.ink);
    root.style.setProperty('--hl', palette.hl);
    root.style.setProperty('--bg-rgb', hexToRgb(palette.bg).join(', '));
    root.style.setProperty('--ink-rgb', hexToRgb(palette.ink).join(', '));
    root.style.setProperty('--hl-rgb', hexToRgb(palette.hl).join(', '));
    root.style.colorScheme = theme === 'paper' ? 'light' : 'dark';
    syncThemeButton();
  }

  function syncThemeButton(): void {
    if (!btnTheme) return;
    const nextLabel = currentTheme === 'dark' ? text.toPaper : text.toDark;
    btnTheme.setAttribute('aria-label', nextLabel);
    btnTheme.title = nextLabel;
    btnTheme.dataset.mode = currentTheme;
  }

  function syncPlayButton(): void {
    if (!btnPlay) return;
    const label = paused ? text.play : text.pause;
    btnPlay.setAttribute('aria-label', label);
    btnPlay.title = label;
    btnPlay.setAttribute('aria-pressed', String(paused));
    btnPlay.dataset.state = paused ? 'paused' : 'playing';
  }

  function stopLoop(): void {
    if (rafId !== 0) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastNow = 0;
  }

  function renderAt(t: number, now: number, interactDt = 0): void {
    try {
      renderSceneFrame(
        ctx!,
        scene,
        t,
        layout,
        !reducedMotion && !noInteraction && interactor.enabled ? interactor : null,
        interactDt,
        now / 1000,
        { background: true },
      );
    } catch (err) {
      stopLoop();
      showFatalError(err instanceof Error ? err.message : String(err));
      return;
    }

    if (transitioning && snapshotCanvas) {
      const progress = Math.min(1, (now - transitionStart) / TRANSITION_MS);
      if (progress >= 1) {
        transitioning = false;
      } else {
        ctx!.setTransform(1, 0, 0, 1, 0, 0);
        ctx!.globalAlpha = 1 - easeInOut(progress);
        ctx!.drawImage(snapshotCanvas, 0, 0);
        ctx!.globalAlpha = 1;
      }
    }
  }

  function needsLoop(): boolean {
    if (document.hidden) return false;
    if ((!motionStatic && !paused) || transitioning) return true;
    return !reducedMotion && !noInteraction && interactor.isActive();
  }

  function tick(now: number): void {
    rafId = 0;
    if (document.hidden) {
      lastNow = 0;
      return;
    }

    const rawDt = lastNow > 0 ? Math.max(0, (now - lastNow) / 1000) : 0;
    lastNow = now;

    if (!motionStatic && !paused) {
      tAnim += Math.min(MAX_DT, rawDt);
    }

    const interactDt = rawDt > 0 ? Math.min(INTERACT_MAX_DT, rawDt) : 1 / 60;
    renderAt(tAnim, now, interactDt);

    if (needsLoop()) {
      rafId = requestAnimationFrame(tick);
    } else {
      lastNow = 0;
    }
  }

  function ensureLoop(): void {
    if (rafId === 0 && needsLoop()) {
      lastNow = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  function captureSnapshot(): void {
    if (!snapshotCanvas) {
      snapshotCanvas = document.createElement('canvas');
      snapshotCtx = snapshotCanvas.getContext('2d', { alpha: false });
    }
    if (!snapshotCtx) return;
    if (snapshotCanvas.width !== canvas!.width || snapshotCanvas.height !== canvas!.height) {
      snapshotCanvas.width = canvas!.width;
      snapshotCanvas.height = canvas!.height;
    }
    snapshotCtx.setTransform(1, 0, 0, 1, 0, 0);
    snapshotCtx.drawImage(canvas!, 0, 0);
  }

  function setTheme(next: SceneTheme): void {
    if (next === currentTheme) return;
    const canAnimateTransition = started && !document.hidden && !reducedMotion;
    if (canAnimateTransition) {
      captureSnapshot();
      transitionStart = performance.now();
      transitioning = true;
    } else {
      transitioning = false;
    }

    currentTheme = next;
    scene = createScene(recipe, { theme: currentTheme });
    interactor.reset();
    applyThemeVars(currentTheme);

    if (canAnimateTransition) {
      renderAt(tAnim, transitionStart, 0);
      ensureLoop();
    } else if (!document.hidden) {
      renderAt(tAnim, performance.now(), 0);
    }
  }

  function setPaused(nextPaused: boolean): void {
    if (motionStatic || paused === nextPaused) return;
    paused = nextPaused;
    syncPlayButton();
    if (paused) {
      if (!needsLoop()) {
        stopLoop();
        renderAt(tAnim, performance.now(), 0);
      } else {
        ensureLoop();
      }
    } else {
      started = true;
      ensureLoop();
    }
  }

  function replay(): void {
    if (motionStatic) return;
    started = true;
    tAnim = 0;
    lastNow = 0;
    paused = false;
    interactor.reset();
    syncPlayButton();
    renderAt(tAnim, performance.now(), 0);
    ensureLoop();
  }

  function resize(): void {
    const next = computeLayout(
      window.innerWidth,
      window.innerHeight,
      window.devicePixelRatio || 1,
      scene.cols,
      scene.rows,
    );
    if (
      next.width !== layout.width ||
      next.height !== layout.height ||
      next.cell !== layout.cell ||
      next.originX !== layout.originX ||
      next.originY !== layout.originY ||
      next.dpr !== layout.dpr
    ) {
      layout = next;
      canvas!.width = layout.width;
      canvas!.height = layout.height;
      transitioning = false;
      interactor.onLayoutChange();
      if (!needsLoop()) {
        stopLoop();
      }
      if (!document.hidden && (started || motionStatic || reducedMotion)) {
        renderAt(tAnim, performance.now(), 0);
      }
    }
  }

  function startWhenVisible(): void {
    if (document.hidden) return;
    if (!started) {
      started = true;
      if (motionStatic || reducedMotion) {
        tAnim = stillTime(recipe);
        paused = true;
        syncPlayButton();
        renderAt(tAnim, performance.now());
        return;
      }
      tAnim = 0;
      renderAt(tAnim, performance.now());
      ensureLoop();
      return;
    }
    if (needsLoop()) {
      ensureLoop();
    }
  }

  // HUD auto-reveal & 2.5s fade-out.
  let hudTimer = 0;
  function revealHud(): void {
    if (!controlsVisible || !hud) return;
    hud.classList.add('visible');
    window.clearTimeout(hudTimer);
    hudTimer = window.setTimeout(() => {
      hud.classList.remove('visible');
    }, HUD_HIDE_MS);
  }

  // Watch DPR changes when dragging across monitors.
  function watchDpr(): void {
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener(
      'change',
      () => {
        resize();
        watchDpr();
      },
      { once: true },
    );
  }

  applyThemeVars(currentTheme);
  syncPlayButton();
  watchDpr();

  // Enable smooth CSS background transitions after initial theme vars are applied
  // without touching requestAnimationFrame (so reduced-motion never starts rAF).
  window.setTimeout(() => {
    document.documentElement.classList.add('ready');
  }, 0);

  window.addEventListener('resize', resize);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
      interactor.onHide();
    } else {
      if (isGlyphSkin(recipe.skin.kind)) {
    onFontsChanged(() => {
      if (!document.hidden && (started || motionStatic || reducedMotion)) {
        renderAt(tAnim, performance.now(), 0);
      }
    });
  }

  startWhenVisible();
    }
  });

  mqLight.addEventListener('change', (e) => {
    if (!followSystem) return;
    setTheme(e.matches ? 'paper' : 'dark');
  });

  mqReduce.addEventListener('change', (e) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      transitioning = false;
      paused = true;
      tAnim = stillTime(recipe);
      interactor.reset();
      stopLoop();
      syncPlayButton();
      if (!document.hidden) {
        renderAt(tAnim, performance.now(), 0);
      }
    }
  });

  if (controlsVisible) {
    btnTheme?.addEventListener('click', () => {
      followSystem = false;
      setTheme(currentTheme === 'dark' ? 'paper' : 'dark');
      revealHud();
    });

    if (!motionStatic) {
      btnPlay?.addEventListener('click', () => {
        setPaused(!paused);
        revealHud();
      });

      btnReplay?.addEventListener('click', () => {
        replay();
        revealHud();
      });
    }

    window.addEventListener('pointermove', revealHud, { passive: true });
    window.addEventListener('pointerdown', revealHud, { passive: true });
    window.addEventListener('touchstart', revealHud, { passive: true });

    hud?.addEventListener('focusin', revealHud);

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;

      if (key === 't' || key === 'T') {
        e.preventDefault();
        followSystem = false;
        setTheme(currentTheme === 'dark' ? 'paper' : 'dark');
        revealHud();
        return;
      }

      if (motionStatic) return;

      if (key === 'r' || key === 'R') {
        e.preventDefault();
        replay();
        revealHud();
        return;
      }

      if (key === ' ' || e.code === 'Space') {
        if (document.activeElement instanceof HTMLButtonElement) return;
        e.preventDefault();
        setPaused(!paused);
        revealHud();
      }
    });
  }

  if (isGlyphSkin(recipe.skin.kind)) {
    onFontsChanged(() => {
      if (!document.hidden && (started || motionStatic || reducedMotion)) {
        renderAt(tAnim, performance.now(), 0);
      }
    });
  }

  startWhenVisible();
}

main();
