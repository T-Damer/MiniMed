import { createEffect, type JSX, onCleanup, onMount, Show } from 'solid-js';

import type { AppGlyphName } from '@/components/AppGlyph';
import { PageHeroSky } from '@/components/PageHeroSky';
import { PageHeroVideo } from '@/components/PageHeroVideo';
import '@/components/PageHero.css';
import { backgroundManager } from '@/managers/background-manager';
import { PULSE_RATE, useFrameHealth } from '@/state/frame-health';
import { motionRate } from '@/state/motion';
import { holdLightStatusBar } from '@/state/system-bars';

/**
 * The band behind a page's header: the page itself is a sheet that starts over the band's lower
 * edge and slides over it as it scrolls, and the header's row (back, title, actions) stays pinned
 * at the top (owner 2026-10-28). Declared per route (`app/page-heroes.ts`) and rendered by `Page`
 * (AGENTS.md «Schema first»).
 */
export interface PageHero {
  /** The route's icon, large and faint at the band's right edge (`Page` draws it in the row). */
  readonly emblem?: AppGlyphName;
  /** Decorative motion that settles while the page is idle. */
  readonly ambient?: 'ecg' | 'clouds' | 'ink';
}

/** One heartbeat on a 120-unit period; four across a strip twice the band's width, so sliding it
    by half loops seamlessly. */
const ECG_BEAT = 'h34 l4 -3 l4 3 h8 l3 4 l5 -26 l5 32 l4 -10 h14 q6 -7 12 0 h27';

/** Seconds of no input after which the trace rests (stands still: no frames are drawn). */
const ECG_REST_AFTER_MS = 6000;
/** Input arrives in bursts (a scroll fires per frame): re-arm the rest timer at most this often. */
const WAKE_THROTTLE_MS = 500;
const WAKE_EVENTS = ['pointerdown', 'keydown', 'wheel', 'input'] as const;

/**
 * The monitor's trace, and a live reading of the app itself (owner 2026-10-29): it turns yellow
 * and beats faster while frames are being dropped, red and faster still when the app struggles
 * (`state/frame-health.ts`).
 */
function EcgTrace(): JSX.Element {
  const health = useFrameHealth();
  let trace: HTMLDivElement | undefined;
  createEffect(() => {
    const rate = PULSE_RATE[health()] * Math.max(motionRate(), 0);
    if (!trace || rate === 0) return;
    for (const animation of trace.getAnimations()) animation.updatePlaybackRate(rate);
  });
  // The drift stands still while the trace is off screen (scrolled away, a hidden tab): an endless
  // animation keeps the WebView drawing every frame. It also rests once nobody has touched the app
  // for a few seconds (PERF6, owner 2026-11-11 «телефон греется»): an endless drift drew 120 frames a
  // second on an idle search home, a fifth of a core (docs/research/perf-idle-2026-11.md). Any
  // touch (a scroll starts with one), key, wheel or a change of the app's health wakes it again;
  // `scroll` itself is not used: the carousel's autoplay scrolls too.
  onMount(() => {
    if (!trace) return;
    const element = trace;
    let onScreen = true;
    let appVisible = backgroundManager.visible();
    let resting = false;
    let restTimer: ReturnType<typeof setTimeout> | undefined;
    // Start before zero so a fast boot (< WAKE_THROTTLE_MS) still arms the idle rest timer.
    let lastWake = Number.NEGATIVE_INFINITY;
    const apply = (): void => {
      element.classList.toggle('page-hero__ecg--paused', !onScreen || !appVisible || resting);
    };
    const wake = (): void => {
      if (!appVisible) return;
      const now = performance.now();
      if (!resting && now - lastWake < WAKE_THROTTLE_MS) return;
      lastWake = now;
      resting = false;
      apply();
      if (restTimer !== undefined) clearTimeout(restTimer);
      restTimer = setTimeout(() => {
        restTimer = undefined;
        resting = true;
        apply();
      }, ECG_REST_AFTER_MS);
    };
    const stopBackground = backgroundManager.subscribe((visible) => {
      appVisible = visible;
      if (!visible) {
        if (restTimer !== undefined) clearTimeout(restTimer);
        restTimer = undefined;
        resting = true;
        apply();
      } else if (onScreen) {
        resting = true;
        wake();
      }
    });
    const options = { capture: true, passive: true } as const;
    for (const type of WAKE_EVENTS) window.addEventListener(type, wake, options);
    createEffect(() => {
      if (health() !== 'good') wake();
    });
    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(([entry]) => {
        const visible = entry?.isIntersecting === true;
        if (visible && !onScreen) {
          onScreen = true;
          // A page shown again (a tab, back) greets the user with a moving trace.
          resting = true;
          wake();
          return;
        }
        onScreen = visible;
        apply();
      });
      observer.observe(element);
    }
    wake();
    onCleanup(() => {
      stopBackground();
      observer?.disconnect();
      for (const type of WAKE_EVENTS) window.removeEventListener(type, wake, options);
      if (restTimer !== undefined) clearTimeout(restTimer);
    });
  });
  // The drift moves this box, not the svg: an animated <svg> root is not composited (WebView fell
  // back to repainting the glowing line on the main thread every frame).
  return (
    <div ref={trace} class="page-hero__ecg" aria-hidden="true">
      <svg
        class="page-hero__ecg-svg"
        viewBox="0 0 480 48"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          class="page-hero__ecg-line"
          classList={{
            'page-hero__ecg-line--strained': health() === 'strained',
            'page-hero__ecg-line--poor': health() === 'poor',
          }}
          d={`M0 30 ${ECG_BEAT.repeat(4)}`}
        />
      </svg>
    </div>
  );
}

/** The band: colour, emblem and trace. Decorative; the header's own content sits on it. */
export function PageHeroBand(props: {
  readonly hero: PageHero;
  readonly class?: string;
}): JSX.Element {
  let band: HTMLDivElement | undefined;
  // Under the status bar the band is dark: light status-bar text while it is there.
  onMount(() => {
    if (!band || typeof IntersectionObserver === 'undefined') return;
    let release: (() => void) | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) release ??= holdLightStatusBar();
        else {
          release?.();
          release = undefined;
        }
      },
      // The top few percent of the screen: where the status bar is.
      { rootMargin: '0px 0px -96% 0px' },
    );
    observer.observe(band);
    onCleanup(() => {
      observer.disconnect();
      release?.();
    });
  });
  return (
    <div
      ref={band}
      class={`page-hero${props.class ? ` ${props.class}` : ''}`}
      classList={{
        'page-hero--clouds': props.hero.ambient === 'clouds',
        'page-hero--marble': props.hero.ambient !== 'clouds' && props.hero.ambient !== 'ink',
      }}
      aria-hidden="true"
    >
      <div
        class="page-hero__art"
        classList={{ 'page-hero__art--persistent': props.hero.ambient === 'clouds' }}
      >
        <Show when={props.hero.ambient === 'ecg'}>
          <EcgTrace />
        </Show>
        <Show when={props.hero.ambient === 'clouds'}>
          <PageHeroSky />
        </Show>
        <Show when={props.hero.ambient === 'ink'}>
          <PageHeroVideo />
        </Show>
      </div>
    </div>
  );
}

type HeroMeasure = (box: DOMRect) => void;
const heroMeasures = new WeakMap<
  HTMLElement,
  { frame: number | undefined; pending: Set<HeroMeasure> }
>();

/** Both hero hooks share a single natural-box read per frame; ignore hidden keep-alive panes. */
export function scheduleHeroMeasure(
  element: HTMLElement,
  measure: HeroMeasure,
): {
  schedule: () => void;
  dispose: () => void;
} {
  const work = heroMeasures.get(element) ?? { frame: undefined, pending: new Set<HeroMeasure>() };
  heroMeasures.set(element, work);
  let disposed = false;
  const visible = (): boolean =>
    element.isConnected && !element.closest('.app-view:not(.active), .app-view[hidden]');
  return {
    schedule: () => {
      if (disposed || !visible()) return;
      work.pending.add(measure);
      if (work.frame !== undefined) return;
      work.frame = requestAnimationFrame(() => {
        work.frame = undefined;
        const pending = [...work.pending];
        work.pending.clear();
        if (!visible()) return;
        const box = naturalBox(element);
        for (const read of pending) read(box);
      });
    },
    dispose: () => {
      disposed = true;
      work.pending.delete(measure);
      if (work.frame !== undefined && work.pending.size === 0) {
        cancelAnimationFrame(work.frame);
        work.frame = undefined;
      }
    },
  };
}

/**
 * The header shrinks into a bar as the page scrolls (owner 2026-10-28): it is sticky with its
 * bottom strip left on screen and its row (back, title, actions) sticky under the status bar;
 * scroll-driven, the description and the emblem fade (the emblem no longer flies into a small icon
 * beside the title: on a wide screen it was cut and landed apart from it, owner 2026-11-02). Only
 * headers with a row do this: a bar with nothing to tap is not worth its room. The distances are measured
 * here (on resize, never per frame) and handed to CSS (`--page-hero-*`); without scroll-driven
 * animations the header simply scrolls away (components/PageHero.css).
 */
export function useHeroScroll(
  header: () => HTMLElement | undefined,
  row: () => HTMLElement | undefined,
  enabled: () => boolean,
): void {
  onMount(() => {
    const element = header();
    if (!enabled() || !element || typeof ResizeObserver === 'undefined') return;
    const measure = (box: DOMRect): void => {
      // The row may appear after mount (header actions arriving later): read it every time.
      const pinned = row();
      if (!pinned || !element.isConnected) return;
      if (box.height === 0) return;
      const safeTop = measurePinTop();
      const lip = remToPx(1.25);
      const height = element.offsetHeight;
      const top = box.top + window.scrollY;
      const rowHeight = pinned.offsetHeight;
      const footer = element.querySelector<HTMLElement>('.page__pinned-footer');
      const footerHeight = footer
        ? footer.offsetHeight + (Number.parseFloat(getComputedStyle(element).rowGap) || 0)
        : 0;
      const bar = safeTop + rowHeight + remToPx(0.5) + lip + footerHeight;
      const start = Math.max(0, top - safeTop);
      const end = top + height - bar;
      if (end <= start) return;
      // Read every remaining geometric property BEFORE mutating custom properties or classes so
      // this ResizeObserver pass never triggers read-after-write forced synchronous layout.
      const block = element.querySelector<HTMLElement>('.page__header');
      const pinnedOffsetTop = pinned.offsetTop;
      const clear = block ? block.offsetTop - (pinnedOffsetTop + rowHeight) : end - start;
      const hasEmblem = Boolean(pinned.querySelector('.page-hero__emblem'));
      // The sticky offset itself is CSS (`--safe-top` live): the status bar's inset may arrive
      // after this measurement (Capacitor sets it once the WebView reports it).
      setLength(element, '--page-hero-height', height);
      setLength(element, '--page-hero-row', rowHeight);
      setLength(element, '--page-hero-footer', footerHeight);
      setLength(element, '--page-hero-start', start);
      setLength(element, '--page-hero-end', end);
      // The row slides down over the title block under it: that block is gone by the time the
      // row reaches it, so a page that scrolls only a little never shows the two overlapping.
      setLength(element, '--page-hero-fade-end', start + Math.max(4, clear));
      if (hasEmblem) setLength(element, '--page-hero-row-offset', pinnedOffsetTop);
      if (!element.classList.contains('page--hero-sticky'))
        element.classList.add('page--hero-sticky');
      if (!pinned.classList.contains('page__above-header--sticky'))
        pinned.classList.add('page__above-header--sticky');
    };
    const { schedule, dispose } = scheduleHeroMeasure(element, measure);
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    const stopInsets = watchInsets(schedule);
    onCleanup(() => {
      observer.disconnect();
      dispose();
      stopInsets();
    });
  });
}

/** One watcher for every header: each kept its own observer, listener and probe layout. */
const insetWatchers = new Set<() => void>();
let insetWidth = 0;
let insetSafeTop = 0;
let insetSafeTopRaw = '';
let stopInsetWatch: (() => void) | undefined;

function rawSafeTop(): string {
  return document.documentElement.style.getPropertyValue('--safe-top').trim();
}

function checkInsets(): void {
  const width = window.innerWidth;
  const raw = rawSafeTop();
  // Unrelated style writes on `<html>` (bottom nav inset, keyboard, motion rate) must not probe
  // layout when neither the viewport width nor `--safe-top` changed.
  if (width === insetWidth && raw === insetSafeTopRaw) return;
  insetSafeTopRaw = raw;
  const safeTop = measureSafeTop();
  if (width === insetWidth && safeTop === insetSafeTop) return;
  insetWidth = width;
  insetSafeTop = safeTop;
  for (const measure of insetWatchers) measure();
}

/**
 * Measures again when the window's width or the status bar's inset changes (the insets are set on
 * the root's style, sometimes after the first paint). Only then: a browser's toolbars collapsing
 * while the page scrolls resize the window's height and the root's style is written on every
 * resize; measuring then un-stuck the header mid-scroll and restarted its scroll ranges (the
 * header flashed its end state on a slow scroll).
 */
export function watchInsets(measure: () => void): () => void {
  if (insetWatchers.size === 0) {
    insetWidth = window.innerWidth;
    insetSafeTopRaw = rawSafeTop();
    insetSafeTop = measureSafeTop();
    const observer = new MutationObserver(checkInsets);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    window.addEventListener('resize', checkInsets);
    stopInsetWatch = () => {
      observer.disconnect();
      window.removeEventListener('resize', checkInsets);
    };
  }
  insetWatchers.add(measure);
  return () => {
    insetWatchers.delete(measure);
    if (insetWatchers.size === 0) {
      stopInsetWatch?.();
      stopInsetWatch = undefined;
    }
  };
}

/** Writes a measured length only when it changed: an unchanged write restarts nothing. */
export function setLength(element: HTMLElement, name: string, px: number): void {
  const value = `${Math.round(px * 100) / 100}px`;
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
}

/**
 * The header's box where it sits in the page, not where it is stuck: measuring a stuck header
 * mid-scroll shifted the band and the scroll ranges (the header jittered while scrolling).
 */
function naturalBox(element: HTMLElement): DOMRect {
  if (!element.classList.contains('page--hero-sticky')) return element.getBoundingClientRect();
  element.classList.remove('page--hero-sticky');
  const box = element.getBoundingClientRect();
  element.classList.add('page--hero-sticky');
  return box;
}

export function remToPx(rem: number): number {
  return rem * Number.parseFloat(getComputedStyle(document.documentElement).fontSize || '16');
}

/**
 * Lets the band reach its surface's edges and the screen top whatever the surface's padding: the
 * header states how far it sits from them (`--page-hero-inset-*`), measured, not assumed.
 */
export function useHeroBleed(header: () => HTMLElement | undefined, enabled: () => boolean): void {
  onMount(() => {
    const element = header();
    if (!enabled() || !element || typeof ResizeObserver === 'undefined') return;
    const measure = (box: DOMRect): void => {
      if (box.height === 0) return;
      const surface =
        element.closest('.page-surface, .model-status-view, .diary-page') ?? element.parentElement;
      if (!surface) return;
      const outer = surface.getBoundingClientRect();
      // Never past the screen's sides (a wider surface would scroll the page sideways).
      const left = Math.max(outer.left, 0);
      const right = Math.min(outer.right, document.documentElement.clientWidth);
      setLength(element, '--page-hero-measured-left', Math.max(0, box.left - left));
      setLength(element, '--page-hero-measured-right', Math.max(0, right - box.right));
      const measuredTop =
        window.scrollY === 0 && outer.top > 0
          ? Math.max(0, box.top - outer.top, box.top)
          : Math.max(0, box.top - outer.top);
      setLength(element, '--page-hero-measured-top', measuredTop);
    };
    // A script-driven entrance (`Element.animate`, e.g. «Новый пациент» sliding in) fires no
    // `animationend`: wait for every running animation of the header or of anything holding it,
    // then measure where it settled. Without this the band kept the mid-slide offset and stood
    // wider than its sheet on tablets (owner 2026-11-08).
    let awaitingEntrance = false;
    const measureAfterEntrance = (): void => {
      if (awaitingEntrance || typeof document.getAnimations !== 'function') return;
      const entrances = document.getAnimations().filter((animation) => {
        const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
        return (
          animation.playState === 'running' && target instanceof Node && target.contains(element)
        );
      });
      if (entrances.length === 0) return;
      awaitingEntrance = true;
      void Promise.allSettled(entrances.map((animation) => animation.finished)).then(() => {
        awaitingEntrance = false;
        schedule();
      });
    };
    const { schedule, dispose } = scheduleHeroMeasure(element, (box) => {
      measure(box);
      measureAfterEntrance();
    });
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    schedule();
    const stopInsets = watchInsets(schedule);
    // A screen that slides, scales or fades in was measured mid-way (a scaled ancestor shrinks every
    // box): measure again once an entrance of the header or of anything holding it has ended — not
    // on every control's transition inside the page.
    const settled = (event: Event): void => {
      if (event.target instanceof Node && event.target.contains(element)) schedule();
    };
    document.addEventListener('animationend', settled);
    document.addEventListener('transitionend', settled);
    onCleanup(() => {
      observer.disconnect();
      dispose();
      stopInsets();
      document.removeEventListener('animationend', settled);
      document.removeEventListener('transitionend', settled);
    });
  });
}

const PIXEL_LENGTH = /^-?\d+(?:\.\d+)?px$/u;

/** The status bar's height in CSS pixels (`--safe-top`). */
function measureSafeTop(): number {
  const computed = getComputedStyle(document.documentElement).getPropertyValue('--safe-top').trim();
  if (computed === '' || computed === '0') return 0;
  if (PIXEL_LENGTH.test(computed)) return Number.parseFloat(computed);
  return measureLength('var(--safe-top, 0px)');
}

/** Where the pinned row sticks (`--page-hero-pin` in PageHero.css): under the status bar, and a
 * little below the screen edge where there is none (a phone browser), so its buttons are not cut. */
function measurePinTop(): number {
  return Math.max(measureSafeTop(), remToPx(0.5));
}

function measureLength(css: string): number {
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;top:0;height:${css};visibility:hidden`;
  document.body.append(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height;
}
