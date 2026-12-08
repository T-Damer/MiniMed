import { onCleanup } from 'solid-js';

import {
  DOCUMENT_OUTLINE_EDGE_PX,
  shouldCommitBackSwipe,
} from '@/features/library/document-edge-swipe';
import { createHorizontalGestureManager } from '@/state/horizontal-gesture';
import { motionMs } from '@/state/motion';

const BACK_AXIS_LOCK_PX = 8;
/** Subtle iOS UINavigationController parallax offset for the page underneath during swipe-back. */
const UNDERLAY_PARALLAX_RATIO = 0.24;

export interface DocumentEdgeSwipeBindings {
  readonly ref: (element: HTMLElement) => void;
  readonly backEdgeRef: (element: HTMLElement) => void;
}

function swipeHost(from: HTMLElement): HTMLElement {
  return from.closest('.app-view--document-read') ?? from;
}

function swipeUnderlay(host: HTMLElement): HTMLElement | null {
  const parent = host.parentElement;
  if (!parent) return null;
  return (
    parent.querySelector<HTMLElement>('.document-back-preview') ??
    parent.querySelector<HTMLElement>('.app-view--reader-underlay') ??
    null
  );
}

function underlayOffsetPx(shiftPx: number, widthPx: number): number {
  if (widthPx <= 0) return 0;
  const progress = Math.min(1, Math.max(0, shiftPx / widthPx));
  return -Math.round(widthPx * UNDERLAY_PARALLAX_RATIO * (1 - progress));
}

function setBackShift(host: HTMLElement, shiftPx: number): void {
  const clamped = Math.max(0, shiftPx);
  host.classList.add('app-view--back-swipe');
  host.style.setProperty('--document-back-shift', `${clamped}px`);
  const underlay = swipeUnderlay(host);
  if (underlay) {
    const width = host.getBoundingClientRect().width || window.innerWidth;
    const wasSwiping = underlay.classList.contains('app-view--reader-underlay-swiping');
    underlay.classList.add('app-view--reader-underlay-swiping');
    if (!wasSwiping) {
      const savedScroll = Number(underlay.dataset['readerUnderlayScroll'] ?? '0');
      if (Number.isFinite(savedScroll) && savedScroll > 0) underlay.scrollTop = savedScroll;
    }
    underlay.style.setProperty(
      '--document-underlay-shift',
      `${underlayOffsetPx(clamped, width)}px`,
    );
  }
}

function clearBackShift(host: HTMLElement): void {
  host.classList.remove('app-view--back-swipe');
  host.style.removeProperty('--document-back-shift');
  const parent = host.parentElement;
  if (!parent) return;
  for (const underlay of Array.from(
    parent.querySelectorAll<HTMLElement>('.document-back-preview, .app-view--reader-underlay'),
  )) {
    underlay.classList.remove('app-view--reader-underlay-swiping');
    underlay.style.removeProperty('--document-underlay-shift');
  }
}

function animateBackShift(
  host: HTMLElement,
  fromPx: number,
  toPx: number,
  onFinished: () => void,
): void {
  const duration = motionMs(220);
  const underlay = swipeUnderlay(host);
  const width = host.getBoundingClientRect().width || window.innerWidth;
  if (duration === 0 || typeof host.animate !== 'function') {
    if (toPx === 0) clearBackShift(host);
    else setBackShift(host, toPx);
    onFinished();
    return;
  }
  setBackShift(host, fromPx);
  const animation = host.animate(
    [
      { transform: `translate3d(${fromPx}px, 0, 0)` },
      { transform: `translate3d(${toPx}px, 0, 0)` },
    ],
    { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
  );
  const underlayAnimation =
    underlay && typeof underlay.animate === 'function'
      ? underlay.animate(
          [
            { transform: `translate3d(${underlayOffsetPx(fromPx, width)}px, 0, 0)` },
            { transform: `translate3d(${underlayOffsetPx(toPx, width)}px, 0, 0)` },
          ],
          { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
        )
      : undefined;
  const finish = (): void => {
    animation.removeEventListener('finish', finish);
    animation.removeEventListener('cancel', finish);
    underlayAnimation?.cancel();
    if (toPx === 0) {
      animation.cancel();
      clearBackShift(host);
    } else {
      animation.cancel();
      setBackShift(host, toPx);
    }
    onFinished();
  };
  animation.addEventListener('finish', finish);
  animation.addEventListener('cancel', finish);
}

export function useDocumentEdgeSwipe(options: {
  readonly outlineOpen: () => boolean;
  readonly openOutline: () => void;
  readonly closeOutline: () => void;
  readonly onBack: () => void;
}): DocumentEdgeSwipeBindings {
  const outlineGesture = createHorizontalGestureManager({
    thresholdPx: 58,
    axisLockPx: 9,
    velocityThresholdPxPerMs: 0.5,
  });

  let layoutNode: HTMLElement | undefined;
  let backEdgeNode: HTMLElement | undefined;
  let back:
    | {
        readonly pointerId: number;
        readonly startX: number;
        readonly startY: number;
        lastX: number;
        lastAt: number;
        shift: number;
        locked: boolean;
      }
    | undefined;
  let settling = false;

  const activeHost = (): HTMLElement | undefined =>
    layoutNode ? swipeHost(layoutNode) : backEdgeNode ? swipeHost(backEdgeNode) : undefined;

  const onBackTouchStart = (event: TouchEvent): void => {
    // Cancel iOS WebKit's native edge-swipe gesture on the dedicated left-edge strip so it
    // never takes over the touch and slides a blank same-document snapshot underneath.
    if (event.touches.length === 1 && !options.outlineOpen() && !settling) {
      event.preventDefault();
    }
  };

  const onBackPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || settling) return;
    if (options.outlineOpen()) return;
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    back = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastAt: event.timeStamp,
      shift: 0,
      locked: false,
    };
    target.setPointerCapture?.(event.pointerId);
  };

  const onBackPointerMove = (event: PointerEvent): void => {
    if (!back || back.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - back.startX;
    const deltaY = event.clientY - back.startY;
    if (!back.locked) {
      if (Math.hypot(deltaX, deltaY) < BACK_AXIS_LOCK_PX) return;
      if (Math.abs(deltaY) >= Math.abs(deltaX) || deltaX <= 0) {
        const target = event.currentTarget;
        if (target instanceof HTMLElement && target.hasPointerCapture?.(event.pointerId)) {
          target.releasePointerCapture(event.pointerId);
        }
        back = undefined;
        return;
      }
      back.locked = true;
    }
    event.preventDefault();
    back.lastX = event.clientX;
    back.lastAt = event.timeStamp;
    back.shift = Math.max(0, deltaX);
    const host = activeHost();
    if (host) setBackShift(host, back.shift);
  };

  const finishBack = (event: PointerEvent, cancelled: boolean): void => {
    if (!back || back.pointerId !== event.pointerId) return;
    const gesture = back;
    back = undefined;
    const host = activeHost();
    if (!host) return;
    if (!gesture.locked || cancelled) {
      clearBackShift(host);
      return;
    }
    const elapsed = Math.max(1, event.timeStamp - gesture.lastAt);
    const velocity = Math.max(0, event.clientX - gesture.lastX) / elapsed;
    const width = host.getBoundingClientRect().width || window.innerWidth;
    if (
      shouldCommitBackSwipe({
        shiftPx: gesture.shift,
        widthPx: width,
        velocityPxPerMs: velocity,
      })
    ) {
      settling = true;
      animateBackShift(host, gesture.shift, width, () => {
        settling = false;
        if (host.isConnected) {
          options.onBack();
          // If stepping back stays in the document reader (doc B -> doc A), reset the shift on
          // the next frame so the reader does not remain translated off-screen.
          requestAnimationFrame(() => {
            if (host.isConnected) clearBackShift(host);
          });
        } else {
          clearBackShift(host);
        }
      });
      return;
    }
    settling = true;
    animateBackShift(host, gesture.shift, 0, () => {
      settling = false;
    });
  };

  const onBackPointerUp = (event: PointerEvent): void => {
    finishBack(event, false);
  };
  const onBackPointerCancel = (event: PointerEvent): void => {
    finishBack(event, true);
  };

  const bindBackEdge = (edge: HTMLElement): void => {
    backEdgeNode = edge;
    edge.addEventListener('touchstart', onBackTouchStart, { passive: false });
    edge.addEventListener('pointerdown', onBackPointerDown);
    edge.addEventListener('pointermove', onBackPointerMove, { passive: false });
    edge.addEventListener('pointerup', onBackPointerUp);
    edge.addEventListener('pointercancel', onBackPointerCancel);
    onCleanup(() => {
      edge.removeEventListener('touchstart', onBackTouchStart);
      edge.removeEventListener('pointerdown', onBackPointerDown);
      edge.removeEventListener('pointermove', onBackPointerMove);
      edge.removeEventListener('pointerup', onBackPointerUp);
      edge.removeEventListener('pointercancel', onBackPointerCancel);
      if (backEdgeNode === edge) backEdgeNode = undefined;
    });
  };

  const bind = (node: HTMLElement): void => {
    layoutNode = node;
    const previousTouchAction = node.style.touchAction;
    node.style.touchAction = 'pan-y pinch-zoom';

    const onOutlinePointerDown = (event: PointerEvent): void => {
      if (event.pointerType === 'mouse' || back) return;
      const fromRight =
        !options.outlineOpen() &&
        event.clientX >= node.getBoundingClientRect().right - DOCUMENT_OUTLINE_EDGE_PX;
      if (!options.outlineOpen() && !fromRight) return;
      outlineGesture.start(event.pointerId, event.clientX, event.clientY, event.timeStamp);
    };

    const onOutlinePointerMove = (event: PointerEvent): void => {
      if (back) return;
      const direction = outlineGesture.move(
        event.pointerId,
        event.clientX,
        event.clientY,
        event.timeStamp,
      );
      if (!direction) return;
      if (direction === 'left' && !options.outlineOpen()) {
        options.openOutline();
      } else if (options.outlineOpen() && direction === 'left') {
        options.closeOutline();
      }
    };

    const onOutlinePointerEnd = (event: PointerEvent): void => {
      outlineGesture.end(event.pointerId);
    };

    node.addEventListener('pointerdown', onOutlinePointerDown, { passive: true });
    node.addEventListener('pointermove', onOutlinePointerMove, { passive: true });
    node.addEventListener('pointerup', onOutlinePointerEnd, { passive: true });
    node.addEventListener('pointercancel', onOutlinePointerEnd, { passive: true });

    onCleanup(() => {
      node.style.touchAction = previousTouchAction;
      node.removeEventListener('pointerdown', onOutlinePointerDown);
      node.removeEventListener('pointermove', onOutlinePointerMove);
      node.removeEventListener('pointerup', onOutlinePointerEnd);
      node.removeEventListener('pointercancel', onOutlinePointerEnd);
      clearBackShift(swipeHost(node));
      if (layoutNode === node) layoutNode = undefined;
    });
  };

  return { ref: bind, backEdgeRef: bindBackEdge };
}
