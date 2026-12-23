import {
  batch,
  createEffect,
  createRenderEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  Show,
  Suspense,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { AppGlyph } from '@/components/AppGlyph';
import { lockBodyScroll } from '@/components/body-scroll-lock';
import { NavBack } from '@/components/NavBack';
import { playExitGhost } from '@/components/overlay-ghost';
import { ScrollIndicator } from '@/components/ScrollIndicator';
import { SkeletonLines } from '@/components/SkeletonLines';
import {
  classifySheetDragTarget,
  isHorizontalGesture,
  isSheetScrollAtTop,
  isVerticalPullDown,
  sheetBackdropFactor,
  sheetDragOffset,
  sheetDragShouldClose,
} from '@/components/sheet-drag';
import { followSheetHeight } from '@/components/sheet-height';
import { type HistoryLayer, openHistoryLayer } from '@/state/history-layer';
import { motionMs } from '@/state/motion';
import { setDarkHeaderStatusBar } from '@/state/native-system-ui';

import '@/components/overlay-sheet.css';

interface OverlayDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly subtitle?: string;
  readonly labelledBy?: string;
  readonly class?: string;
  readonly bodyClass?: string;
  readonly headerClass?: string;
  /** When false, the dialog does not push a browser history entry (document overlays manage URL elsewhere). */
  readonly tracksHistory?: boolean;
  /** When false, the dialog has no close button and ignores Escape and backdrop taps. */
  readonly dismissible?: boolean;
  /**
   * `sheet` (default): a paper sheet — from the bottom edge on phones, centred on wide screens —
   * that can be pulled down to close. `screen`: viewers and editors that need the whole screen.
   */
  readonly presentation?: 'sheet' | 'screen';
  /** `alertdialog` for a confirmation that needs an explicit answer. */
  readonly role?: 'dialog' | 'alertdialog';
  /** Id of the element that describes the dialog, for assistive tech. */
  readonly describedBy?: string;
  readonly headerStart?: JSX.Element;
  /**
   * `back`: the close control is the app's ‹ at the start of the row, as on a page — for a
   * full-screen tool that stands in for a route (the ECG editor), so it reads like the other
   * screens (PERF6, owner 2026-11-11 «ЭКГ выглядит чужим»). `close` (default): ✕ at the end.
   */
  readonly closeAs?: 'close' | 'back';
  /**
   * What the ✕ does in words and glyph, when closing does not end anything: the recorder window
   * («Свернуть», a down caret) folds back into its floating button while the recording runs.
   */
  readonly closeControl?:
    | { readonly label: string; readonly glyph: 'close' | 'caret-down' }
    | undefined;
  readonly headerEnd?: JSX.Element;
  readonly onClose: () => void;
  readonly children: JSX.Element;
}

let nextOverlayDialogId = 0;

/** Upper bound for the exit animation at normal speed, in case it never reports finishing. */
const EXIT_FALLBACK_MS = 600;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function focusableElementsWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0,
  );
}

export function OverlayDialog(props: OverlayDialogProps): JSX.Element {
  let panel: HTMLElement | undefined;
  let backdrop: HTMLElement | undefined;
  let body: HTMLDivElement | undefined;
  /** The press began on the backdrop itself (not a drag out of the panel that ended there). */
  let pressedBackdrop = false;
  let historyLayer: HistoryLayer | undefined;
  const titleId = props.labelledBy ?? `overlay-dialog-title-${++nextOverlayDialogId}`;
  const tracksHistory = () => props.tracksHistory !== false;
  const dismissible = () => props.dismissible !== false;
  const presentation = () => props.presentation ?? 'sheet';
  const [dragOffset, setDragOffset] = createSignal(0);
  const [dragging, setDragging] = createSignal(false);
  // Once a sheet is touched, its entrance must never restart when the drag class is removed.
  const [interacted, setInteracted] = createSignal(false);
  const engageDrag = (): void => {
    setInteracted(true);
    setDragging(true);
  };
  const [dragPanelHeight, setDragPanelHeight] = createSignal(0);
  let drag:
    | {
        readonly origin: 'immediate' | 'at-top';
        readonly target: EventTarget | null;
        anchorX: number;
        anchorY: number;
        anchorTime: number;
        readonly id: number;
        readonly pointerType: string;
        engaged: boolean;
        engagedY: number;
        engagedTime: number;
      }
    | undefined;
  /** Suppresses a stray click on a card/button inside the sheet right after a pull-down gesture. */
  let suppressNextClick = false;
  let suppressClickTimer: number | undefined;

  const armClickSuppression = (): void => {
    suppressNextClick = true;
    window.clearTimeout(suppressClickTimer);
    suppressClickTimer = window.setTimeout(() => {
      suppressNextClick = false;
    }, 120);
  };
  // The dialog stays mounted after `open` turns false until its exit animation has played.
  const [mounted, setMounted] = createSignal(props.open);
  const [closing, setClosing] = createSignal(false);
  /** The exit has started and not ended: a second start would only double the waiting. */
  let exiting = false;
  /** The dialog was taken out after its exit: nothing is left to animate. */
  let ended = false;
  /** What the UI's close does once the exit has played (step the history back, tell the owner). */
  let afterExit: (() => void) | undefined;
  let exitControls:
    | { readonly settle: () => void; readonly revert: () => void; readonly end: () => void }
    | undefined;

  /**
   * Starts the exit now and unmounts once it has played. Idempotent. When the owner still wants the
   * dialog open after the exit (a close it refused), the dialog is simply shown again.
   */
  const beginExit = (): void => {
    if (exiting) {
      // The exit began at the tap and the owner has agreed since: nothing left to wait for.
      if (!props.open) exitControls?.settle();
      return;
    }
    if (!mounted()) return;
    exiting = true;
    setClosing(true);
    let done = false;
    let played = false;
    let hold: number | undefined;
    const end = (): void => {
      if (done) return;
      done = true;
      exiting = false;
      exitControls = undefined;
      afterExit = undefined;
      window.clearTimeout(fallback);
      window.clearTimeout(hold);
      ended = true;
      setMounted(false);
      setClosing(false);
      setDragOffset(0);
    };
    const revert = (): void => {
      if (done) return;
      done = true;
      exiting = false;
      exitControls = undefined;
      afterExit = undefined;
      window.clearTimeout(fallback);
      window.clearTimeout(hold);
      setDragOffset(0);
      setClosing(false);
    };
    // Called when the exit has played and when the owner closes: ends the dialog once both are true.
    const settle = (): void => {
      if (done || !played) return;
      if (!props.open) {
        end();
        return;
      }
      // Closed from the UI but not yet by the owner (the history step is on its way): hold the
      // finished exit for a moment, then give up and show the dialog again.
      hold ??= window.setTimeout(() => {
        if (props.open) revert();
        else end();
      }, 600);
    };
    const markPlayed = (): void => {
      played = true;
      const run = afterExit;
      afterExit = undefined;
      run?.();
      settle();
    };
    exitControls = { settle, revert, end };
    const fallback = window.setTimeout(
      markPlayed,
      Math.max(EXIT_FALLBACK_MS, motionMs(EXIT_FALLBACK_MS)),
    );
    // The closing class starts the exit animations on the next style pass.
    requestAnimationFrame(() => {
      // Only the backdrop's and the panel's own exits: content may hold endless spinners.
      const animations = [...(backdrop?.getAnimations() ?? []), ...(panel?.getAnimations() ?? [])];
      void Promise.allSettled(animations.map((animation) => animation.finished)).then(markPlayed);
    });
  };

  // A render effect, not createEffect: the views sit inside <Suspense>, and while a resource there
  // is pending user effects are held back, so an `open` change never mounted the dialog.
  createRenderEffect(
    on(
      () => props.open,
      (open) => {
        if (open) {
          // Opened again while leaving: the exit is given up and the dialog stays.
          exitControls?.revert();
          ended = false;
          setDragOffset(0);
          setInteracted(false);
          setClosing(false);
          setMounted(true);
          return;
        }
        beginExit();
      },
      { defer: true },
    ),
  );

  /**
   * Tells the owner the dialog is closed once its exit has played. The exit starts at once and
   * plays alone: the owner's reaction (a page that re-renders without its dialog) can block the
   * thread for many frames, which would stall an exit it lands in the middle of.
   */
  const closeAfterExit = (): void => {
    beginExit();
    if (!exiting) {
      // Nothing to play (the dialog is not on screen): the owner is told at once.
      props.onClose();
      return;
    }
    const earlier = afterExit;
    afterExit = () => {
      earlier?.();
      props.onClose();
    };
  };

  const closeDialog = (): void => {
    // Guard against re-entry (double tap on ✕, simultaneous pointerup + touchend on swipe-down,
    // or Escape during the exit animation) so historyLayer.pop() never fires twice.
    if (closing() || exiting) return;
    beginExit();
    // A dialog that is a history layer closes by stepping the history back at once (the history
    // must be where the user will find it if they navigate during the exit); the arrival tells
    // the owner after the exit.
    if (historyLayer) {
      const layer = historyLayer;
      historyLayer = undefined;
      layer.pop();
      return;
    }
    // Any other dialog tells its owner at once: the owner may hold the dialog's history layer
    // itself (SheetPopover), and a layer that outlived the tap would swallow the next back.
    props.onClose();
  };

  const canDragSheet = (): boolean => presentation() === 'sheet' && dismissible();

  const backdropFactor = (): number =>
    dragOffset() > 0 ? sheetBackdropFactor(dragOffset(), dragPanelHeight()) : 1;

  // Pull-to-close anywhere on a dismissible sheet (like native iOS sheets):
  // the grip/header drag immediately; any body or scroll area lets normal scrolling run while
  // scrolled down and hands off seamlessly to pulling once every scrollable ancestor reaches top.
  const startDrag = (event: PointerEvent): void => {
    if (!event.isPrimary || event.button !== 0) return;
    if (!canDragSheet()) return;
    const origin = classifySheetDragTarget(event.target);
    if (origin === 'never') return;
    const immediate = origin === 'immediate';
    setDragPanelHeight(panel?.getBoundingClientRect().height ?? 0);
    drag = {
      origin,
      target: event.target,
      anchorX: event.clientX,
      anchorY: event.clientY,
      anchorTime: event.timeStamp,
      id: event.pointerId,
      pointerType: event.pointerType,
      engaged: immediate,
      engagedY: event.clientY,
      engagedTime: event.timeStamp,
    };
    if (immediate) {
      try {
        panel?.setPointerCapture(event.pointerId);
      } catch {
        // Synthetic or already-released pointer events may not support capture.
      }
      engageDrag();
    }
  };

  const moveDrag = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.engaged) {
      if (!isSheetScrollAtTop(drag.target, panel ?? null)) {
        // Still scrolling back to the top: keep tracking so pulling past scrollTop 0 reacts immediately.
        drag.anchorX = event.clientX;
        drag.anchorY = event.clientY;
        drag.anchorTime = event.timeStamp;
        return;
      }
      const dx = event.clientX - drag.anchorX;
      const dy = event.clientY - drag.anchorY;
      if (dy < 0) {
        drag.anchorX = event.clientX;
        drag.anchorY = event.clientY;
        drag.anchorTime = event.timeStamp;
        return;
      }
      if (isHorizontalGesture(dx, dy)) {
        drag = undefined;
        return;
      }
      if (!isVerticalPullDown(dx, dy)) return;
      drag.engaged = true;
      drag.engagedY = event.clientY;
      drag.engagedTime = event.timeStamp;
      if (drag.pointerType === 'mouse') window.getSelection()?.removeAllRanges();
      try {
        panel?.setPointerCapture(event.pointerId);
      } catch {
        // Touch drag continues via non-passive touchmove below if capture is unavailable.
      }
      engageDrag();
    }
    setDragOffset(sheetDragOffset(drag.engagedY, event.clientY));
  };

  const releaseDrag = (engaged: boolean, offset: number, close: boolean): void => {
    if (offset > 0 && engaged) armClickSuppression();
    batch(() => {
      if (engaged) setDragOffset(close ? offset : 0);
      setDragging(false);
      if (engaged && close) closeDialog();
    });
  };

  const finishDrag = (clientY: number, timeStamp: number, cancelled: boolean): void => {
    if (!drag) return;
    const wasEngaged = drag.engaged;
    const offset = wasEngaged ? sheetDragOffset(drag.engagedY, clientY) : 0;
    const close = wasEngaged && sheetDragShouldClose(offset, timeStamp - drag.engagedTime);
    drag = undefined;
    releaseDrag(wasEngaged, offset, !cancelled && close);
  };

  const endDrag = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.id) return;
    finishDrag(event.clientY, event.timeStamp, event.type === 'pointercancel');
  };

  const dragHandlers = {
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };

  // Non-passive touchmove on the sheet panel prevents iOS Safari/PWA from rubber-banding or
  // firing pointercancel once a downward pull from the body has engaged, and suppresses a stray
  // click if a pull-down started on a button or link inside the sheet.
  createEffect(() => {
    if (!mounted() || presentation() !== 'sheet') return;
    const targetPanel = panel;
    if (!targetPanel) return;
    let touchState:
      | {
          readonly id: number;
          readonly target: EventTarget | null;
          anchorX: number;
          anchorY: number;
          anchorTime: number;
          readonly origin: 'immediate' | 'at-top';
          engaged: boolean;
          engagedY: number;
          engagedTime: number;
        }
      | undefined;

    const findTouch = (list: TouchList, id: number): Touch | undefined => {
      for (let index = 0; index < list.length; index += 1) {
        const candidate = list.item(index);
        if (candidate?.identifier === id) return candidate;
      }
      return undefined;
    };

    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length !== 1 || !canDragSheet()) {
        touchState = undefined;
        return;
      }
      const touch = event.touches.item(0);
      if (!touch) return;
      const origin = classifySheetDragTarget(event.target);
      if (origin === 'never') return;
      setDragPanelHeight(targetPanel.getBoundingClientRect().height);
      const immediate = origin === 'immediate';
      // Cancel pointer-side drag tracking as soon as a touch drag starts so pointerup and touchend
      // cannot both fire closeDialog() on a single pull-to-close gesture from the sheet grip/header.
      drag = undefined;
      touchState = {
        id: touch.identifier,
        target: event.target,
        anchorX: touch.clientX,
        anchorY: touch.clientY,
        anchorTime: event.timeStamp,
        origin,
        engaged: immediate,
        engagedY: touch.clientY,
        engagedTime: event.timeStamp,
      };
      if (immediate) engageDrag();
    };

    const onTouchMove = (event: TouchEvent): void => {
      if (!touchState) return;
      const touch = findTouch(event.touches, touchState.id);
      if (!touch) return;
      if (!touchState.engaged) {
        if (!isSheetScrollAtTop(touchState.target, targetPanel)) {
          // Scroll area is still moving back to top: refresh the anchor so reaching scrollTop 0
          // transitions smoothly into pulling the sheet down without lifting the finger.
          touchState.anchorX = touch.clientX;
          touchState.anchorY = touch.clientY;
          touchState.anchorTime = event.timeStamp;
          return;
        }
        const dx = touch.clientX - touchState.anchorX;
        const dy = touch.clientY - touchState.anchorY;
        if (dy < 0) {
          touchState.anchorX = touch.clientX;
          touchState.anchorY = touch.clientY;
          touchState.anchorTime = event.timeStamp;
          return;
        }
        if (isHorizontalGesture(dx, dy)) {
          touchState = undefined;
          return;
        }
        if (!isVerticalPullDown(dx, dy)) return;
        touchState.engaged = true;
        touchState.engagedY = touch.clientY;
        touchState.engagedTime = event.timeStamp;
        // Cancel pointer-side tracking so touch events solely own the gesture without double updates.
        drag = undefined;
        engageDrag();
      }
      if (event.cancelable) event.preventDefault();
      setDragOffset(sheetDragOffset(touchState.engagedY, touch.clientY));
    };

    const onTouchEnd = (event: TouchEvent): void => {
      if (!touchState) return;
      const touch = findTouch(event.changedTouches, touchState.id);
      const wasEngaged = touchState.engaged;
      const offset =
        wasEngaged && touch ? sheetDragOffset(touchState.engagedY, touch.clientY) : dragOffset();
      const close =
        wasEngaged && sheetDragShouldClose(offset, event.timeStamp - touchState.engagedTime);
      touchState = undefined;
      drag = undefined;
      releaseDrag(wasEngaged, offset, event.type !== 'touchcancel' && close);
    };

    const onClickCapture = (event: MouseEvent): void => {
      if (!suppressNextClick) return;
      suppressNextClick = false;
      window.clearTimeout(suppressClickTimer);
      event.preventDefault();
      event.stopPropagation();
    };

    targetPanel.addEventListener('touchstart', onTouchStart, { passive: true });
    targetPanel.addEventListener('touchmove', onTouchMove, { passive: false });
    targetPanel.addEventListener('touchend', onTouchEnd, { passive: true });
    targetPanel.addEventListener('touchcancel', onTouchEnd, { passive: true });
    targetPanel.addEventListener('click', onClickCapture, true);
    onCleanup(() => {
      window.clearTimeout(suppressClickTimer);
      suppressNextClick = false;
      targetPanel.removeEventListener('touchstart', onTouchStart);
      targetPanel.removeEventListener('touchmove', onTouchMove);
      targetPanel.removeEventListener('touchend', onTouchEnd);
      targetPanel.removeEventListener('touchcancel', onTouchEnd);
      targetPanel.removeEventListener('click', onClickCapture, true);
    });
  });

  const isTopmostDialog = (): boolean => {
    const dialogs = document.querySelectorAll<HTMLElement>(
      '.overlay-dialog:not(.overlay-dialog--closing)',
    );
    return dialogs.item(dialogs.length - 1) === panel;
  };

  // A sheet whose content changes height (it loads, a section opens) moves to the new height; a
  // sheet that is being pulled or is leaving takes it at once. Viewers and editors that fill the
  // screen have no height of their own to move.
  createEffect(() => {
    if (!mounted() || presentation() !== 'sheet') return;
    if (!panel || !body) return;
    onCleanup(followSheetHeight(panel, body, () => !dragging() && !closing()));
  });

  createEffect(() => {
    if (!props.open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // A dialog nobody can dismiss (no close button, Escape and taps ignored) must not take back.
    if (tracksHistory() && dismissible()) {
      historyLayer = openHistoryLayer({ onPop: closeAfterExit });
    }
    setDarkHeaderStatusBar(true);
    const releaseScroll = lockBodyScroll();
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isTopmostDialog()) return;
      if (event.key === 'Escape') {
        const layers = document.querySelectorAll(
          '.overlay-backdrop:not(.overlay-backdrop--closing), .diary-sheet',
        );
        if (backdrop && layers[layers.length - 1] !== backdrop) return;
        // Only a media viewer layered over THIS dialog consumes Escape (zoom reset);
        // unrelated viewers elsewhere must not disable closing this dialog.
        if (panel?.querySelector('.media-viewer') || !dismissible()) return;
        closeDialog();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      // aria-modal="true" promises assistive tech that background content is inert,
      // so keyboard focus has to cycle inside the panel instead of leaking behind it.
      const focusable = focusableElementsWithin(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (
          active === first ||
          active === panel ||
          !(active instanceof Node && panel.contains(active))
        ) {
          event.preventDefault();
          last?.focus();
        }
        return;
      }
      if (active === last || !(active instanceof Node && panel.contains(active))) {
        event.preventDefault();
        first?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const focusFrame = requestAnimationFrame(() => panel?.focus({ preventScroll: true }));
    onCleanup(() => {
      cancelAnimationFrame(focusFrame);
      drag = undefined;
      setDragging(false);
      setDarkHeaderStatusBar(false);
      releaseScroll();
      window.removeEventListener('keydown', handleKeyDown);
      historyLayer?.dispose();
      historyLayer = undefined;
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    });
  });

  return (
    <Show when={mounted()}>
      <Portal>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the dimmed area around the panel; Escape and the close button are the keyboard path. */}
        <div
          ref={(element) => {
            backdrop = element;
            // The owner can drop the dialog while it is open (a parent's `<Show>`, a page that
            // goes away): its exit then plays on a copy, before the portal takes the real one out.
            onCleanup(() => {
              if (ended || backdrop !== element) return;
              playExitGhost(element, motionMs(EXIT_FALLBACK_MS));
            });
          }}
          class={`overlay-backdrop overlay-backdrop--${presentation()}`}
          classList={{
            'overlay-backdrop--closing': closing(),
            'overlay-backdrop--dragging': dragging(),
            'overlay-backdrop--interacted': interacted(),
          }}
          style={
            dragging() || dragOffset() > 0
              ? { '--sheet-backdrop-factor': String(backdropFactor()) }
              : undefined
          }
          role="presentation"
          // Closes on the click, not the press: the closing backdrop stops catching pointers at once,
          // so a close on pointerdown let the same tap's click land on the page underneath.
          onPointerDown={(event) => {
            pressedBackdrop = event.target === event.currentTarget;
          }}
          onClick={(event) => {
            if (closing() || !pressedBackdrop) return;
            if (event.target === event.currentTarget && dismissible()) closeDialog();
          }}
        >
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is always dialog or alertdialog, and both take aria-modal. */}
          <section
            ref={(element) => {
              panel = element;
            }}
            class={`overlay-dialog overlay-dialog--${presentation()} ${props.class ?? ''}`}
            classList={{
              'overlay-dialog--dragging': dragging(),
              'overlay-dialog--interacted': interacted(),
              'overlay-dialog--closing': closing(),
            }}
            style={dragOffset() > 0 ? { '--sheet-drag': `${dragOffset()}px` } : undefined}
            role={props.role ?? 'dialog'}
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={props.describedBy}
            tabindex={-1}
            {...(presentation() === 'sheet' ? dragHandlers : {})}
          >
            <Show when={presentation() === 'sheet' && dismissible()}>
              <div class="overlay-dialog__grip" aria-hidden="true">
                <span class="overlay-dialog__grip-bar" />
              </div>
            </Show>
            <header
              class={`overlay-dialog-header overlay-dialog-header--${presentation()} ${props.headerClass ?? ''}`}
            >
              <Show when={props.closeAs === 'back' && dismissible()}>
                <NavBack
                  class="knowledge-back-button overlay-dialog__back-button"
                  aria-label="Назад"
                  onClick={closeDialog}
                />
              </Show>
              {props.headerStart}
              <div class="overlay-dialog-title">
                <h2 class="overlay-dialog__heading" id={titleId}>
                  {props.title}
                </h2>
                <Show when={props.subtitle}>
                  {(subtitle) => (
                    <p
                      class={`overlay-dialog__subtitle overlay-dialog__subtitle--${presentation()}`}
                    >
                      {subtitle()}
                    </p>
                  )}
                </Show>
              </div>
              {props.headerEnd}
              <Show when={dismissible() && props.closeAs !== 'back'}>
                <button
                  type="button"
                  class={`overlay-dialog__close-button overlay-dialog__close-button--${presentation()}`}
                  aria-label={props.closeControl?.label ?? 'Закрыть'}
                  title={props.closeControl?.label ?? 'Закрыть'}
                  onClick={closeDialog}
                >
                  <AppGlyph
                    name={props.closeControl?.glyph ?? 'close'}
                    class="overlay-dialog__button-icon"
                  />
                </button>
              </Show>
            </header>
            <div
              ref={(element) => {
                body = element;
              }}
              class={`overlay-dialog-body overlay-dialog-body--${presentation()} ${props.bodyClass ?? ''}`}
            >
              {/* Data loading inside a sheet waits here, not in the page's boundary behind it
                  (that swapped the whole page for its skeleton while the sheet opened). */}
              <Suspense fallback={<SkeletonLines label="Загружаем" lines={3} />}>
                {props.children}
              </Suspense>
            </div>
            <ScrollIndicator target={() => body} />
          </section>
        </div>
      </Portal>
    </Show>
  );
}
