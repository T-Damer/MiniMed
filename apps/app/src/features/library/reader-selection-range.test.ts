import { expect, it, vi } from 'vitest';
import {
  readerSelectionRange,
  whenReaderSelectionClears,
} from '@/features/library/reader-selection-range';

it('rejects selections whose trailing or leading endpoint escaped the reader', () => {
  const inside = {} as Node;
  const outside = {} as Node;
  const surface = { contains: (node: Node | null) => node === inside };
  const select = (startContainer: Node, endContainer: Node, isCollapsed = false) => ({
    isCollapsed,
    rangeCount: 1,
    getRangeAt: () => ({ startContainer, endContainer }) as Range,
  });
  expect(readerSelectionRange(surface, select(inside, outside))).toBeNull();
  expect(readerSelectionRange(surface, select(outside, inside))).toBeNull();
  expect(readerSelectionRange(surface, select(inside, inside, true))).toBeNull();
  expect(readerSelectionRange(surface, select(inside, inside))).toMatchObject({
    startContainer: inside,
    endContainer: inside,
  });
});

it('waits for selection clearing before replacing reader text', () => {
  const target = new EventTarget();
  let collapsed = false;
  const doc = {
    getSelection: () => ({ isCollapsed: collapsed, rangeCount: 1 }),
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  };
  vi.stubGlobal('document', doc);
  try {
    let renders = 0;
    const cancel = whenReaderSelectionClears(() => renders++);
    target.dispatchEvent(new Event('selectionchange'));
    expect(renders).toBe(0);
    collapsed = true;
    target.dispatchEvent(new Event('selectionchange'));
    target.dispatchEvent(new Event('selectionchange'));
    expect(renders).toBe(1);
    cancel();
    collapsed = false;
    const cancelPending = whenReaderSelectionClears(() => renders++);
    cancelPending();
    collapsed = true;
    target.dispatchEvent(new Event('selectionchange'));
    expect(renders).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
