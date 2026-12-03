export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RippleGeometry {
  x: number;
  y: number;
  diameter: number;
}

export interface StyleColorInput {
  backgroundColor: string;
  backgroundImage: string;
  color: string;
}

interface ParsedRgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const INTERACTIVE_SELECTOR =
  'button, [role="button"], [role="tab"], a[href], summary, input[type="button"], input[type="submit"], input[type="reset"]';

const SVG_INTERACTIVE_SELECTOR = 'svg g.cursor-pointer, svg circle.cursor-pointer';

export function parseCssColor(value: string): ParsedRgba | null {
  if (!value) return null;
  const match = value
    .trim()
    .match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (!match) return null;

  const r = Math.min(255, Math.max(0, Number(match[1])));
  const g = Math.min(255, Math.max(0, Number(match[2])));
  const b = Math.min(255, Math.max(0, Number(match[3])));
  let a = 1;
  if (match[4] !== undefined) {
    a = match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4]);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
    return null;
  }
  return { r, g, b, a: Math.min(1, Math.max(0, a)) };
}

export function getRelativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

export function resolveRippleColor(styles: StyleColorInput, isDarkTheme: boolean): string {
  const bg = parseCssColor(styles.backgroundColor);
  const fg = parseCssColor(styles.color);
  const hasBgImage = Boolean(styles.backgroundImage && styles.backgroundImage !== 'none');

  // Gradient / image-backed button: rely on foreground contrast
  if (hasBgImage && (!bg || bg.a < 0.2)) {
    if (fg && getRelativeLuminance(fg) > 0.5) {
      return 'rgba(255, 255, 255, 0.30)';
    }
    return isDarkTheme ? 'rgba(255, 255, 255, 0.18)' : 'rgba(15, 23, 42, 0.14)';
  }

  // Solid filled button
  if (bg && bg.a >= 0.2) {
    const bgLum = getRelativeLuminance(bg);
    const maxC = Math.max(bg.r, bg.g, bg.b);
    const minC = Math.min(bg.r, bg.g, bg.b);
    const isVividColor = maxC - minC > 40;

    if (bgLum < 0.45 || (isVividColor && fg && getRelativeLuminance(fg) > 0.6)) {
      return isVividColor ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.18)';
    }
    if (fg) {
      return `rgba(${Math.round(fg.r)}, ${Math.round(fg.g)}, ${Math.round(fg.b)}, 0.14)`;
    }
    return 'rgba(15, 23, 42, 0.12)';
  }

  // Transparent background button: adapt to foreground color & active theme
  if (fg && getRelativeLuminance(fg) > 0.5) {
    return 'rgba(255, 255, 255, 0.20)';
  }
  if (isDarkTheme) {
    return 'rgba(255, 255, 255, 0.16)';
  }
  if (fg) {
    return `rgba(${Math.round(fg.r)}, ${Math.round(fg.g)}, ${Math.round(fg.b)}, 0.15)`;
  }
  return 'rgba(15, 23, 42, 0.12)';
}

export function computePressScale(width: number, height: number): number {
  const maxDim = Math.max(width, height);
  if (maxDim <= 56) return 0.94;
  if (maxDim <= 180) return 0.965;
  return 0.98;
}

export function computeRippleGeometry(
  rect: RectLike,
  clientX: number,
  clientY: number,
  isCentered: boolean
): RippleGeometry {
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);

  const rawX = isCentered ? width / 2 : clientX - rect.left;
  const rawY = isCentered ? height / 2 : clientY - rect.top;

  const x = Math.min(width, Math.max(0, rawX));
  const y = Math.min(height, Math.max(0, rawY));

  const maxDistX = Math.max(x, width - x);
  const maxDistY = Math.max(y, height - y);
  const radius = Math.hypot(maxDistX, maxDistY);
  const diameter = Math.max(24, Math.ceil(radius * 2.1));

  return { x, y, diameter };
}

function isDisabledElement(el: HTMLElement): boolean {
  if ('disabled' in el && Boolean((el as HTMLButtonElement).disabled)) {
    return true;
  }
  return el.getAttribute('aria-disabled') === 'true';
}

function findRippleTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!(rawTarget instanceof Element)) return null;
  const candidate = rawTarget.closest(INTERACTIVE_SELECTOR);
  if (!(candidate instanceof HTMLElement)) return null;
  if (
    candidate instanceof HTMLInputElement &&
    candidate.type !== 'button' &&
    candidate.type !== 'submit' &&
    candidate.type !== 'reset'
  ) {
    return null;
  }
  if (candidate.closest('[data-no-ripple]')) return null;
  if (isDisabledElement(candidate)) return null;
  return candidate;
}

function findSvgInteractiveTarget(rawTarget: EventTarget | null): SVGElement | null {
  if (!(rawTarget instanceof Element)) return null;
  const candidate = rawTarget.closest(SVG_INTERACTIVE_SELECTOR);
  if (candidate instanceof SVGElement && !candidate.closest(INTERACTIVE_SELECTOR)) {
    return candidate;
  }
  return null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initTapFeedback(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  if (root.dataset.tapFeedbackBound === 'true') {
    return () => {};
  }
  root.dataset.tapFeedbackBound = 'true';

  interface ActivePress {
    target: HTMLElement;
    pointerId: number;
    startX: number;
    startY: number;
    pressedAt: number;
    tintEl: HTMLElement | null;
    usesOwnActiveScale: boolean;
    cancelled: boolean;
  }

  const activePresses = new Map<number, ActivePress>();
  const releaseTimers = new WeakMap<HTMLElement, number>();
  const activeRippleCounts = new WeakMap<HTMLElement, number>();
  const activeSvgTimers = new WeakMap<SVGElement, number>();

  const ensureHostPosition = (el: HTMLElement) => {
    const cs = window.getComputedStyle(el);
    if (cs.position === 'static') {
      el.style.position = 'relative';
      el.dataset.tapPosPatched = '1';
    }
    return cs;
  };

  const cleanupHostPositionIfIdle = (el: HTMLElement) => {
    const remaining = activeRippleCounts.get(el) ?? 0;
    if (remaining <= 0 && el.dataset.tapPosPatched === '1') {
      el.style.position = '';
      delete el.dataset.tapPosPatched;
    }
  };

  const getOrCreateLayer = (el: HTMLElement, cs: CSSStyleDeclaration): HTMLElement => {
    let layer = el.querySelector<HTMLElement>(':scope > .tap-ripple-layer');
    if (!layer) {
      layer = document.createElement('span');
      layer.className = 'tap-ripple-layer';
      layer.setAttribute('aria-hidden', 'true');
      const hasZeroRadius =
        cs.borderTopLeftRadius === '0px' &&
        cs.borderTopRightRadius === '0px' &&
        cs.borderBottomLeftRadius === '0px' &&
        cs.borderBottomRightRadius === '0px';
      if (hasZeroRadius) {
        layer.style.inset = '3px';
        layer.style.borderRadius = '12px';
      }
      el.appendChild(layer);
    }
    return layer;
  };

  const spawnRipple = (
    el: HTMLElement,
    clientX: number,
    clientY: number,
    isCentered: boolean,
    withPressTint: boolean
  ): HTMLElement | null => {
    if (prefersReducedMotion()) return null;

    const cs = ensureHostPosition(el);
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const isDark = document.documentElement.classList.contains('dark');
    const rippleColor = resolveRippleColor(
      {
        backgroundColor: cs.backgroundColor,
        backgroundImage: cs.backgroundImage,
        color: cs.color,
      },
      isDark
    );

    const layer = getOrCreateLayer(el, cs);
    const { x, y, diameter } = computeRippleGeometry(rect, clientX, clientY, isCentered);

    const wave = document.createElement('span');
    wave.className = 'tap-ripple-wave';
    wave.style.width = `${diameter}px`;
    wave.style.height = `${diameter}px`;
    wave.style.left = `${x}px`;
    wave.style.top = `${y}px`;
    wave.style.background = `radial-gradient(circle, ${rippleColor} 0%, ${rippleColor} 62%, transparent 100%)`;

    const count = (activeRippleCounts.get(el) ?? 0) + 1;
    activeRippleCounts.set(el, count);

    let tintEl: HTMLElement | null = null;
    if (withPressTint) {
      tintEl = document.createElement('span');
      tintEl.className = 'tap-ripple-tint';
      tintEl.style.backgroundColor = rippleColor;
      layer.appendChild(tintEl);
    }

    layer.appendChild(wave);

    let cleaned = false;
    const removeWave = () => {
      if (cleaned) return;
      cleaned = true;
      wave.remove();
      const nextCount = Math.max(0, (activeRippleCounts.get(el) ?? 1) - 1);
      activeRippleCounts.set(el, nextCount);
      if (nextCount === 0 && layer.childElementCount === 0) {
        layer.remove();
        cleanupHostPositionIfIdle(el);
      }
    };

    wave.addEventListener('animationend', removeWave, { once: true });
    window.setTimeout(removeWave, 480);

    return tintEl;
  };

  const applyPressScale = (el: HTMLElement, usesOwnActiveScale: boolean) => {
    if (prefersReducedMotion() || usesOwnActiveScale) return;
    const prevTimer = releaseTimers.get(el);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      releaseTimers.delete(el);
    }
    const rect = el.getBoundingClientRect();
    const scale = computePressScale(rect.width, rect.height);
    el.style.setProperty('--tap-scale', String(scale));
    el.classList.remove('tap-feedback-release');
    el.classList.add('tap-feedback-scale');
  };

  const releasePressVisuals = (
    el: HTMLElement,
    tintEl: HTMLElement | null,
    usesOwnActiveScale: boolean,
    immediate: boolean
  ) => {
    if (tintEl && tintEl.isConnected) {
      tintEl.classList.add('is-fading');
      window.setTimeout(() => {
        const layer = tintEl.parentElement;
        tintEl.remove();
        if (layer && layer.childElementCount === 0 && (activeRippleCounts.get(el) ?? 0) === 0) {
          layer.remove();
          cleanupHostPositionIfIdle(el);
        }
      }, 170);
    }

    if (usesOwnActiveScale || !el.isConnected) return;

    el.classList.remove('tap-feedback-scale');
    if (immediate) {
      el.classList.remove('tap-feedback-release');
      el.style.removeProperty('--tap-scale');
      return;
    }

    el.classList.add('tap-feedback-release');
    const timer = window.setTimeout(() => {
      el.classList.remove('tap-feedback-release');
      el.style.removeProperty('--tap-scale');
      releaseTimers.delete(el);
    }, 200);
    releaseTimers.set(el, timer);
  };

  const scheduleRelease = (press: ActivePress, immediate = false) => {
    if (press.cancelled) return;
    press.cancelled = true;
    const elapsed = performance.now() - press.pressedAt;
    const waitMs = immediate ? 0 : Math.max(0, 85 - elapsed);
    if (waitMs === 0) {
      releasePressVisuals(press.target, press.tintEl, press.usesOwnActiveScale, immediate);
    } else {
      window.setTimeout(() => {
        releasePressVisuals(press.target, press.tintEl, press.usesOwnActiveScale, false);
      }, waitMs);
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const svgTarget = findSvgInteractiveTarget(e.target);
    if (svgTarget && !prefersReducedMotion()) {
      svgTarget.classList.add('tap-svg-pressed');
      const prevSvgTimer = activeSvgTimers.get(svgTarget);
      if (prevSvgTimer !== undefined) window.clearTimeout(prevSvgTimer);
      const timer = window.setTimeout(() => {
        svgTarget.classList.remove('tap-svg-pressed');
        activeSvgTimers.delete(svgTarget);
      }, 170);
      activeSvgTimers.set(svgTarget, timer);
      return;
    }

    const target = findRippleTarget(e.target);
    if (!target) return;

    const usesOwnActiveScale =
      typeof target.className === 'string' && target.className.includes('active:scale-');

    applyPressScale(target, usesOwnActiveScale);
    const tintEl = spawnRipple(target, e.clientX, e.clientY, false, true);

    activePresses.set(e.pointerId, {
      target,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pressedAt: performance.now(),
      tintEl,
      usesOwnActiveScale,
      cancelled: false,
    });
  };

  const onPointerMove = (e: PointerEvent) => {
    const press = activePresses.get(e.pointerId);
    if (!press) return;
    if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) > 10) {
      activePresses.delete(e.pointerId);
      scheduleRelease(press, false);
    }
  };

  const onPointerUpOrCancel = (e: PointerEvent) => {
    const press = activePresses.get(e.pointerId);
    if (!press) return;
    activePresses.delete(e.pointerId);
    scheduleRelease(press, e.type === 'pointercancel');
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = findRippleTarget(e.target);
    if (!target) return;

    const usesOwnActiveScale =
      typeof target.className === 'string' && target.className.includes('active:scale-');

    applyPressScale(target, usesOwnActiveScale);
    const tintEl = spawnRipple(target, 0, 0, true, false);
    window.setTimeout(() => {
      releasePressVisuals(target, tintEl, usesOwnActiveScale, false);
    }, 95);
  };

  const onWindowBlur = () => {
    activePresses.forEach((press) => {
      scheduleRelease(press, true);
    });
    activePresses.clear();
  };

  document.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
  document.addEventListener('pointerup', onPointerUpOrCancel, { capture: true, passive: true });
  document.addEventListener('pointercancel', onPointerUpOrCancel, { capture: true, passive: true });
  document.addEventListener('keydown', onKeyDown, { capture: true, passive: true });
  window.addEventListener('blur', onWindowBlur, { passive: true });

  return () => {
    document.removeEventListener('pointerdown', onPointerDown, { capture: true });
    document.removeEventListener('pointermove', onPointerMove, { capture: true });
    document.removeEventListener('pointerup', onPointerUpOrCancel, { capture: true });
    document.removeEventListener('pointercancel', onPointerUpOrCancel, { capture: true });
    document.removeEventListener('keydown', onKeyDown, { capture: true });
    window.removeEventListener('blur', onWindowBlur);
    delete root.dataset.tapFeedbackBound;
  };
}
