import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  classifySheetDragTarget,
  isHorizontalGesture,
  isSheetScrollAtTop,
  isVerticalPullDown,
  sheetBackdropFactor,
  sheetDragOffset,
  sheetDragShouldClose,
} from '@/components/sheet-drag';

class FakeNode {}

class FakeElement extends FakeNode {
  readonly selectors: ReadonlySet<string>;
  scrollTop = 0;
  parentElement: FakeElement | null = null;
  readonly children: FakeElement[] = [];

  constructor(selectors: readonly string[] = []) {
    super();
    this.selectors = new Set(selectors);
  }

  append(child: FakeElement): FakeElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  matchesSelector(selectorList: string): boolean {
    return selectorList
      .split(',')
      .map((part) => part.trim())
      .some((part) => this.selectors.has(part));
  }

  closest(selectorList: string): FakeElement | null {
    let node: FakeElement | null = this;
    while (node) {
      if (node.matchesSelector(selectorList)) return node;
      node = node.parentElement;
    }
    return null;
  }

  contains(target: unknown): boolean {
    let node = target instanceof FakeElement ? target : null;
    while (node) {
      if (node === this) return true;
      node = node.parentElement;
    }
    return false;
  }

  querySelector(selectorList: string): FakeElement | null {
    return this.querySelectorAll(selectorList)[0] ?? null;
  }

  querySelectorAll(selectorList: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (parent: FakeElement): void => {
      for (const child of parent.children) {
        if (child.matchesSelector(selectorList)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}

describe('sheet drag', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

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

  it('distinguishes downward pulls from horizontal swipes', () => {
    expect(isVerticalPullDown(2, 10)).toBe(true);
    expect(isVerticalPullDown(0, 6)).toBe(false);
    expect(isVerticalPullDown(14, 10)).toBe(false);
    expect(isHorizontalGesture(14, 10)).toBe(true);
    expect(isHorizontalGesture(4, 14)).toBe(false);
  });

  it('allows pulling from cards, buttons and links in the sheet while ignoring sliders and canvases', () => {
    vi.stubGlobal('Node', FakeNode);
    vi.stubGlobal('Element', FakeElement);

    const panel = new FakeElement(['section']);
    const grip = panel.append(new FakeElement(['.overlay-dialog__grip']));
    const header = panel.append(new FakeElement(['.overlay-dialog-header']));
    const heading = header.append(new FakeElement(['h2']));
    const closeButton = header.append(new FakeElement(['button']));
    const body = panel.append(new FakeElement(['.overlay-dialog-body']));
    const cardButton = body.append(new FakeElement(['button']));
    const cardSpan = cardButton.append(new FakeElement(['span']));
    const link = body.append(new FakeElement(['a']));
    const slider = body.append(new FakeElement(['input[type="range"]', 'input']));
    const canvas = body.append(new FakeElement(['canvas']));
    const pinned = body.append(new FakeElement(['[data-no-sheet-drag]']));
    const pinnedSpan = pinned.append(new FakeElement(['span']));

    expect(classifySheetDragTarget(grip as unknown as EventTarget)).toBe('immediate');
    expect(classifySheetDragTarget(heading as unknown as EventTarget)).toBe('immediate');
    expect(classifySheetDragTarget(closeButton as unknown as EventTarget)).toBe('at-top');
    expect(classifySheetDragTarget(cardSpan as unknown as EventTarget)).toBe('at-top');
    expect(classifySheetDragTarget(link as unknown as EventTarget)).toBe('at-top');
    expect(classifySheetDragTarget(slider as unknown as EventTarget)).toBe('never');
    expect(classifySheetDragTarget(canvas as unknown as EventTarget)).toBe('never');
    expect(classifySheetDragTarget(pinnedSpan as unknown as EventTarget)).toBe('never');
  });

  it('checks every scrollable ancestor including nested lists and OverlayScrollbars viewports', () => {
    vi.stubGlobal('Node', FakeNode);
    vi.stubGlobal('Element', FakeElement);

    const panel = new FakeElement(['section']);
    const body = panel.append(new FakeElement(['.overlay-dialog-body']));
    const nested = body.append(new FakeElement(['[data-overlayscrollbars-viewport]']));
    const svg = nested.append(new FakeElement(['svg']));

    expect(isSheetScrollAtTop(svg as unknown as EventTarget, panel as unknown as HTMLElement)).toBe(
      true,
    );
    nested.scrollTop = 24;
    expect(isSheetScrollAtTop(svg as unknown as EventTarget, panel as unknown as HTMLElement)).toBe(
      false,
    );
    nested.scrollTop = 0;
    body.scrollTop = 12;
    expect(isSheetScrollAtTop(svg as unknown as EventTarget, panel as unknown as HTMLElement)).toBe(
      false,
    );
    body.scrollTop = 1;
    expect(isSheetScrollAtTop(svg as unknown as EventTarget, panel as unknown as HTMLElement)).toBe(
      true,
    );
  });
});
