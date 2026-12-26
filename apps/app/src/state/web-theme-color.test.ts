import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserBarColor, topEdgeColor, watchTopEdgeContrast } from '@/state/web-theme-color';

describe('web theme color', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads computed body color once per theme and invalidates on theme change', () => {
    let theme = 'light';
    const root = { className: '', getAttribute: () => theme };
    const body = { getAttribute: () => null };
    vi.stubGlobal('document', { documentElement: root, body });
    vi.stubGlobal('window', {
      location: { hash: '#/settings' },
      matchMedia: () => ({ matches: false }),
    });
    const style = vi.fn(() => ({
      backgroundColor: theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
      getPropertyValue: () => '',
    }));
    vi.stubGlobal('getComputedStyle', style);
    expect(browserBarColor(false)).toBe('rgb(255, 255, 255)');
    expect(browserBarColor(false)).toBe('rgb(255, 255, 255)');
    expect(style).toHaveBeenCalledTimes(1);
    theme = 'dark';
    expect(browserBarColor(false)).toBe('rgb(0, 0, 0)');
    expect(style).toHaveBeenCalledTimes(2);
  });
});

describe('status bar surface watcher', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([true, false])('uses the hero under a transparent status cap (visible %s)', (visible) => {
    const band = 'rgb(36, 45, 45)';
    const paper = 'rgb(240, 233, 214)';
    const cap = {
      getClientRects: () => (visible ? [1] : []),
      getAttribute: () => null,
      parentElement: { getAttribute: () => null },
    };
    let readerOpen = false;
    const search = {
      closest: (selector: string) =>
        readerOpen && selector.includes('.app-view--reader-underlay') ? {} : null,
      getClientRects: () => [1],
      getAttribute: () => null,
    };
    const body = { getAttribute: () => null };
    vi.stubGlobal('window', {
      location: { hash: '#/search' },
      innerWidth: 390,
      matchMedia: () => ({ matches: false }),
    });
    vi.stubGlobal('document', {
      documentElement: { className: '', getAttribute: () => 'light' },
      body,
      querySelector: (selector: string) => (selector === '.app-shell__status-cap' ? cap : null),
      querySelectorAll: (selector: string) => (selector.includes('.search-home') ? [search] : []),
      // The artwork is pointer-events:none; the hit-test sees the light paper behind it.
      elementFromPoint: () => body,
    });
    vi.stubGlobal('getComputedStyle', (element: unknown) => ({
      backgroundColor: element === cap ? 'rgba(0, 0, 0, 0)' : paper,
      getPropertyValue: () => (element === search ? band : ''),
    }));
    expect(topEdgeColor()).toBe(band);
    // The reader leaves the search pane mounted underneath for the back-swipe preview.
    readerOpen = true;
    expect(topEdgeColor()).toBe(paper);
  });

  it.each([
    ['light', 'rgb(250, 247, 238)', true],
    ['dark', 'rgb(35, 31, 27)', false],
  ] as const)(
    'uses the fullscreen note paper over a hero in %s theme',
    (theme, paper, darkIcons) => {
      vi.useFakeTimers();
      const band = 'rgb(58, 57, 51)';
      const root = { className: '', getAttribute: () => theme };
      const hero = {
        className: 'page--hero',
        closest: () => null,
        getClientRects: () => [1],
        getAttribute: () => null,
      };
      const cap = { className: '', getClientRects: () => [1], getAttribute: () => null };
      const editor = { className: 'note-markdown-editor--fullscreen', getAttribute: () => null };
      const active = { querySelector: () => hero };
      let noteOpen = false;
      let notifyRootChanged: () => void = () => undefined;
      vi.stubGlobal('window', {
        location: { hash: '#/notes' },
        innerWidth: 390,
        innerHeight: 800,
        matchMedia: () => ({
          matches: theme === 'dark',
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }),
        setTimeout,
        clearTimeout,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      vi.stubGlobal('document', {
        documentElement: root,
        querySelector: (selector: string) => {
          if (selector.includes('.app-view.active')) return active;
          if (selector === '.note-markdown-editor--fullscreen') return noteOpen ? editor : null;
          if (selector === '.app-shell__status-cap') return cap;
          return null;
        },
        querySelectorAll: () => [hero],
      });
      vi.stubGlobal(
        'MutationObserver',
        class {
          constructor(callback: () => void) {
            notifyRootChanged = callback;
          }
          observe() {}
          disconnect() {}
        },
      );
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
        setTimeout(() => callback(0), 1),
      );
      vi.stubGlobal('cancelAnimationFrame', clearTimeout);
      vi.stubGlobal('getComputedStyle', (element: unknown) => ({
        backgroundColor: element === editor ? paper : band,
        getPropertyValue: () => band,
      }));
      const apply = vi.fn();
      const stop = watchTopEdgeContrast(apply);
      try {
        vi.advanceTimersByTime(230);
        expect(topEdgeColor()).toBe(band);
        expect(apply).toHaveBeenLastCalledWith(false, false);

        noteOpen = true;
        root.className = 'note-editor-fullscreen';
        notifyRootChanged();
        vi.advanceTimersByTime(230);
        expect(browserBarColor(true)).toBe(paper);
        // On iOS the fullscreen surface must override the underlying hero's light icon hold.
        expect(apply).toHaveBeenLastCalledWith(darkIcons, true);

        noteOpen = false;
        root.className = '';
        notifyRootChanged();
        vi.advanceTimersByTime(230);
        expect(topEdgeColor()).toBe(band);
        expect(apply).toHaveBeenLastCalledWith(false, false);
        expect(apply).toHaveBeenCalledTimes(3);
      } finally {
        stop();
      }
    },
  );

  it('does not probe layout again for an unchanged hero, but remeasures on route change', () => {
    vi.useFakeTimers();
    const listeners = new Map<string, () => void>();
    const root = { className: '', getAttribute: () => null };
    const capRects = vi.fn(() => [1]);
    const cap = { className: '', getAttribute: () => null, getClientRects: capRects };
    const hero = { className: 'page--hero' };
    const active = { querySelector: () => hero };
    const location = { hash: '#/home' };
    vi.stubGlobal('window', {
      location,
      innerWidth: 390,
      innerHeight: 800,
      matchMedia: () => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }),
      setTimeout,
      clearTimeout,
      addEventListener: (event: string, fn: () => void) => listeners.set(event, fn),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('document', {
      documentElement: root,
      querySelector: (selector: string) => {
        if (selector.includes('.app-view.active')) return active;
        if (selector === '.app-shell__status-cap') return cap;
        return null;
      },
    });
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      setTimeout(() => callback(0), 1),
    );
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    let capChanged: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          capChanged = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    let color = 'rgb(0, 0, 0)';
    const computed = vi.fn(() => ({ backgroundColor: color, getPropertyValue: () => '' }));
    vi.stubGlobal('getComputedStyle', computed);
    const apply = vi.fn();
    const stop = watchTopEdgeContrast(apply);
    vi.advanceTimersByTime(230);
    expect(apply).toHaveBeenCalledWith(false, false);
    expect(capRects).toHaveBeenCalledTimes(1);
    listeners.get('scrollend')?.();
    vi.advanceTimersByTime(230);
    expect(capRects).toHaveBeenCalledTimes(1);
    expect(computed).toHaveBeenCalledTimes(1);
    location.hash = '#/other';
    listeners.get('hashchange')?.();
    vi.advanceTimersByTime(230);
    expect(capRects).toHaveBeenCalledTimes(2);
    expect(computed).toHaveBeenCalledTimes(2);
    // Lazy page mounts can change the cap after the hashchange without another navigation.
    color = 'rgb(240, 233, 214)';
    capChanged();
    vi.advanceTimersByTime(230);
    expect(apply).toHaveBeenLastCalledWith(true, false);
    expect(capRects).toHaveBeenCalledTimes(3);
    stop();
  });
});
