import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserBarColor, watchTopEdgeContrast } from '@/state/web-theme-color';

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
    const computed = vi.fn(() => ({ backgroundColor: 'rgb(0, 0, 0)', getPropertyValue: () => '' }));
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
    stop();
  });
});
