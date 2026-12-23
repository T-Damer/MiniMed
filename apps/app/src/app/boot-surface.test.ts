import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadBootSurface() {
  vi.resetModules();
  return import('./boot-surface');
}

function installBootEnv(bridge?: { ready(): void; readyForHandOff?(): void }) {
  let mounted = true;
  const classes = new Set<string>();
  const iconClasses = new Set<string>();
  const listeners = new Map<string, Array<(event: { target: unknown }) => void>>();

  const surface = {
    remove: () => {
      mounted = false;
    },
    querySelector: (selector: string) =>
      selector === '.boot-surface__icon'
        ? { classList: { add: (c: string) => iconClasses.add(c) } }
        : null,
    classList: {
      add: (c: string) => {
        classes.add(c);
        if (c === 'boot-surface--leaving') {
          for (const listener of listeners.get('animationend') ?? []) {
            listener({ target: surface });
          }
        }
      },
    },
    addEventListener: (type: string, listener: (event: { target: unknown }) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
  };

  const fakeWindow: {
    setTimeout: (fn: () => void, ms?: number) => ReturnType<typeof setTimeout>;
    clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
    matchMedia: () => { matches: boolean };
    MiniMedBoot: typeof bridge;
    top?: unknown;
  } = {
    setTimeout: (fn: () => void, ms?: number) => globalThis.setTimeout(fn, Math.min(ms ?? 0, 5)),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id),
    matchMedia: () => ({ matches: false }),
    MiniMedBoot: bridge,
  };
  fakeWindow.top = fakeWindow;

  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'boot-surface' && mounted ? surface : null),
  });

  return {
    isMounted: () => mounted,
    classes,
    iconClasses,
  };
}

describe('revealFromBootSurface', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('removes #boot-surface before releasing the native Android splash on normal launch', async () => {
    const events: string[] = [];
    const env = installBootEnv({
      ready: () => {
        events.push(env.isMounted() ? 'ready-with-surface' : 'ready-without-surface');
      },
      readyForHandOff: () => {
        events.push('handoff');
      },
    });

    const { revealFromBootSurface } = await loadBootSurface();
    await revealFromBootSurface();

    expect(env.isMounted()).toBe(false);
    expect(events).toEqual(['ready-without-surface']);
  });

  it('uses readyForHandOff and keeps #boot-surface until onboarding handOff removes it', async () => {
    const events: string[] = [];
    const env = installBootEnv({
      ready: () => {
        events.push('ready');
      },
      readyForHandOff: () => {
        events.push(env.isMounted() ? 'handoff-with-surface' : 'handoff-without-surface');
      },
    });

    const { revealFromBootSurface } = await loadBootSurface();
    await revealFromBootSurface({
      handOff: async (removeSurface) => {
        events.push(env.isMounted() ? 'callback-has-surface' : 'missing');
        removeSurface();
        return true;
      },
    });

    expect(env.isMounted()).toBe(false);
    expect(events).toEqual(['handoff-with-surface', 'callback-has-surface']);
  });

  it('plays the web CSS exit animation when no native Android bridge is present', async () => {
    const env = installBootEnv(undefined);

    const { revealFromBootSurface } = await loadBootSurface();
    await revealFromBootSurface();

    expect(env.classes.has('boot-surface--leaving')).toBe(true);
    expect(env.iconClasses.has('boot-surface__icon--leaving')).toBe(true);
    expect(env.isMounted()).toBe(false);
  });
});
