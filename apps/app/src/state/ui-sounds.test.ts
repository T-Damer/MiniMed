import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockPlayer = {
  unlock: vi.fn(async () => true),
  play: vi.fn(() => ({ stop: vi.fn(), ended: Promise.resolve() })),
  preload: vi.fn(async () => undefined),
  setPack: vi.fn(),
  getPack: vi.fn(() => 'zen'),
  setVolume: vi.fn(),
  getVolume: vi.fn(() => 0.2),
  setEnabled: vi.fn(),
  isEnabled: vi.fn(() => true),
  stopAll: vi.fn(),
  destroy: vi.fn(async () => undefined),
};

vi.mock('uisfx', () => ({
  createUISFX: vi.fn(() => mockPlayer),
}));

function installLocalStorageMock(finePointer = true): void {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    matchMedia: (query: string) => ({
      matches: finePointer && query.includes('hover: hover') && query.includes('pointer: fine'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
    dispatchEvent: (event: Event) => {
      for (const listener of listeners.get(event.type) ?? []) {
        listener(event);
      }
      return true;
    },
    addEventListener: (type: string, listener: EventListener) => {
      const bucket = listeners.get(type) ?? new Set<EventListener>();
      bucket.add(listener);
      listeners.set(type, bucket);
    },
    removeEventListener: (type: string, listener: EventListener) => {
      listeners.get(type)?.delete(listener);
    },
  });
}

describe('UiSoundController', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.clearAllMocks();
    installLocalStorageMock();
    const { resetUiSoundsForTests } = await import('@/state/ui-sounds');
    resetUiSoundsForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates the zen player with default volume', async () => {
    const { createUISFX } = await import('uisfx');
    await import('@/state/ui-sounds');
    expect(createUISFX).toHaveBeenCalledWith({
      pack: 'zen',
      volume: 0.2,
      enabled: true,
    });
  });

  it('disables and stops playback at volume zero', async () => {
    const { setSoundVolume } = await import('@/state/app-preferences');
    const { uiSounds } = await import('@/state/ui-sounds');
    uiSounds.ensurePreferences();
    mockPlayer.setEnabled.mockClear();
    setSoundVolume(0);
    uiSounds.play('press');
    expect(mockPlayer.setEnabled).toHaveBeenCalledWith(false);
    expect(mockPlayer.stopAll).toHaveBeenCalled();
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it('unlocks and renders only the requested cue after the first play', async () => {
    const { uiSounds } = await import('@/state/ui-sounds');
    uiSounds.play('select');
    expect(mockPlayer.unlock).toHaveBeenCalled();
    await Promise.resolve();
    expect(mockPlayer.play).toHaveBeenCalledWith('select', { volume: 0.2 * 1.25 });
    expect(mockPlayer.preload).not.toHaveBeenCalled();
  });

  it('builds the audio context and the common cues once, ahead of the first tap', async () => {
    const { uiSounds, WARM_UP_CUES } = await import('@/state/ui-sounds');
    vi.useFakeTimers();
    uiSounds.warmUp();
    uiSounds.warmUp();
    // One cue per idle slot, each only once.
    for (let step = 0; step < WARM_UP_CUES.length + 2; step += 1) await vi.runAllTimersAsync();
    vi.useRealTimers();
    expect(
      (mockPlayer.preload.mock.calls as unknown as [readonly string[]][]).map(([cues]) => cues),
    ).toEqual(WARM_UP_CUES.map((cue) => [cue]));
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it('plays hover once per control on a fine pointer', async () => {
    const { uiSounds } = await import('@/state/ui-sounds');
    const button = { id: 'save' } as unknown as Element;
    uiSounds.hover(button, 'mouse');
    uiSounds.hover(button, 'mouse');
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
    expect(mockPlayer.play).toHaveBeenCalledWith('hover', { volume: 0.2 });
  });

  it('plays hover once while the pointer flutters along a control edge', async () => {
    const { uiSounds } = await import('@/state/ui-sounds');
    const button = { id: 'edge' } as unknown as Element;
    // Pointer moves along the edge: over, out, over, out... as the box jitters under the cursor.
    for (let move = 0; move < 20; move += 1) {
      uiSounds.hover(button, 'mouse');
      uiSounds.clearHover(button);
    }
    expect(mockPlayer.play).toHaveBeenCalledTimes(1);
  });

  it('plays hover again for a real re-entry after the replay window', async () => {
    const { uiSounds, HOVER_REPLAY_MS } = await import('@/state/ui-sounds');
    const button = { id: 'again' } as unknown as Element;
    const now = vi.spyOn(performance, 'now');
    now.mockReturnValue(1_000);
    uiSounds.hover(button, 'mouse');
    uiSounds.clearHover(button);
    now.mockReturnValue(1_000 + HOVER_REPLAY_MS + 1);
    uiSounds.hover(button, 'mouse');
    expect(mockPlayer.play).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('applies per-cue gain relative to master volume', async () => {
    const { uiSounds } = await import('@/state/ui-sounds');
    uiSounds.play('press');
    uiSounds.play('back');
    expect(mockPlayer.play).toHaveBeenCalledWith('press', { volume: 0.2 * 1.35 });
    expect(mockPlayer.play).toHaveBeenCalledWith('back', { volume: 0.2 * 0.85 });
  });

  it('skips hover for touch pointers', async () => {
    const { uiSounds } = await import('@/state/ui-sounds');
    uiSounds.hover({} as Element, 'touch');
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it('skips hover when the device has no fine pointer', async () => {
    vi.resetModules();
    vi.clearAllMocks();
    installLocalStorageMock(false);
    const { uiSounds } = await import('@/state/ui-sounds');
    uiSounds.hover({} as Element, 'mouse');
    expect(mockPlayer.play).not.toHaveBeenCalled();
  });

  it('suspends a managed AudioContext after idle silence and immediately on suspendAudio()', async () => {
    vi.resetModules();
    vi.clearAllMocks();
    installLocalStorageMock();
    const suspend = vi.fn(async () => {
      fakeContext.state = 'suspended';
    });
    const close = vi.fn(async () => {
      fakeContext.state = 'closed';
    });
    const fakeContext = {
      state: 'running' as AudioContextState,
      suspend,
      close,
    };
    const FakeAudioContext = vi.fn(function FakeAudioContextImpl() {
      return fakeContext;
    });
    Object.assign(window, { AudioContext: FakeAudioContext });

    const { AUDIO_IDLE_SUSPEND_MS, uiSounds } = await import('@/state/ui-sounds');
    vi.useFakeTimers();
    uiSounds.play('press');
    expect(FakeAudioContext).toHaveBeenCalledTimes(1);
    expect(suspend).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(AUDIO_IDLE_SUSPEND_MS + 10);
    expect(suspend).toHaveBeenCalledTimes(1);

    fakeContext.state = 'running';
    uiSounds.suspendAudio();
    expect(suspend).toHaveBeenCalledTimes(2);
    expect(mockPlayer.stopAll).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
