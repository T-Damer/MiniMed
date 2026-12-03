/** A pull past this distance closes the sheet, however slowly it was made. */
export const SHEET_CLOSE_DISTANCE_PX = 96;
/** A flick this fast closes the sheet even over a short distance (px per ms). */
export const SHEET_CLOSE_VELOCITY = 0.6;
/** Downward travel before a body drag takes over from vertical scrolling. */
export const SHEET_DRAG_START_PX = 8;

const NO_SHEET_DRAG_SELECTOR = [
  'input[type="range"]',
  'canvas',
  'input',
  'select',
  'textarea',
  '[role="slider"]',
  '[role="textbox"]',
  '[contenteditable="true"]',
  '[data-no-sheet-drag]',
].join(', ');

const HEADER_INTERACTIVE_SELECTOR = 'button, a, summary';

export type SheetDragOrigin = 'immediate' | 'at-top' | 'never';

/** True once a vertical downward gesture clears the dead-zone and dominates horizontal drift. */
export function isVerticalPullDown(dx: number, dy: number): boolean {
  return dy >= SHEET_DRAG_START_PX && Math.abs(dy) > Math.abs(dx);
}

/** True when horizontal travel dominates vertical travel (carousels, strips, text selection). */
export function isHorizontalGesture(dx: number, dy: number): boolean {
  return Math.abs(dx) > Math.max(10, Math.abs(dy));
}

/** How far the sheet follows the finger: only downwards, never above its resting place. */
export function sheetDragOffset(startY: number, currentY: number): number {
  return Math.max(0, currentY - startY);
}

/** Whether releasing a downward drag should close the sheet or let it spring back. */
export function sheetDragShouldClose(offsetPx: number, elapsedMs: number): boolean {
  if (offsetPx >= SHEET_CLOSE_DISTANCE_PX) return true;
  if (offsetPx < 12 || elapsedMs <= 0) return false;
  return offsetPx / elapsedMs >= SHEET_CLOSE_VELOCITY;
}

/**
 * Backdrop blur/dim factor (1 at rest, 0 when pulled all the way down) so the background clears
 * progressively as the user drags the sheet, matching native iOS sheet presentations.
 */
export function sheetBackdropFactor(offsetPx: number, sheetHeightPx: number): number {
  if (offsetPx <= 0) return 1;
  const distance = Math.max(sheetHeightPx, SHEET_CLOSE_DISTANCE_PX * 3, 240);
  return Math.max(0, Math.min(1, 1 - offsetPx / distance));
}

/**
 * Classifies where a gesture started inside a sheet: interactive drag targets (ranges, inputs,
 * canvases, `[data-no-sheet-drag]`) never start a drag; the grip and non-button header drag
 * immediately; anywhere else — including cards, rows, buttons and scrollable areas — engages once
 * every scrollable ancestor is at its top edge (`scrollTop <= 1`).
 */
export function classifySheetDragTarget(target: EventTarget | null): SheetDragOrigin {
  if (!(target instanceof Element)) return 'at-top';
  if (target.closest(NO_SHEET_DRAG_SELECTOR)) return 'never';
  if (target.closest('.overlay-dialog__grip, .overlay-dialog-header')) {
    return target.closest(HEADER_INTERACTIVE_SELECTOR) ? 'at-top' : 'immediate';
  }
  return 'at-top';
}

/** True when every scrollable container between `target` and `panel` is already at its top edge. */
export function isSheetScrollAtTop(target: EventTarget | null, panel: HTMLElement | null): boolean {
  if (!panel) return true;
  let node: Element | null = target instanceof Element ? target : null;
  while (node && node !== panel) {
    if (node.scrollTop > 1) return false;
    node = node.parentElement;
  }
  const body = panel.querySelector<HTMLElement>('.overlay-dialog-body');
  if (body && body.scrollTop > 1) return false;
  for (const viewport of Array.from(
    panel.querySelectorAll<HTMLElement>('[data-overlayscrollbars-viewport]'),
  )) {
    if (viewport.scrollTop > 1 && (!(target instanceof Node) || viewport.contains(target))) {
      return false;
    }
  }
  return true;
}
