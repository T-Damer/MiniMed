import { onCleanup, onMount } from 'solid-js';
import type { RootView, RootViewItem } from '@/app/root-view';
import { hapticFeedback } from '@/state/haptics';
import { historyRevealVisible } from '@/state/history-reveal';
import {
  type HorizontalSwipeDirection,
  isHorizontalSwipeBlockedTarget,
} from '@/state/horizontal-gesture';
import { motionMs } from '@/state/motion';
import { uiSounds } from '@/state/ui-sounds';

const AXIS_LOCK_PX = 14;
const HORIZONTAL_DOMINANCE = 1.45;
const COMMIT_DISTANCE_PX = 60;
const VELOCITY_COMMIT_DISTANCE_PX = 28;
const VELOCITY_THRESHOLD_PX_PER_MS = 0.45;
const ANDROID_EDGE_GUARD_PX = 22;
/** Wider edge guard on iOS Safari / WebKit so native edge back/forward swipes are never stolen. */
const IOS_EDGE_GUARD_PX = 44;
const MAX_PREVIEW_DRAG_PX = 44;
const MAX_EDGE_BOUNCE_PX = 16;
const BUBBLE_STRETCH_DISTANCE_PX = 140;
const SETTLE_MS = 180;

function isIosTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/iu.test(ua)) return true;
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
}

interface NavStretchCache {
  readonly nav: HTMLElement;
  readonly bubble: HTMLElement;
  readonly lobe: HTMLElement;
  readonly waist: HTMLElement;
  readonly fromLeft: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly step: number;
}

/**
 * Resolves the neighbouring root tab for a horizontal swipe:
 * - `'left'` (finger right → left) advances toward the right-most tab (`settings`).
 * - `'right'` (finger left → right) steps back toward `search` (at `search`, returns `null` so
 *   `SearchHistoryPanel` opens the left-most Search History drawer instead).
 */
export function resolveRootTabSwipeTarget(
  items: readonly RootViewItem[],
  activeId: RootView,
  direction: HorizontalSwipeDirection,
): RootView | null {
  const index = items.findIndex((item) => item.id === activeId);
  if (index < 0) return null;
  const nextIndex = direction === 'left' ? index + 1 : index - 1;
  return items[nextIndex]?.id ?? null;
}

export interface RootTabSwipeOptions {
  readonly items: () => readonly RootViewItem[];
  readonly activeView: () => RootView;
  readonly enabled: () => boolean;
  readonly onNavigate: (next: RootView) => void;
  readonly onPrefetch?: (next: RootView) => void;
}

/**
 * Whole-screen horizontal swipe between top-level main tabs (`search` ↔ `notes` ↔ `news` ↔
 * `settings`, with Search History as the left-most drawer beyond `search`).
 *
 * - Keeps `touchstart` passive with strict horizontal dominance (`|dx| > 1.45 * |dy|`) and a wider
 *   44 px edge guard on iOS so Safari/WebKit native back/forward edge swipes stay untouched.
 * - Stretches the BottomNav bubble into a GPU-composited figure-8 droplet toward the target tab
 *   using a single geometry read at lock time and transform/opacity-only updates inside one rAF.
 */
export function useRootTabSwipe(options: RootTabSwipeOptions): void {
  const edgeGuardPx = isIosTouchDevice() ? IOS_EDGE_GUARD_PX : ANDROID_EDGE_GUARD_PX;
  let pointerId: number | undefined;
  let startX = 0;
  let startY = 0;
  let startedAt = 0;
  let lockedDirection: HorizontalSwipeDirection | undefined;
  let targetView: RootView | null = null;
  let activePane: HTMLElement | null = null;
  let navCache: NavStretchCache | null = null;
  let frame = 0;
  let previewPx = 0;
  let stretchProgress = 0;

  const measureNavStretch = (
    items: readonly RootViewItem[],
    fromId: RootView,
    toId: RootView | null,
  ): NavStretchCache | null => {
    if (!toId) return null;
    const fromIndex = items.findIndex((item) => item.id === fromId);
    const toIndex = items.findIndex((item) => item.id === toId);
    if (fromIndex < 0 || toIndex < 0) return null;
    const nav = document.querySelector<HTMLElement>('.app-bottom-nav');
    if (!nav) return null;
    const bubble = nav.querySelector<HTMLElement>('.app-bottom-nav__bubble');
    const lobe = nav.querySelector<HTMLElement>('.app-bottom-nav__bubble-lobe');
    const waist = nav.querySelector<HTMLElement>('.app-bottom-nav__bubble-waist');
    const buttons = nav.querySelectorAll<HTMLElement>('.app-nav-button');
    const fromButton = buttons[fromIndex];
    const toButton = buttons[toIndex];
    if (!bubble || !lobe || !waist || !fromButton || !toButton) return null;
    const navRect = nav.getBoundingClientRect();
    const fromRect = fromButton.getBoundingClientRect();
    const toRect = toButton.getBoundingClientRect();
    const fromLeft = fromRect.left - navRect.left - nav.clientLeft;
    const toLeft = toRect.left - navRect.left - nav.clientLeft;
    const top = fromRect.top - navRect.top - nav.clientTop;
    const width = fromRect.width;
    const height = fromRect.height;
    if (width <= 0 || height <= 0) return null;
    nav.classList.add('app-bottom-nav--swipe-stretch');
    lobe.style.width = `${width}px`;
    lobe.style.height = `${height}px`;
    waist.style.width = `${width}px`;
    waist.style.height = `${height}px`;
    return { nav, bubble, lobe, waist, fromLeft, top, width, height, step: toLeft - fromLeft };
  };

  const resetNavStretch = (): void => {
    const cache = navCache;
    navCache = null;
    stretchProgress = 0;
    if (!cache) return;
    cache.nav.classList.remove('app-bottom-nav--swipe-stretch');
    cache.bubble.style.transform = '';
    cache.lobe.style.opacity = '';
    cache.lobe.style.transform = '';
    cache.waist.style.opacity = '';
    cache.waist.style.transform = '';
  };

  const paintPreview = (): void => {
    frame = 0;
    if (activePane) {
      activePane.style.transform = previewPx === 0 ? '' : `translate3d(${previewPx}px, 0, 0)`;
    }
    if (navCache) {
      const p = stretchProgress;
      const { bubble, lobe, waist, fromLeft, top, step } = navCache;
      const bubbleShift = step * p * 0.14;
      bubble.style.transform = `translate3d(${bubbleShift}px, 0, 0) scaleX(${1 + p * 0.16}) scaleY(${1 - p * 0.08})`;
      const lobeX = fromLeft + step * (0.34 + 0.66 * p);
      const lobeScale = 0.42 + 0.58 * p;
      lobe.style.opacity = String(Math.min(1, p * 1.45));
      lobe.style.transform = `translate3d(${lobeX}px, ${top}px, 0) scale(${lobeScale})`;
      const waistX = fromLeft + bubbleShift * 0.5 + (lobeX - fromLeft) * 0.5;
      waist.style.opacity = String(Math.min(0.95, p * 1.25));
      waist.style.transform = `translate3d(${waistX}px, ${top}px, 0) scaleX(${0.36 + 0.64 * p}) scaleY(${0.54 - 0.16 * p})`;
    }
  };

  const resetPane = (animate: boolean): void => {
    cancelAnimationFrame(frame);
    frame = 0;
    const pane = activePane;
    const lastOffset = previewPx;
    activePane = null;
    previewPx = 0;
    resetNavStretch();
    if (!pane) return;
    pane.style.transform = '';
    const duration = animate ? motionMs(SETTLE_MS) : 0;
    if (duration > 0 && Math.abs(lastOffset) > 1 && typeof pane.animate === 'function') {
      pane.animate(
        [
          { transform: `translate3d(${lastOffset}px, 0, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
  };

  const stopTracking = (animateReset: boolean): void => {
    pointerId = undefined;
    lockedDirection = undefined;
    targetView = null;
    window.removeEventListener('touchmove', onTouchMove, true);
    resetPane(animateReset);
  };

  const onTouchStart = (event: TouchEvent): void => {
    if (
      event.touches.length !== 1 ||
      !options.enabled() ||
      historyRevealVisible() ||
      !(event.target instanceof Element)
    ) {
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) return;
    if (touch.clientX < edgeGuardPx || touch.clientX > window.innerWidth - edgeGuardPx) return;
    if (
      options.activeView() === 'search' &&
      document.querySelector('[data-search-back]') !== null
    ) {
      return;
    }
    if (isHorizontalSwipeBlockedTarget(event.target)) return;

    pointerId = touch.identifier;
    startX = touch.clientX;
    startY = touch.clientY;
    startedAt = event.timeStamp;
    lockedDirection = undefined;
    targetView = null;
    window.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
  };

  const onTouchMove = (event: TouchEvent): void => {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === pointerId);
    if (!touch) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (!lockedDirection) {
      if (Math.hypot(dx, dy) < AXIS_LOCK_PX) return;
      if (absX <= absY * HORIZONTAL_DOMINANCE) {
        stopTracking(false);
        return;
      }
      const direction: HorizontalSwipeDirection = dx < 0 ? 'left' : 'right';
      const items = options.items();
      const activeId = options.activeView();
      const candidate = resolveRootTabSwipeTarget(items, activeId, direction);
      // Right swipe at Search Home belongs to SearchHistoryPanel; yield cleanly.
      if (direction === 'right' && candidate === null) {
        stopTracking(false);
        return;
      }
      if (!event.cancelable) {
        stopTracking(false);
        return;
      }
      lockedDirection = direction;
      targetView = candidate;
      if (candidate) options.onPrefetch?.(candidate);
      activePane = document.querySelector<HTMLElement>('.app-view.active');
      navCache = measureNavStretch(items, activeId, candidate);
    }

    if (event.cancelable) event.preventDefault();
    const limit = targetView ? MAX_PREVIEW_DRAG_PX : MAX_EDGE_BOUNCE_PX;
    previewPx = Math.sign(dx) * Math.min(limit, absX * (targetView ? 0.28 : 0.14));
    stretchProgress = targetView ? Math.min(1, absX / BUBBLE_STRETCH_DISTANCE_PX) : 0;
    if (!frame) frame = requestAnimationFrame(paintPreview);
  };

  const onTouchEnd = (event: TouchEvent): void => {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === pointerId);
    if (!touch) return;
    const dx = touch.clientX - startX;
    const absX = Math.abs(dx);
    const elapsed = Math.max(1, event.timeStamp - startedAt);
    const velocity = absX / elapsed;
    const committed =
      event.type !== 'touchcancel' &&
      lockedDirection !== undefined &&
      targetView !== null &&
      ((lockedDirection === 'left' && dx < 0) || (lockedDirection === 'right' && dx > 0)) &&
      (absX >= COMMIT_DISTANCE_PX ||
        (absX >= VELOCITY_COMMIT_DISTANCE_PX && velocity >= VELOCITY_THRESHOLD_PX_PER_MS));

    const next = committed ? targetView : null;
    const dir = lockedDirection;
    if (committed && event.cancelable) event.preventDefault();
    stopTracking(!committed);
    if (next) {
      document.documentElement.dataset['tabSwipeDir'] = dir === 'left' ? 'forward' : 'back';
      hapticFeedback('light');
      uiSounds.play('swipe');
      options.onNavigate(next);
    }
  };

  onMount(() => {
    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true, capture: true });
  });

  onCleanup(() => {
    window.removeEventListener('touchstart', onTouchStart, true);
    window.removeEventListener('touchend', onTouchEnd, true);
    window.removeEventListener('touchcancel', onTouchEnd, true);
    stopTracking(false);
  });
}
