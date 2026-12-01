/** A pull past this distance closes the sheet, however slowly it was made. */
export const SHEET_CLOSE_DISTANCE_PX = 96;
/** A flick this fast closes the sheet even over a short distance (px per ms). */
export const SHEET_CLOSE_VELOCITY = 0.6;
/** Downward travel before a body drag takes over from vertical scrolling. */
export const SHEET_DRAG_START_PX = 8;

const NO_SHEET_DRAG_SELECTOR = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'summary',
  '[role="slider"]',
  '[role="textbox"]',
  '[contenteditable="true"]',
  '[data-no-sheet-drag]',
].join(', ');

export type SheetDragOrigin = 'immediate' | 'at-top' | 'never';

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
 * Classifies where a gesture started inside a sheet: interactive controls never start a drag;
 * the grip and header drag immediately; any other area drags once scrolled to the top (scrollTop 0).
 */
export function classifySheetDragTarget(target: EventTarget | null): SheetDragOrigin {
  if (!(target instanceof Element)) return 'at-top';
  if (target.closest(NO_SHEET_DRAG_SELECTOR)) return 'never';
  if (target.closest('.overlay-dialog__grip, .overlay-dialog-header')) return 'immediate';
  return 'at-top';
}

/** True when every scrollable container between `target` and `panel` is already at its top edge. */
export function isSheetScrollAtTop(target: EventTarget | null, panel: HTMLElement | null): boolean {
  if (!panel) return true;
  let node: HTMLElement | null = target instanceof HTMLElement ? target : null;
  while (node && node !== panel) {
    if (node.scrollTop > 1) return false;
    node = node.parentElement;
  }
  const body = panel.querySelector<HTMLElement>('.overlay-dialog-body');
  if (body && body.scrollTop > 1) return false;
  return true;
}
