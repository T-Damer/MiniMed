/** Left-edge width that owns the iOS-style back swipe, not vertical scrolling. */
export const DOCUMENT_BACK_EDGE_PX = 24;
/** Right-edge width that opens the contents drawer. */
export const DOCUMENT_OUTLINE_EDGE_PX = 24;

const COMMIT_RATIO = 0.28;
const COMMIT_MIN_PX = 72;
const FLICK_MIN_PX = 36;
const FLICK_VELOCITY_PX_PER_MS = 0.45;

export function shouldCommitBackSwipe(input: {
  readonly shiftPx: number;
  readonly widthPx: number;
  readonly velocityPxPerMs: number;
}): boolean {
  if (input.shiftPx <= 0 || input.widthPx <= 0) return false;
  const passedDistance = input.shiftPx >= Math.max(COMMIT_MIN_PX, input.widthPx * COMMIT_RATIO);
  const passedFlick =
    input.shiftPx >= FLICK_MIN_PX && input.velocityPxPerMs >= FLICK_VELOCITY_PX_PER_MS;
  return passedDistance || passedFlick;
}
