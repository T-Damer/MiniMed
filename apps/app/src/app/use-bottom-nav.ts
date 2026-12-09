import { type Accessor, createEffect, createSignal, onCleanup, onMount } from 'solid-js';

import { type NavItem, ROOT_VIEWS, type RootView } from '@/app/root-view';
import { hapticFeedback } from '@/state/haptics';
import { uiSounds } from '@/state/ui-sounds';

interface BottomNavBubblePosition {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface BottomNavBubbleMotion {
  readonly origin: 'center' | 'left' | 'right';
  readonly scaleX: number;
  readonly scaleY: number;
  readonly rotate: number;
}

interface BottomNavBubbleTravel {
  readonly edge: -1 | 0 | 1;
  readonly overscroll: number;
}

interface BottomNavButtonGeometry {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly center: number;
}

interface BottomNavGeometry {
  readonly left: number;
  readonly width: number;
  readonly buttons: readonly BottomNavButtonGeometry[];
}

interface PendingBottomNavMove {
  readonly pointerId: number;
  readonly clientX: number;
  readonly velocity: number;
  readonly direction: number;
}

interface BottomNavGesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly startIndex: number;
  lastX: number;
  lastTime: number;
  lastDirection: number;
  /** Exponentially smoothed 0–1 speed; raw per-frame speed makes the bubble flicker. */
  velocity: number;
  moved: boolean;
}

const DEFAULT_BOTTOM_NAV_BUBBLE: BottomNavBubblePosition = {
  left: 0,
  top: 0,
  width: 42,
  height: 42,
};

/** The tab bar's bubble, drag and taps; `V` is the bar's view ids (the main app's by default). */
export function useBottomNav<V extends string = RootView>(options: {
  readonly view: Accessor<V>;
  /** Defaults to the main app's views (`ROOT_VIEWS`); another bar passes its own. */
  readonly items?: Accessor<readonly NavItem<V>[]>;
  readonly navigate: (next: V) => void;
  readonly enabled: Accessor<boolean>;
}) {
  const items = (): readonly NavItem<V>[] =>
    options.items?.() ?? (ROOT_VIEWS as readonly NavItem<string>[] as readonly NavItem<V>[]);
  const [bottomNavBubble, setBottomNavBubble] =
    createSignal<BottomNavBubblePosition>(DEFAULT_BOTTOM_NAV_BUBBLE);
  const [bottomNavBubbleMotion, setBottomNavBubbleMotion] = createSignal<BottomNavBubbleMotion>({
    origin: 'center',
    scaleX: 1,
    scaleY: 1,
    rotate: 0,
  });
  const [bottomNavDragIndex, setBottomNavDragIndex] = createSignal<number>();
  const [bottomNavPressed, setBottomNavPressed] = createSignal(false);
  const [bottomNavDragging, setBottomNavDragging] = createSignal(false);

  let bottomNav: HTMLElement | undefined;
  let bottomNavResizeObserver: ResizeObserver | undefined;
  let bottomNavGesture: BottomNavGesture | undefined;
  let bottomNavBubbleFrame: number | undefined;
  let bottomNavPointerFrame: number | undefined;
  let pendingBottomNavMove: PendingBottomNavMove | undefined;
  let bottomNavBubbleSettleTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressNavClickUntil = 0;
  let transitionObserver: MutationObserver | undefined;
  let bubblePositioned = false;
  let disposed = false;

  const navButtons = (): readonly HTMLButtonElement[] =>
    bottomNav ? Array.from(bottomNav.querySelectorAll<HTMLButtonElement>('.app-nav-button')) : [];

  const readBottomNavGeometry = (): BottomNavGeometry | undefined => {
    if (!bottomNav) return undefined;
    const navRect = bottomNav.getBoundingClientRect();
    // The bubble is placed inside the bar's border (an absolute child's origin is the padding box).
    const edgeX = bottomNav.clientLeft;
    const edgeY = bottomNav.clientTop;
    const buttons = navButtons()
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return {
          left: rect.left - navRect.left - edgeX,
          top: rect.top - navRect.top - edgeY,
          width: rect.width,
          height: rect.height,
          center: rect.left - navRect.left + rect.width / 2,
        };
      })
      .filter((button) => button.width > 0 && button.height > 0);
    return buttons.length > 0 ? { left: navRect.left, width: navRect.width, buttons } : undefined;
  };

  let bottomNavGeometry: BottomNavGeometry | undefined;

  const getBottomNavGeometry = (): BottomNavGeometry | undefined => {
    if (!bottomNavGeometry) bottomNavGeometry = readBottomNavGeometry();
    return bottomNavGeometry;
  };

  const settleBottomNavBubbleMotion = (): void => {
    if (bottomNavBubbleSettleTimer) clearTimeout(bottomNavBubbleSettleTimer);
    bottomNavBubbleSettleTimer = setTimeout(() => {
      bottomNavBubbleSettleTimer = undefined;
      if (bottomNavDragging()) return;
      setBottomNavBubbleMotion({ origin: 'center', scaleX: 1, scaleY: 1, rotate: 0 });
    }, 380);
  };

  const syncBottomNavBubble = (allowMotion = true): void => {
    if (disposed) return;
    const activeIndex = items().findIndex((item) => item.id === options.view());
    bottomNavGeometry = readBottomNavGeometry();
    const geometry = bottomNavGeometry;
    const button = geometry?.buttons[activeIndex];
    if (!geometry || !button) return;
    const next = {
      left: button.left,
      top: button.top,
      width: button.width,
      height: button.height,
    };
    const previous = bottomNavBubble();
    const dx = next.left - previous.left;
    if (allowMotion && bubblePositioned && !bottomNavDragging() && Math.abs(dx) > 4) {
      const speed = Math.min(1, Math.abs(dx) / 64);
      const direction = Math.sign(dx);
      setBottomNavBubbleMotion({
        origin: direction > 0 ? 'left' : 'right',
        scaleX: 1 + speed * 0.58,
        scaleY: 1 - speed * 0.16,
        rotate: direction * speed * 7,
      });
      settleBottomNavBubbleMotion();
    }
    bubblePositioned = true;
    setBottomNavBubble(next);
  };

  const scheduleBottomNavBubble = (): void => {
    if (disposed) return;
    if (bottomNavBubbleFrame !== undefined) cancelAnimationFrame(bottomNavBubbleFrame);
    bottomNavBubbleFrame = requestAnimationFrame(() => {
      bottomNavBubbleFrame = requestAnimationFrame(() => {
        bottomNavBubbleFrame = undefined;
        syncBottomNavBubble(true);
      });
    });
  };

  const bindNav = (element: HTMLElement): void => {
    bottomNav = element;
    bottomNavGeometry = undefined;
    bubblePositioned = false;
    bottomNavResizeObserver?.disconnect();
    bottomNavResizeObserver = new ResizeObserver(() => scheduleBottomNavBubble());
    bottomNavResizeObserver.observe(element);
    syncBottomNavBubble(false);
    scheduleBottomNavBubble();
  };

  const navIndexAtX = (clientX: number): number => {
    const buttons = getBottomNavGeometry()?.buttons ?? [];
    let closestIndex = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    buttons.forEach((button, index) => {
      const distance = Math.abs(clientX - (button.center + (bottomNavGeometry?.left ?? 0)));
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    });
    return closestIndex;
  };

  const moveBottomNavBubbleTo = (clientX: number): BottomNavBubbleTravel => {
    const current = bottomNavBubble();
    const geometry = getBottomNavGeometry();
    const first = geometry?.buttons[0];
    const last = geometry?.buttons.at(-1);
    if (!geometry || !current || !first || !last) return { edge: 0, overscroll: 0 };
    const minCenter = first.center;
    const maxCenter = last.center;
    const relativeX = clientX - geometry.left;
    // Past the first/last button the bubble follows with rubber-band resistance instead of
    // snapping to the pill edge, so crossing the boundary never jumps.
    const beyond =
      relativeX < minCenter
        ? relativeX - minCenter
        : relativeX > maxCenter
          ? relativeX - maxCenter
          : 0;
    const edge: -1 | 0 | 1 = beyond < 0 ? -1 : beyond > 0 ? 1 : 0;
    const reach = current.width * 0.35;
    const resisted = Math.sign(beyond) * reach * (1 - 1 / (Math.abs(beyond) / 80 + 1));
    const overscroll = reach > 0 ? Math.abs(resisted) / reach : 0;
    const center = Math.max(minCenter, Math.min(maxCenter, relativeX)) + resisted;
    setBottomNavBubble({ ...current, left: center - current.width / 2 });
    return { edge, overscroll };
  };

  const flushBottomNavPointerMove = (): void => {
    bottomNavPointerFrame = undefined;
    const pending = pendingBottomNavMove;
    pendingBottomNavMove = undefined;
    const gesture = bottomNavGesture;
    if (!pending || !gesture?.moved) return;
    if (gesture.pointerId !== pending.pointerId) return;
    const travel = moveBottomNavBubbleTo(pending.clientX);
    gesture.velocity += (pending.velocity - gesture.velocity) * 0.35;
    const speed = gesture.velocity;
    // A steady transform origin: switching it mid-drag moved the bubble by half its width.
    setBottomNavBubbleMotion({
      origin: 'center',
      scaleX: 1 + speed * 0.45 + travel.overscroll * 0.18,
      scaleY: 1 - speed * 0.14 - travel.overscroll * 0.08,
      rotate: pending.direction * speed * 6,
    });
    const nextIndex = navIndexAtX(pending.clientX);
    if (nextIndex !== bottomNavDragIndex()) hapticFeedback('selection');
    setBottomNavDragIndex(nextIndex);
  };

  const bubbleStyle = (): string => {
    if (bottomNavDragIndex() === undefined && !items().some((item) => item.id === options.view()))
      return 'opacity:0';
    const position = bottomNavBubble();
    const motion = bottomNavBubbleMotion();
    const pressScale = bottomNavPressed() ? 0.92 : 1;
    // Position through `translate` (composited, its own spring), not left/top: those laid the bar out
    // again on every frame of a tab switch.
    return `left:0;top:0;translate:${position.left}px ${position.top}px;width:${position.width}px;height:${position.height}px;transform-origin:${motion.origin} center;transform:scaleX(${motion.scaleX * pressScale}) scaleY(${motion.scaleY * pressScale}) rotate(${motion.rotate}deg)`;
  };

  const finishBottomNavGesture = (event: PointerEvent | undefined, commit = true): void => {
    const gesture = bottomNavGesture;
    if (!gesture || (event && gesture.pointerId !== event.pointerId)) return;
    if (commit && pendingBottomNavMove) {
      if (bottomNavPointerFrame !== undefined) cancelAnimationFrame(bottomNavPointerFrame);
      bottomNavPointerFrame = undefined;
      flushBottomNavPointerMove();
    } else {
      if (bottomNavPointerFrame !== undefined) cancelAnimationFrame(bottomNavPointerFrame);
      bottomNavPointerFrame = undefined;
      pendingBottomNavMove = undefined;
    }
    const targetIndex = bottomNavDragIndex() ?? gesture.startIndex;
    const target = items()[targetIndex];
    const tappedSlop =
      !gesture.moved &&
      commit &&
      event?.target instanceof Element &&
      !event.target.closest('.app-nav-button');
    if ((gesture.moved || tappedSlop) && commit) {
      suppressNavClickUntil = performance.now() + 350;
      if (target && target.id !== options.view()) {
        hapticFeedback(gesture.moved ? 'medium' : 'light');
        uiSounds.play('forward');
        options.navigate(target.id);
      }
    }
    bottomNavGesture = undefined;
    setBottomNavPressed(false);
    setBottomNavDragging(false);
    setBottomNavBubbleMotion({ origin: 'center', scaleX: 1, scaleY: 1, rotate: 0 });
    setBottomNavDragIndex(undefined);
    if (event && bottomNav?.hasPointerCapture(event.pointerId)) {
      bottomNav.releasePointerCapture(event.pointerId);
    }
    scheduleBottomNavBubble();
  };

  const handlePointerDown = (event: PointerEvent): void => {
    if (!bottomNav || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const startIndex = navIndexAtX(event.clientX);
    const now = performance.now();
    bottomNavGesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startIndex,
      lastX: event.clientX,
      lastTime: now,
      lastDirection: 0,
      velocity: 0,
      moved: false,
    };
    setBottomNavDragIndex(startIndex);
    setBottomNavPressed(true);
    setBottomNavBubbleMotion({ origin: 'center', scaleX: 1, scaleY: 1, rotate: 0 });
    moveBottomNavBubbleTo(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent): void => {
    const gesture = bottomNavGesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - gesture.startX;
    const deltaY = event.clientY - gesture.startY;
    if (!gesture.moved) {
      if (Math.hypot(deltaX, deltaY) < 8) return;
      if (Math.abs(deltaY) > Math.abs(deltaX)) {
        finishBottomNavGesture(event, false);
        return;
      }
      bottomNav?.setPointerCapture(event.pointerId);
      gesture.moved = true;
      setBottomNavDragging(true);
      suppressNavClickUntil = performance.now() + 350;
    }
    event.preventDefault();
    const now = performance.now();
    const elapsed = Math.max(8, now - gesture.lastTime);
    const deltaSinceLastMove = event.clientX - gesture.lastX;
    if (deltaSinceLastMove !== 0) gesture.lastDirection = Math.sign(deltaSinceLastMove);
    const velocity = Math.min(1, Math.abs(deltaSinceLastMove) / elapsed / 0.8);
    gesture.lastX = event.clientX;
    gesture.lastTime = now;
    pendingBottomNavMove = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      velocity,
      direction: gesture.lastDirection,
    };
    if (bottomNavPointerFrame === undefined) {
      bottomNavPointerFrame = requestAnimationFrame(flushBottomNavPointerMove);
    }
  };

  const handleClick = (next: V): void => {
    if (performance.now() < suppressNavClickUntil) {
      suppressNavClickUntil = 0;
      return;
    }
    options.navigate(next);
  };

  const handlePointerCancel = (event: PointerEvent): void => {
    finishBottomNavGesture(event, false);
  };

  const cancelOnWindowBlur = (): void => {
    if (bottomNavGesture) finishBottomNavGesture(undefined, false);
  };

  createEffect(() => {
    if (!options.enabled() || bottomNavDragIndex() !== undefined) return;
    options.view();
    items();
    scheduleBottomNavBubble();
  });

  onMount(() => {
    window.addEventListener('resize', scheduleBottomNavBubble);
    window.addEventListener('orientationchange', scheduleBottomNavBubble);
    window.visualViewport?.addEventListener('resize', scheduleBottomNavBubble);
    window.addEventListener('pointerup', finishBottomNavGesture);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('blur', cancelOnWindowBlur);
    let inRootViewTransition = document.documentElement.classList.contains(
      'using-root-view-transition',
    );
    transitionObserver = new MutationObserver(() => {
      const active = document.documentElement.classList.contains('using-root-view-transition');
      const finished = inRootViewTransition && !active;
      inRootViewTransition = active;
      if (finished) {
        scheduleBottomNavBubble();
      }
    });
    transitionObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    void document.fonts?.ready.then(() => {
      if (!disposed) scheduleBottomNavBubble();
    });
    scheduleBottomNavBubble();
  });

  onCleanup(() => {
    disposed = true;
    window.removeEventListener('resize', scheduleBottomNavBubble);
    window.removeEventListener('orientationchange', scheduleBottomNavBubble);
    window.visualViewport?.removeEventListener('resize', scheduleBottomNavBubble);
    window.removeEventListener('pointerup', finishBottomNavGesture);
    window.removeEventListener('pointercancel', handlePointerCancel);
    window.removeEventListener('blur', cancelOnWindowBlur);
    transitionObserver?.disconnect();
    bottomNavResizeObserver?.disconnect();
    if (bottomNavBubbleFrame !== undefined) cancelAnimationFrame(bottomNavBubbleFrame);
    if (bottomNavPointerFrame !== undefined) cancelAnimationFrame(bottomNavPointerFrame);
    if (bottomNavBubbleSettleTimer) clearTimeout(bottomNavBubbleSettleTimer);
  });

  return {
    dragging: bottomNavDragging,
    pressed: bottomNavPressed,
    dragIndex: bottomNavDragIndex,
    bindNav,
    bubbleStyle,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp: finishBottomNavGesture,
    handlePointerCancel,
    handleClick,
  };
}
