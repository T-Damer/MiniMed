import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserBarColor } from '@/state/web-theme-color';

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
