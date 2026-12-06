/**
 * Press feedback across the app:
 * - Raised / 3D keys on a ledge (`LEDGED`: `.ui-button` and primary-depth buttons) sink physically
 *   onto their ledge via CSS `data-pressed="ledge"` (Button.css, primary-depth.css).
 * - Explicitly raised scale-tactile buttons (`TACTILE_SCALE`: `.button--raised`, `[data-press-scale]`)
 *   shrink slightly while held and settle back cleanly without clipping outside their container.
 * - Ordinary flat controls, links, chips, tabs, and rows stay still (no scale bounce) and receive a
 *   calm color shade (`data-pressed="shade"`, press-feedback.css) for at least {@link PRESS_HOLD_MS}.
 * - Inputs, textareas, selects, editable fields, and text-field labels (`TEXT_INPUT_TARGET`) are
 *   excluded completely so focusing or tapping inputs never jumps or scales them.
 */
import { motionRate } from '@/state/motion';

import '@/components/press-feedback.css';

const PRESSABLE = [
  'button',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[data-pressable]',
].join(', ');

const TEXT_INPUT_TARGET = [
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '.ui-text-field',
].join(', ');

const NOT_PRESSABLE = '[disabled], [aria-disabled="true"], [data-no-press]';

/** Keys on a ledge: CSS sinks them while `data-pressed` is set (Button.css, primary-depth.css). */
const LEDGED = [
  '.ui-button:not(.ui-button--quiet)',
  '.ui-file-button--primary',
  '.home-feature__action:not(.home-feature__action--secondary)',
  '.assessment-card-actions__button--primary',
  '.assessment-submit-panel__button',
  '.assessment-panel-actions__button--primary',
  '.package-row__button--primary',
  '.search-quick-access__all',
].join(', ');

/** Raised 3D tactile controls that opt into physical scale-sink when they do not use a CSS ledge. */
const TACTILE_SCALE = ['.button--raised', '[data-press-scale]'].join(', ');

export function isIgnoredPressTarget(target: Element): boolean {
  return Boolean(target.closest(TEXT_INPUT_TARGET));
}

export function shouldScalePress(element: Element): boolean {
  return element.matches(TACTILE_SCALE) && !element.matches(LEDGED);
}

/**
 * Set on the pressed control for as long as the press shows, at least {@link PRESS_HOLD_MS}. Its
 * value says how the press is drawn in CSS: a key on a ledge sinks, a control shades
 * (press-feedback.css) unless it paints a background image of its own (a striped cell, a shutter),
 * which the shade would cover — that one only scales.
 */
export const PRESSED_ATTRIBUTE = 'data-pressed';
type PressLook = 'ledge' | 'shade' | '';

/** The shortest time a press stays visible, so a quick tap is not over before it is seen. */
export const PRESS_HOLD_MS = 120;
const PRESS_IN_MS = 90;
/** The spring back: longer than a plain release because it overshoots and settles (≤ 300 ms). */
const PRESS_OUT_MS = 300;
const ROW_SCALE = 0.98;
const CONTROL_SCALE = 0.96;
/** How far past full size a released control springs: a button bounces, a wide row only stirs. */
const CONTROL_OVERSHOOT = 1.04;
const ROW_OVERSHOOT = 1.012;

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The largest scale (about the centre) at which `box` still fits inside `clip`: a control at the
 * edge of a clipping card or of the screen has no room to grow and gets 1.
 */
export function maxUnclippedScale(box: Box, clip: Box): number {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  if (width <= 0 || height <= 0) return 1;
  const roomX = Math.min(box.left - clip.left, clip.right - box.right);
  const roomY = Math.min(box.top - clip.top, clip.bottom - box.bottom);
  const room = Math.min((2 * roomX) / width, (2 * roomY) / height);
  return Math.max(1, 1 + room);
}

/**
 * Keyframes of a damped spring from `from` to 1 that first swings to `peak` (> 1) and settles
 * with a smaller swing back; with `peak` ≤ 1 it returns without overshoot.
 */
export function springBackKeyframes(from: number, peak: number): Keyframe[] {
  if (peak <= 1.001) return [{ scale: String(from) }, { scale: '1' }];
  const swing = peak - 1;
  const round = (value: number): string => value.toFixed(4);
  return [
    { scale: round(from), offset: 0, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
    { scale: round(peak), offset: 0.38, easing: 'ease-in-out' },
    { scale: round(1 - swing * 0.35), offset: 0.68, easing: 'ease-in-out' },
    { scale: round(1 + swing * 0.1), offset: 0.86, easing: 'ease-in-out' },
    { scale: '1', offset: 1 },
  ];
}

/** The box a control may grow into: the screen, cut by every ancestor that clips its overflow. */
function clipBox(element: HTMLElement, box: Box): Box {
  let clip: Box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  if (maxUnclippedScale(box, clip) <= 1.001) return clip;
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const nodeBox = node.getBoundingClientRect();
    clip = {
      left: Math.max(clip.left, nodeBox.left),
      top: Math.max(clip.top, nodeBox.top),
      right: Math.min(clip.right, nodeBox.right),
      bottom: Math.min(clip.bottom, nodeBox.bottom),
    };
    if (maxUnclippedScale(box, clip) <= 1.001) break;
  }
  return clip;
}

/**
 * The scale a control of this size takes when pressed: small controls shrink to 0.96, wide rows
 * (a list row, a card) only a little, and big surfaces not at all.
 */
export function pressScale(
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): number | null {
  if (width <= 0 || height <= 0) return null;
  if (height > 0.4 * viewportHeight || width * height > 0.3 * viewportWidth * viewportHeight) {
    return null;
  }
  return width > 0.6 * viewportWidth ? ROW_SCALE : CONTROL_SCALE;
}

interface Press {
  readonly element: HTMLElement;
  readonly pointerId: number;
  readonly startedAt: number;
  /** Target shrink scale while held (0.96 or 0.98). */
  readonly targetScale: number;
  /** Absent for a key on a ledge (it sinks in CSS) and with reduced motion (shade only). */
  readonly animation: Animation | undefined;
  /** How far the release may spring past full size (1: no overshoot); refined on the next rAF. */
  peak: number;
  peakFrame: number | undefined;
  releaseTimer: number | undefined;
}

let current: Press | undefined;

/** Estimates the current scale of the press-in animation without forcing a style/layout flush. */
function currentPressScale(press: Press): number {
  const { animation, targetScale, startedAt } = press;
  const rawTime = animation?.currentTime;
  const elapsed =
    typeof rawTime === 'number' && Number.isFinite(rawTime)
      ? rawTime
      : Math.max(0, performance.now() - startedAt);
  const progress = Math.min(1, Math.max(0, elapsed / PRESS_IN_MS));
  // Ease-out approximation matching cubic-bezier(0.22, 1, 0.36, 1).
  const eased = 1 - (1 - progress) ** 3;
  return 1 + (targetScale - 1) * eased;
}

function release(press: Press, cancelled = false): void {
  if (current === press) current = undefined;
  window.clearTimeout(press.releaseTimer);
  if (press.peakFrame !== undefined) {
    cancelAnimationFrame(press.peakFrame);
    press.peakFrame = undefined;
  }
  const { element, animation } = press;
  if (!animation || cancelled) {
    element.removeAttribute(PRESSED_ATTRIBUTE);
    animation?.cancel();
    return;
  }
  if (!element.isConnected) {
    element.removeAttribute(PRESSED_ATTRIBUTE);
    animation.cancel();
    return;
  }
  const from = currentPressScale(press);
  element.removeAttribute(PRESSED_ATTRIBUTE);
  animation.cancel();
  const back = element.animate(springBackKeyframes(from, press.peak), {
    duration: PRESS_OUT_MS,
    easing: 'linear',
  });
  back.addEventListener('finish', () => back.cancel(), { once: true });
}

function onPointerDown(event: PointerEvent): void {
  if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
  if (!(event.target instanceof Element)) return;
  if (isIgnoredPressTarget(event.target)) return;
  const element = event.target.closest<HTMLElement>(PRESSABLE);
  if (!element || element.matches(NOT_PRESSABLE) || element.closest(NOT_PRESSABLE)) return;
  if (current) release(current);
  // Read geometry and styles BEFORE setting data-pressed so we never trigger write→read layout thrash.
  const box = element.getBoundingClientRect();
  const scale = pressScale(box.width, box.height, window.innerWidth, window.innerHeight);
  const ledged = element.matches(LEDGED);
  if (scale === null && !ledged) return;
  const look: PressLook = ledged
    ? 'ledge'
    : getComputedStyle(element).backgroundImage === 'none'
      ? 'shade'
      : '';
  const shouldAnimate = shouldScalePress(element) && scale !== null && moving();
  const desiredOvershoot = scale === ROW_SCALE ? ROW_OVERSHOOT : CONTROL_OVERSHOOT;
  element.setAttribute(PRESSED_ATTRIBUTE, look);
  const animation = shouldAnimate
    ? element.animate([{ scale: '1' }, { scale: String(scale) }], {
        duration: PRESS_IN_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      })
    : undefined;
  const press: Press = {
    element,
    pointerId: event.pointerId,
    startedAt: performance.now(),
    targetScale: scale ?? 1,
    animation,
    peak: 1,
    peakFrame: undefined,
    releaseTimer: undefined,
  };
  if (shouldAnimate) {
    // Measure ancestor clip boxes in the next animation frame instead of synchronously inside
    // pointerdown, avoiding forced layout chains on tap/click handlers (0.6.133 trace).
    press.peakFrame = requestAnimationFrame(() => {
      press.peakFrame = undefined;
      if (current !== press || !element.isConnected) return;
      press.peak = Math.min(desiredOvershoot, maxUnclippedScale(box, clipBox(element, box)));
    });
  }
  current = press;
}

function onPointerEnd(event: PointerEvent): void {
  const press = current;
  if (!press || press.pointerId !== event.pointerId) return;
  // A cancelled touch is a scroll, not a tap: let go at once without starting a spring-back
  // WAAPI animation mid-scroll (avoids forced style/layout during 120 Hz flings).
  if (event.type === 'pointercancel') {
    release(press, true);
    return;
  }
  const wait = Math.max(0, PRESS_HOLD_MS - (performance.now() - press.startedAt));
  if (wait === 0) {
    release(press);
    return;
  }
  press.releaseTimer = window.setTimeout(() => release(press), wait);
}

/** Scale animations run unless the app's animations are off or the system asks for less motion. */
function moving(): boolean {
  return (
    motionRate() !== 0 &&
    typeof Element.prototype.animate === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

/** Starts the press feedback for the whole document; returns the function that stops it. */
export function installPressFeedback(root: Document = document): () => void {
  const options = { capture: true, passive: true } as const;
  root.addEventListener('pointerdown', onPointerDown, options);
  root.addEventListener('pointerup', onPointerEnd, options);
  root.addEventListener('pointercancel', onPointerEnd, options);
  return () => {
    root.removeEventListener('pointerdown', onPointerDown, options);
    root.removeEventListener('pointerup', onPointerEnd, options);
    root.removeEventListener('pointercancel', onPointerEnd, options);
    if (current) release(current);
  };
}
