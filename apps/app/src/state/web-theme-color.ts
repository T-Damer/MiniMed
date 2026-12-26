import { colorTokens } from '@/registry/colors';

/**
 * The browser's `theme-color` follows what is under the status bar (owner 2026-11-03: in an
 * installed web app the bar should match the page header, not show a fixed paper colour; owner
 * 2026-11-10: in a browser tab it is the page background, see `browserBarColor`).
 * A page with a hero band (components/PageHero.css) has the band at the top whether it is scrolled
 * or not (the band, then the pinned bar), so it gives the band's colour; any other page gives the
 * first opaque background under the top edge. The browser's `theme-color` is for web builds; the
 * Android app keeps a transparent bar and takes only the icon shade from here
 * (`watchTopEdgeContrast`, state/native-system-ui.ts).
 */

const TRANSPARENT = /^(transparent|rgba\([^)]*,\s*0\))$/u;

let cachedTheme = '';
let elementColors = new WeakMap<Element, { key: string; background: string; band: string }>();
const resolvedColors = new Map<string, string>();

const TRANSIENT_ROOT_CLASSES = new Set([
  'app-chrome-hidden',
  'ui-using-pointer',
  'app-keyboard-open',
]);

function elementClasses(element: Element | null | undefined): string[] {
  if (!element) return [];
  if (element.classList) return Array.from(element.classList);
  const raw =
    typeof element.className === 'string'
      ? element.className
      : (element.getAttribute?.('class') ?? '');
  return raw.split(/\s+/u).filter(Boolean);
}

function themeKey(): string {
  const root = document.documentElement;
  const classes = elementClasses(root)
    .filter((name) => !TRANSIENT_ROOT_CLASSES.has(name))
    .join(' ');
  return `${window.location.hash}|${classes}|${root.getAttribute('data-theme') ?? ''}|${root.getAttribute('data-theme-style') ?? ''}|${window.matchMedia('(prefers-color-scheme: dark)').matches}`;
}

function synchronizeThemeCache(): void {
  const theme = themeKey();
  if (theme === cachedTheme) return;
  cachedTheme = theme;
  elementColors = new WeakMap();
  resolvedColors.clear();
}

function colorsFor(element: Element) {
  synchronizeThemeCache();
  const key = `${element.getAttribute('class') ?? ''}|${element.getAttribute('style') ?? ''}`;
  const cached = elementColors.get(element);
  if (cached?.key === key) return cached;
  const style = getComputedStyle(element);
  const colors = {
    key,
    background: style.backgroundColor,
    band: style.getPropertyValue(colorTokens.heroBand).trim(),
  };
  elementColors.set(element, colors);
  return colors;
}

function opaqueBackground(element: Element | null): string | undefined {
  for (let node = element; node; node = node.parentElement) {
    const color = colorsFor(node).background;
    if (color && !TRANSPARENT.test(color)) return color;
  }
  return undefined;
}

function fullscreenSurface(): Element | null {
  return (
    document.querySelector('.floating-window__toolbar--fullscreen') ??
    document.querySelector('.note-markdown-editor--fullscreen')
  );
}

/** The colour the top edge of the screen shows now. */
export function topEdgeColor(): string | undefined {
  const fullscreen = fullscreenSurface();
  if (fullscreen) return opaqueBackground(fullscreen);
  const cap = document.querySelector('.app-shell__status-cap');
  if (cap?.getClientRects().length) {
    // A transparent cap overlays the hero. Its DOM ancestors paint the desk behind it.
    const color = colorsFor(cap).background;
    if (color && !TRANSPARENT.test(color)) return color;
  }
  // Pages kept alive behind the current one are hidden: the shown one has a box on screen.
  // The search hero has a transparent status cap while its video is visible. The artwork is
  // pointer-events:none, so a hit-test would sample the paper instead of the dark band.
  for (const hero of Array.from(document.querySelectorAll(':is(.page--hero, .search-home)'))) {
    if (
      hero.closest('.app-view:not(.active), .app-view--reader-underlay, [hidden]') ||
      !hero.getClientRects().length
    )
      continue;
    const band = colorsFor(hero).band;
    if (band) return band;
  }
  const active = activeSurface();
  if (elementClasses(active).includes('app-view--document-read')) {
    const paper = active?.querySelector?.('.document-overlay-paper') ?? active;
    const readerColor = opaqueBackground(paper);
    if (readerColor) return readerColor;
  }
  const probe = document.elementFromPoint(Math.round(window.innerWidth / 2), 1);
  return opaqueBackground(probe) ?? opaqueBackground(document.body);
}

/** A fixed hero/cap surface cannot change color simply because its contents scrolled. */
function activeSurface(): Element | null {
  return document.querySelector('.app-view.active:not([hidden], .app-view--reader-underlay)');
}

function barSurface(installed: boolean, scrollRevision: number, capRevision: number) {
  const active = activeSurface();
  const hero =
    active?.querySelector(':is(.page--hero, .search-home):not([hidden] *)') ??
    document.querySelector('.page--hero:not(.app-view *, [hidden] *)');
  const cap = document.querySelector('.app-shell__status-cap');
  const fullscreen = fullscreenSurface();
  const reader = elementClasses(active).includes('app-view--document-read');
  const key = [
    themeKey(),
    installed,
    active,
    hero,
    cap,
    cap?.className,
    capRevision,
    fullscreen,
    fullscreen?.className,
    Boolean(document.querySelector('.floating-window--fullscreen')),
    hero?.className,
    window.innerWidth,
    hero || fullscreen || reader ? 0 : window.innerHeight,
    // Other top edges may expose a different background as non-reader pages scroll.
    installed && !hero && !fullscreen && !reader ? scrollRevision : 0,
  ];
  return key;
}

function sameSurface(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function watchBarSurface(installed: () => boolean, sync: () => void): () => void {
  let timer = 0;
  let frame = 0;
  let lastSurface: readonly unknown[] = [];
  let scrollRevision = 0;
  let capRevision = 0;
  const observed = new WeakSet<Element>();
  let observedCap: Element | null = null;
  const schedule = (): void => {
    if (timer || frame) return;
    timer = window.setTimeout(() => {
      timer = 0;
      frame = requestAnimationFrame(() => {
        frame = 0;
        // Lazy routes can mount after the hashchange and the initial measurement. Watch just the
        // structural hosts, not every result row or animation class in the page.
        observeHosts();
        const surface = barSurface(installed(), scrollRevision, capRevision);
        if (sameSurface(lastSurface, surface)) return;
        // Ancestor selectors (e.g. :has(.page--hero)) can change the same element's color.
        if (!sameSurface(lastSurface.slice(0, -1), surface.slice(0, -1))) {
          elementColors = new WeakMap();
          resolvedColors.clear();
        }
        lastSurface = surface;
        sync();
      });
    }, 220);
  };
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  const observer = new MutationObserver(schedule);
  const capObserver =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(() => {
          capRevision += 1;
          schedule();
        });
  const observeHosts = (): void => {
    for (const host of [
      document.querySelector('.app-shell'),
      document.querySelector('.app-main'),
      activeSurface(),
    ]) {
      if (!host || observed.has(host)) continue;
      observed.add(host);
      observer.observe(host, {
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      });
    }
    const cap = document.querySelector('.app-shell__status-cap');
    if (cap !== observedCap) {
      capObserver?.disconnect();
      observedCap = cap;
      if (cap) capObserver?.observe(cap);
    }
  };
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'data-theme-style'],
  });
  const shell = document.querySelector('.app-shell');
  observer.observe(shell ?? document.body, { childList: true });
  observeHosts();
  const onScrollEnd = (): void => {
    scrollRevision += 1;
    schedule();
  };
  window.addEventListener('scrollend', onScrollEnd, { capture: true, passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('hashchange', schedule);
  scheme.addEventListener('change', schedule);
  schedule();
  return () => {
    if (timer) window.clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    observer.disconnect();
    capObserver?.disconnect();
    window.removeEventListener('scrollend', onScrollEnd, { capture: true });
    window.removeEventListener('resize', schedule);
    window.removeEventListener('hashchange', schedule);
    scheme.removeEventListener('change', schedule);
  };
}

function themeMeta(): HTMLMetaElement {
  const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
  // One tag the page owns: media-specific variants would override it.
  for (const extra of metas.slice(1)) extra.remove();
  const meta = metas[0] ?? document.createElement('meta');
  if (!meta.isConnected) {
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  meta.removeAttribute('media');
  return meta;
}

let colorProbe: HTMLSpanElement | undefined;

/** Any CSS colour (a token, `color-mix`) as the browser computes it: `rgb(…)` / `rgba(…)`. */
function computedColor(value: string): string {
  synchronizeThemeCache();
  const cached = resolvedColors.get(value);
  if (cached !== undefined) return cached;
  if (!colorProbe) {
    colorProbe = document.createElement('span');
    colorProbe.hidden = true;
    document.body.append(colorProbe);
  }
  colorProbe.style.color = '';
  colorProbe.style.color = value;
  const color = getComputedStyle(colorProbe).color;
  resolvedColors.set(value, color);
  return color;
}

/**
 * Whether a colour is light enough for dark status-bar icons (WCAG relative luminance). Undefined
 * for a colour that cannot be read.
 */
export function wantsDarkIcons(color: string): boolean | undefined {
  const channels = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/u.exec(computedColorOf(color));
  if (!channels) return undefined;
  const linear = channels.slice(1, 4).map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance =
    0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
  // Above ~0.18 dark icons read better than light ones (equal contrast point of black and white).
  return luminance > 0.18;
}

function computedColorOf(color: string): string {
  return /^rgba?\(/u.test(color) ? color : computedColor(color);
}

/**
 * Keeps the Android status-bar icons readable over what is under them (owner 2026-11-06): a dark
 * hero band in the light theme took dark icons from the theme and hid them. Calls `apply` with the
 * icon shade the top edge needs; returns a stop function.
 */
export function watchTopEdgeContrast(
  apply: (darkIcons: boolean, fullscreenOverride: boolean) => void,
): () => void {
  let last: boolean | undefined;
  let wasFullscreenOverride = false;
  return watchBarSurface(
    () => true,
    () => {
      const color = topEdgeColor();
      const dark = color ? wantsDarkIcons(color) : undefined;
      const fullscreenOverride = Boolean(
        document.querySelector('.floating-window--fullscreen') ?? fullscreenSurface(),
      );
      if (dark === undefined || (dark === last && fullscreenOverride === wasFullscreenOverride))
        return;
      last = dark;
      wasFullscreenOverride = fullscreenOverride;
      apply(dark, fullscreenOverride);
    },
  );
}

/** Running as an installed web app (its own window or the home-screen icon), not in a browser tab. */
function standalone(): boolean {
  const ios = (navigator as Navigator & { readonly standalone?: boolean }).standalone === true;
  return ios || window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
}

/**
 * The colour `theme-color` gives now. An installed app's bar matches the page header (owner
 * 2026-11-03); in a browser tab (Safari tints its tab bar, mobile browsers the status bar) the
 * header colour drew a grey strip over the whole page (owner 2026-11-10), so a tab gets the
 * page's own background, the colour at its edges.
 */
export function browserBarColor(installed = standalone()): string | undefined {
  return installed ? topEdgeColor() : (opaqueBackground(document.body) ?? topEdgeColor());
}

/** Keeps `theme-color` in step with the page; returns a stop function. */
export function installWebThemeColor(): () => void {
  const meta = themeMeta();
  return watchBarSurface(standalone, () => {
    const color = browserBarColor();
    if (color && meta.content !== color) meta.content = color;
  });
}
