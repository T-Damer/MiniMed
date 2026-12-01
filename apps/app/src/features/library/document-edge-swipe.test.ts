import { describe, expect, it } from 'vitest';

import { shouldCommitBackSwipe } from '@/features/library/document-edge-swipe';

describe('shouldCommitBackSwipe', () => {
  it('commits after a long enough drag', () => {
    expect(shouldCommitBackSwipe({ shiftPx: 120, widthPx: 390, velocityPxPerMs: 0 })).toBe(true);
  });

  it('commits a short flick', () => {
    expect(shouldCommitBackSwipe({ shiftPx: 40, widthPx: 390, velocityPxPerMs: 0.6 })).toBe(true);
  });

  it('cancels a short slow drag', () => {
    expect(shouldCommitBackSwipe({ shiftPx: 24, widthPx: 390, velocityPxPerMs: 0.1 })).toBe(false);
  });

  it('ignores a leftward drag', () => {
    expect(shouldCommitBackSwipe({ shiftPx: -80, widthPx: 390, velocityPxPerMs: 1 })).toBe(false);
  });
});
