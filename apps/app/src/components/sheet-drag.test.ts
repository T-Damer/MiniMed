import { describe, expect, it } from 'vitest';

import {
  sheetBackdropFactor,
  sheetDragOffset,
  sheetDragShouldClose,
} from '@/components/sheet-drag';

describe('sheet drag', () => {
  it('follows the finger downwards only', () => {
    expect(sheetDragOffset(100, 160)).toBe(60);
    expect(sheetDragOffset(100, 40)).toBe(0);
  });

  it('closes on a long pull or a quick flick, springs back otherwise', () => {
    expect(sheetDragShouldClose(120, 900)).toBe(true);
    expect(sheetDragShouldClose(60, 60)).toBe(true);
    expect(sheetDragShouldClose(60, 400)).toBe(false);
    expect(sheetDragShouldClose(8, 4)).toBe(false);
  });

  it('scales backdrop blur factor from 1 at rest down to 0 as the sheet is pulled away', () => {
    expect(sheetBackdropFactor(0, 400)).toBe(1);
    expect(sheetBackdropFactor(-20, 400)).toBe(1);
    expect(sheetBackdropFactor(200, 400)).toBeCloseTo(0.5, 4);
    expect(sheetBackdropFactor(500, 400)).toBe(0);
  });
});
