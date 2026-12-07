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
const EDGE_GUARD_PX = 22;
const MAX_PREVIEW_DRAG_PX = 44;
const MAX_EDGE_BOUNCE_PX = 16;
const SETTLE_MS = 180;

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
 * Keeps `touchstart` passive and enforces strict horizontal dominance (`|dx| > 1.45 * |dy|`) plus
 * scrollable-ancestor guards so vertical scrolling, carousels, chip scrollers, sliders, modals,
 * and OS edge-back gestures are never disrupted.
 */
export function useRootTabSwipe(options: RootTabSwipeOptions): void {
  let pointerId: number | undefined;
  let startX = 0;
  let startY = 0;
  let startedAt = 0;
  let lockedDirection: HorizontalSwipeDirection | undefined;
  let targetView: RootView | null = null;
  let activePane: HTMLElement | null = null;
  let frame = 0;
  let previewPx = 0;

  const paintPreview = (): void => {
    frame = 0;
    if (!activePane) return;
    activePane.style.transform = previewPx === 0 ? '' : `translate3d(${previewPx}px, 0, 0)`;
  };

  const resetPane = (animate: boolean): void => {
    cancelAnimationFrame(frame);
    frame = 0;
    const pane = activePane;
    const lastOffset = previewPx;
    activePane = null;
    previewPx = 0;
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
    // Leave OS system back-swipe edges untouched.
    if (touch.clientX < EDGE_GUARD_PX || touch.clientX > window.innerWidth - EDGE_GUARD_PX) return;
    // Stay out of search sub-pages (open section / search results with back arrow).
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
      const candidate = resolveRootTabSwipeTarget(options.items(), options.activeView(), direction);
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
    }

    if (event.cancelable) event.preventDefault();
    const limit = targetView ? MAX_PREVIEW_DRAG_PX : MAX_EDGE_BOUNCE_PX;
    const damped = Math.sign(dx) * Math.min(limit, absX * (targetView ? 0.28 : 0.14));
    previewPx = damped;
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
    if (committed && event.cancelable) event.preventDefault();
    stopTracking(!committed);
    if (next) {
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
