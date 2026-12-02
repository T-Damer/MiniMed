import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  documentReaderBackTarget,
  navigateDocumentReaderBack,
} from '@/features/library/document-reader-back';
import { startOutlineResize } from '@/features/library/document-reader-outline';
import type { DocumentTrail } from '@/state/document-trail';
import { resetHistoryEntryTrackingForTests, withHistoryEntry } from '@/state/history-entries';
import { resetHistoryLayersForTests } from '@/state/history-layer';

const trailOfTwo: DocumentTrail = {
  origin: {
    hash: '#/search',
    search: '',
    label: 'Поиск',
    view: 'search',
  },
  crumbs: [
    { kind: 'official', id: 'a', title: 'Документ A', href: '#/modules/documents/d/a' },
    { kind: 'official', id: 'b', title: 'Документ B', href: '#/modules/documents/d/b' },
  ],
};

/** A page whose current history entry has `depth` app entries below it. */
function stubPage(depth: number, length = depth + 1) {
  const back = vi.fn();
  const replace = vi.fn();
  vi.stubGlobal('window', {
    history: {
      state: withHistoryEntry(null, { id: 'entry', depth }),
      length,
      back,
      replaceState: vi.fn(),
    },
    location: { hash: '#/modules/documents/d/b', replace },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  return { back, replace };
}

describe('navigateDocumentReaderBack', () => {
  beforeEach(() => {
    // The step back waits for its arrival (and gives up after a timer) so a double tap is ignored.
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetHistoryEntryTrackingForTests();
    resetHistoryLayersForTests();
  });

  it('steps the history back when an entry of the app lies below, and navigates nowhere', () => {
    const { back } = stubPage(2);
    const onNavigate = vi.fn();

    navigateDocumentReaderBack(trailOfTwo, onNavigate);

    expect(back).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('steps the history back from the first document of a trail as well', () => {
    const { back } = stubPage(1);
    const onNavigate = vi.fn();
    const trail: DocumentTrail = {
      origin: trailOfTwo.origin,
      crumbs: trailOfTwo.crumbs.slice(0, 1),
    };

    navigateDocumentReaderBack(trail, onNavigate);

    expect(back).toHaveBeenCalledTimes(1);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('replaces the entry with the previous document when nothing of the app lies below', () => {
    const { back } = stubPage(0);
    const setItem = vi.fn();
    vi.stubGlobal('sessionStorage', { setItem });
    const onNavigate = vi.fn();

    navigateDocumentReaderBack(trailOfTwo, onNavigate);

    expect(onNavigate).toHaveBeenCalledWith('#/modules/documents/d/a', { replace: true });
    expect(setItem).toHaveBeenCalledWith(
      'minimed:document-trail',
      expect.stringContaining('"id":"a"'),
    );
    expect(back).not.toHaveBeenCalled();
  });

  it('replaces the entry with the trail origin of a deep-linked document', () => {
    const { back } = stubPage(0);
    const onNavigate = vi.fn();
    const trail: DocumentTrail = {
      origin: {
        hash: '#/modules/documents/collection/regulatory',
        search: '',
        label: 'Документы',
        view: 'modules',
      },
      crumbs: [],
    };

    navigateDocumentReaderBack(trail, onNavigate);

    expect(onNavigate).toHaveBeenCalledWith('#/modules/documents/collection/regulatory', {
      replace: true,
    });
    expect(back).not.toHaveBeenCalled();
  });
});

describe('documentReaderBackTarget', () => {
  it('is the previous document, else the origin', () => {
    expect(documentReaderBackTarget(trailOfTwo)).toBe('#/modules/documents/d/a');
    expect(
      documentReaderBackTarget({
        origin: trailOfTwo.origin,
        crumbs: trailOfTwo.crumbs.slice(0, 1),
      }),
    ).toBe('#/search');
    expect(documentReaderBackTarget(null)).toBeNull();
  });
});

describe('startOutlineResize', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setupResizeHarness() {
    const winListeners = new Map<string, Set<(event: unknown) => void>>();
    const docListeners = new Map<string, Set<(event: unknown) => void>>();
    const handleListeners = new Map<string, Set<(event: unknown) => void>>();
    const add =
      (map: Map<string, Set<(event: unknown) => void>>) =>
      (type: string, fn: (event: unknown) => void) => {
        const set = map.get(type) ?? new Set();
        set.add(fn);
        map.set(type, set);
      };
    const remove =
      (map: Map<string, Set<(event: unknown) => void>>) =>
      (type: string, fn: (event: unknown) => void) => {
        map.get(type)?.delete(fn);
      };
    const emit = (
      map: Map<string, Set<(event: unknown) => void>>,
      type: string,
      event: unknown = {},
    ) => {
      for (const fn of [...(map.get(type) ?? [])]) fn(event);
    };

    const classes = new Set<string>();
    const styles = new Map<string, string>();
    const storage = new Map<string, string>();
    let hidden = false;
    let captured = false;

    const outline = { getBoundingClientRect: () => ({ width: 240 }) };
    const layout = {
      classList: {
        add: (name: string) => classes.add(name),
        remove: (name: string) => classes.delete(name),
        contains: (name: string) => classes.has(name),
      },
      style: {
        setProperty: (prop: string, value: string) => styles.set(prop, value),
      },
      querySelector: () => outline,
    };
    const handle = {
      closest: () => layout,
      setPointerCapture: () => {
        captured = true;
      },
      hasPointerCapture: () => captured,
      releasePointerCapture: () => {
        captured = false;
      },
      addEventListener: add(handleListeners),
      removeEventListener: remove(handleListeners),
    } as unknown as HTMLElement;

    vi.stubGlobal('window', {
      addEventListener: add(winListeners),
      removeEventListener: remove(winListeners),
    });
    vi.stubGlobal('document', {
      get hidden() {
        return hidden;
      },
      addEventListener: add(docListeners),
      removeEventListener: remove(docListeners),
    });
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const start = () =>
      startOutlineResize({
        pointerType: 'mouse',
        button: 0,
        pointerId: 1,
        clientX: 240,
        preventDefault: vi.fn(),
        currentTarget: handle,
      } as unknown as PointerEvent & { readonly currentTarget: HTMLElement });

    return {
      start,
      classes,
      styles,
      storage,
      setHidden: (value: boolean) => {
        hidden = value;
      },
      emitWindow: (type: string, event?: unknown) => emit(winListeners, type, event),
      emitDocument: (type: string, event?: unknown) => emit(docListeners, type, event),
      emitHandle: (type: string, event?: unknown) => emit(handleListeners, type, event),
      isCaptured: () => captured,
    };
  }

  it.each([
    [
      'window pointerup',
      (h: ReturnType<typeof setupResizeHarness>) => h.emitWindow('pointerup', { pointerId: 1 }),
    ],
    [
      'window pointercancel',
      (h: ReturnType<typeof setupResizeHarness>) => h.emitWindow('pointercancel', { pointerId: 1 }),
    ],
    ['window mouseup', (h: ReturnType<typeof setupResizeHarness>) => h.emitWindow('mouseup')],
    ['window blur', (h: ReturnType<typeof setupResizeHarness>) => h.emitWindow('blur')],
    [
      'handle lostpointercapture',
      (h: ReturnType<typeof setupResizeHarness>) => h.emitHandle('lostpointercapture'),
    ],
    [
      'document visibilitychange',
      (h: ReturnType<typeof setupResizeHarness>) => {
        h.setHidden(true);
        h.emitDocument('visibilitychange');
      },
    ],
  ])('clears resizing blur class on %s', (_label, trigger) => {
    const h = setupResizeHarness();
    h.start();
    expect(h.classes.has('document-overlay-layout--resizing')).toBe(true);
    h.emitWindow('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 300 });
    expect(h.styles.get('--outline-column-width')).toBe('300px');

    trigger(h);

    expect(h.classes.has('document-overlay-layout--resizing')).toBe(false);
    expect(h.isCaptured()).toBe(false);
    expect(h.storage.get('minimed.outline.width')).toBe('300');
  });

  it('cancels and restores start width on Escape', () => {
    const h = setupResizeHarness();
    h.start();
    h.emitWindow('pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: 320 });
    expect(h.styles.get('--outline-column-width')).toBe('320px');

    h.emitWindow('keydown', { key: 'Escape', preventDefault: vi.fn() });

    expect(h.classes.has('document-overlay-layout--resizing')).toBe(false);
    expect(h.styles.get('--outline-column-width')).toBe('240px');
    expect(h.storage.has('minimed.outline.width')).toBe(false);
  });

  it('clears resizing blur class when returned cleanup runs', () => {
    const h = setupResizeHarness();
    const stop = h.start();
    expect(h.classes.has('document-overlay-layout--resizing')).toBe(true);

    stop?.();

    expect(h.classes.has('document-overlay-layout--resizing')).toBe(false);
  });
});
