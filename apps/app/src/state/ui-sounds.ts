import { type CueName, createUISFX, type UISFXPlayer } from 'uisfx';

import { backgroundManager } from '@/managers/background-manager';
import {
  getSoundVolume,
  loadAppPreferences,
  subscribeAppPreferences,
} from '@/state/app-preferences';

/** The same control does not replay its hover cue within this window (layout jitter, edge flutter). */
export const HOVER_REPLAY_MS = 400;

/**
 * Suspend the WebAudio context after brief silence so Android's AudioOutputDevice thread and
 * AudioFlinger AudioMix wakelock never stay active on idle screens or after backgrounding.
 */
export const AUDIO_IDLE_SUSPEND_MS = 4_000;

const FINE_HOVER_QUERY = '(hover: hover) and (pointer: fine)';

const CUE_GAIN: Partial<Record<CueName, number>> = {
  press: 1.35,
  forward: 1.35,
  select: 1.25,
  open: 1.2,
  back: 0.85,
};

/**
 * Cues most taps play. The first play of the player builds the AudioContext (opening the audio
 * device, ~200 ms of main thread) and renders each cue's buffer, so it is done once in idle time
 * instead of inside the first tap on a button.
 */
/** Runs `task` when the browser is idle (or soon, where idle callbacks are missing). */
function whenIdle(task: () => void): void {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function')
    window.requestIdleCallback(task, { timeout: 2000 });
  else setTimeout(task, 50);
}

function resolveAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as Window & { readonly webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export const WARM_UP_CUES: readonly CueName[] = [
  'hover',
  'press',
  'select',
  'forward',
  'back',
  'open',
  'close',
  'swipe',
  'toggle-on',
  'toggle-off',
  'start',
  'delete',
  'check',
];

export class UiSoundController {
  private player: UISFXPlayer;
  private readonly injectedPlayer: boolean;
  private audioContext: AudioContext | undefined;
  private idleSuspendTimer: ReturnType<typeof setTimeout> | undefined;
  private stopBackgroundWatch: (() => void) | undefined;
  private unlocked = false;
  private preferencesSubscribed = false;
  private warmedUp = false;
  private hoverTarget: Element | null = null;
  private readonly hoverPlayedAt = new WeakMap<Element, number>();

  constructor(player?: UISFXPlayer) {
    const preferences = loadAppPreferences();
    this.injectedPlayer = player !== undefined;
    this.player =
      player ??
      createUISFX({
        pack: 'zen',
        volume: preferences.soundVolume,
        enabled: preferences.soundVolume > 0,
      });
    this.applyVolume(preferences.soundVolume);
  }

  ensurePreferences(): void {
    if (this.preferencesSubscribed) return;
    this.preferencesSubscribed = true;
    subscribeAppPreferences((preferences) => {
      this.applyVolume(preferences.soundVolume);
    });
    this.ensureLifecycleWatch();
  }

  /**
   * Builds the audio context and the common cues ahead of the first tap, one cue per idle slot:
   * synthesising them all at once held the main thread for ~0.2 s at phone speed. Safe to call twice.
   * Buffers are synthesized while the context stays suspended so idle startup never holds AudioMix.
   */
  warmUp(): void {
    if (this.warmedUp || getSoundVolume() <= 0) return;
    this.warmedUp = true;
    this.ensureManagedAudioContext(false);
    const pending = [...WARM_UP_CUES];
    const next = (): void => {
      const cue = pending.shift();
      if (!cue || !this.warmedUp) return;
      void this.player.preload([cue]).then(() => {
        if (!this.unlocked) this.suspendIfRunning();
        whenIdle(next);
      });
    };
    next();
  }

  /** True once the AudioContext has been unlocked or pre-warmed (plays without blocking the tap). */
  isReady(): boolean {
    return this.unlocked || this.warmedUp;
  }

  unlock(): void {
    if (this.unlocked) return;
    if (getSoundVolume() <= 0 || !backgroundManager.visible()) return;
    this.unlocked = true;
    this.ensureLifecycleWatch();
    this.ensureManagedAudioContext(true);
    void this.player.unlock();
    this.scheduleIdleSuspend();
  }

  play(cue: CueName): void {
    this.ensurePreferences();
    const master = getSoundVolume();
    if (master <= 0 || !backgroundManager.visible()) return;
    this.ensureManagedAudioContext(true);
    this.unlock();
    const gain = CUE_GAIN[cue] ?? 1;
    void this.player.play(cue, { volume: master * gain });
    this.scheduleIdleSuspend();
  }

  hover(target: Element, pointerType?: string, cue: CueName = 'hover'): void {
    if (pointerType === 'touch') return;
    if (!this.allowsHover()) return;
    if (this.hoverTarget === target) return;
    this.hoverTarget = target;
    const now = performance.now();
    const previous = this.hoverPlayedAt.get(target);
    if (previous !== undefined && now - previous < HOVER_REPLAY_MS) return;
    this.hoverPlayedAt.set(target, now);
    this.play(cue);
  }

  clearHover(target?: Element | null): void {
    if (!target || this.hoverTarget === target) this.hoverTarget = null;
  }

  setVolume(volume: number): void {
    this.applyVolume(volume);
  }

  /** Suspends the managed WebAudio context immediately to release hardware audio & AudioMix. */
  suspendAudio(): void {
    this.clearIdleSuspendTimer();
    this.player.stopAll();
    this.suspendIfRunning();
  }

  reset(): void {
    this.clearIdleSuspendTimer();
    this.stopBackgroundWatch?.();
    this.stopBackgroundWatch = undefined;
    if (this.audioContext) {
      void this.audioContext.close().catch(() => console.warn('AudioContext close failed'));
      this.audioContext = undefined;
    }
    this.unlocked = false;
    this.warmedUp = false;
    this.preferencesSubscribed = false;
    this.hoverTarget = null;
    this.applyVolume(loadAppPreferences().soundVolume);
  }

  private ensureLifecycleWatch(): void {
    if (this.stopBackgroundWatch) return;
    const stopBg = backgroundManager.subscribe((visible) => {
      if (!visible) this.suspendAudio();
    });
    const onPageHide = (): void => {
      this.suspendAudio();
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', onPageHide);
    }
    this.stopBackgroundWatch = () => {
      stopBg();
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', onPageHide);
      }
    };
  }

  private ensureManagedAudioContext(allowRunning: boolean): void {
    if (this.injectedPlayer || this.audioContext) return;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return;
    try {
      const context = new Ctor({ latencyHint: 'interactive' });
      this.audioContext = context;
      if (!allowRunning) this.suspendIfRunning();
      const volume = getSoundVolume();
      this.player = createUISFX({
        pack: 'zen',
        volume,
        enabled: volume > 0,
        context,
      });
    } catch {
      console.warn('AudioContext unavailable, using default player');
    }
  }

  private suspendIfRunning(): void {
    const context = this.audioContext;
    if (!context || context.state !== 'running') return;
    void context.suspend().catch(() => console.warn('AudioContext suspend failed'));
  }

  private clearIdleSuspendTimer(): void {
    if (this.idleSuspendTimer !== undefined) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = undefined;
    }
  }

  private scheduleIdleSuspend(): void {
    if (!this.audioContext) return;
    this.clearIdleSuspendTimer();
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = undefined;
      this.suspendIfRunning();
    }, AUDIO_IDLE_SUSPEND_MS);
  }

  private allowsHover(): boolean {
    return typeof window.matchMedia === 'function' && window.matchMedia(FINE_HOVER_QUERY).matches;
  }

  private applyVolume(volume: number): void {
    this.player.setVolume(volume);
    if (volume <= 0) {
      this.player.setEnabled(false);
      this.suspendAudio();
      this.hoverTarget = null;
      return;
    }
    this.player.setEnabled(true);
  }
}

export const uiSounds = new UiSoundController();

export function resetUiSoundsForTests(): void {
  uiSounds.reset();
}
