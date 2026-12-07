import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APP_PREFERENCES_KEY,
  clearSearchScope,
  getDictationDenoiseEnabled,
  getFloatingWindowsEnabled,
  getModuleAutoUpdatesEnabled,
  getMotionSpeed,
  getRememberSearchMode,
  getSoundsEnabled,
  getSoundVolume,
  getSpecialtyProfiles,
  getSplitNavigation,
  getToolAgeFilter,
  getUsefulFeaturesHidden,
  getVibrationEnabled,
  hasSeenSpecialtyPrompt,
  loadAppPreferences,
  loadSearchScope,
  markSpecialtyPromptSeen,
  SEARCH_SCOPE_KEY,
  saveAppPreferences,
  saveSearchScope,
  setDictationDenoiseEnabled,
  setFloatingWindowsEnabled,
  setModuleAutoUpdatesEnabled,
  setMotionSpeed,
  setRecordingActivityEnabled,
  setRememberSearchMode,
  setSoundsEnabled,
  setSoundVolume,
  setSpecialtyProfiles,
  setSplitNavigation,
  setToolAgeFilter,
  setUsefulFeaturesHidden,
  setVibrationEnabled,
  subscribeAppPreferences,
} from '@/state/app-preferences';

function installLocalStorageMock(): Map<string, string> {
  const store = new Map<string, string>();
  const listeners = new Map<string, Set<EventListener>>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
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
  return store;
}

describe('app-preferences', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installLocalStorageMock();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads defaults when storage is empty', () => {
    expect(loadAppPreferences()).toEqual({
      splitNavigation: false,
      vibrationEnabled: false,
      rememberSearchMode: false,
      soundVolume: 0.2,
      bookReadingMode: false,
      floatingWindowsEnabled: false,
      clinicalTabsEnabled: false,
      experimentalModulesEnabled: true,
      moduleAutoUpdatesEnabled: true,
      motionSpeed: 'normal',
      usefulFeaturesHidden: false,
      toolAgeFilter: 'all',
      readerChromePinned: false,
      specialtyProfiles: [],
      specialtyPromptSeen: false,
      dictationDenoiseEnabled: false,
      restoreLastPage: true,
      showPageRestoreNotice: true,
      notificationsEnabled: true,
      recordingActivityEnabled: true,
    });
  });

  it('clamps sound volume and normalizes booleans on read', () => {
    window.localStorage.setItem(
      APP_PREFERENCES_KEY,
      JSON.stringify({
        vibrationEnabled: 'yes',
        rememberSearchMode: false,
        soundVolume: 2,
        experimentalModulesEnabled: 'yes',
        motionSpeed: 'warp',
      }),
    );
    expect(loadAppPreferences()).toEqual({
      splitNavigation: false,
      vibrationEnabled: false,
      rememberSearchMode: false,
      soundVolume: 1,
      bookReadingMode: false,
      floatingWindowsEnabled: false,
      clinicalTabsEnabled: false,
      experimentalModulesEnabled: true,
      moduleAutoUpdatesEnabled: true,
      motionSpeed: 'normal',
      usefulFeaturesHidden: false,
      toolAgeFilter: 'all',
      readerChromePinned: false,
      specialtyProfiles: [],
      specialtyPromptSeen: false,
      dictationDenoiseEnabled: false,
      restoreLastPage: true,
      showPageRestoreNotice: true,
      notificationsEnabled: true,
      recordingActivityEnabled: true,
    });
  });

  it('saves the recording indicator opt-out', () => {
    setRecordingActivityEnabled(false);
    expect(loadAppPreferences().recordingActivityEnabled).toBe(false);
    setRecordingActivityEnabled(true);
    expect(loadAppPreferences().recordingActivityEnabled).toBe(true);
  });

  it('stores whether the useful-features block on the search home is closed', () => {
    expect(getUsefulFeaturesHidden()).toBe(false);
    setUsefulFeaturesHidden(true);
    expect(getUsefulFeaturesHidden()).toBe(true);
    setUsefulFeaturesHidden(false);
    expect(loadAppPreferences().usefulFeaturesHidden).toBe(false);
  });

  it('remembers the «Дети / Взрослые / Все» choice and ignores unknown values', () => {
    expect(getToolAgeFilter()).toBe('all');
    setToolAgeFilter('children');
    expect(getToolAgeFilter()).toBe('children');
    setToolAgeFilter('adults');
    expect(loadAppPreferences().toolAgeFilter).toBe('adults');
    window.localStorage.setItem(APP_PREFERENCES_KEY, JSON.stringify({ toolAgeFilter: 'teens' }));
    expect(getToolAgeFilter()).toBe('all');
  });

  it('stores the animation speed', () => {
    setMotionSpeed('off');
    expect(getMotionSpeed()).toBe('off');
    expect(loadAppPreferences().motionSpeed).toBe('off');
  });

  it('persists specialty profiles and tracks whether the specialty prompt was seen', () => {
    expect(getSpecialtyProfiles()).toEqual([]);
    expect(hasSeenSpecialtyPrompt()).toBe(false);
    setSpecialtyProfiles([
      'minimed.clinical.cardiology-vascular.ru',
      'unknown.specialty',
      'minimed.clinical.cardiology-vascular.ru',
    ]);
    expect(getSpecialtyProfiles()).toEqual(['minimed.clinical.cardiology-vascular.ru']);
    expect(hasSeenSpecialtyPrompt()).toBe(true);
    setSpecialtyProfiles([]);
    expect(getSpecialtyProfiles()).toEqual([]);
    expect(hasSeenSpecialtyPrompt()).toBe(true);
    window.localStorage.removeItem(APP_PREFERENCES_KEY);
    expect(hasSeenSpecialtyPrompt()).toBe(false);
    markSpecialtyPromptSeen();
    expect(hasSeenSpecialtyPrompt()).toBe(true);
  });

  it('preserves the previous auto-update pause and broadcasts changes from settings', () => {
    window.localStorage.setItem('minimed.module-auto-updates-paused.v1', 'true');
    expect(getModuleAutoUpdatesEnabled()).toBe(false);
    setSoundVolume(0.5);
    expect(getModuleAutoUpdatesEnabled()).toBe(false);
    const listener = vi.fn();
    const unsubscribe = subscribeAppPreferences(listener);
    setModuleAutoUpdatesEnabled(true);
    expect(getModuleAutoUpdatesEnabled()).toBe(true);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ moduleAutoUpdatesEnabled: true }),
    );
    unsubscribe();
  });

  it('keeps vibration off until the user turns it on themselves (owner 2026-11-03)', () => {
    window.localStorage.setItem(APP_PREFERENCES_KEY, JSON.stringify({ vibrationEnabled: true }));
    expect(getVibrationEnabled()).toBe(false);
    setVibrationEnabled(true);
    expect(getVibrationEnabled()).toBe(true);
    expect(loadAppPreferences().vibrationChosen).toBe(true);
  });

  it('dispatches change events and updates getters', () => {
    const listener = vi.fn();
    subscribeAppPreferences(listener);
    setVibrationEnabled(false);
    expect(getVibrationEnabled()).toBe(false);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ vibrationEnabled: false }));
    setSplitNavigation(true);
    expect(getSplitNavigation()).toBe(true);
    expect(loadAppPreferences().vibrationEnabled).toBe(false);
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ splitNavigation: true }));
  });

  it('turns sounds off to zero and back on to the chosen or default volume', () => {
    setSoundVolume(0.6);
    setSoundsEnabled(true);
    expect(getSoundVolume()).toBe(0.6);
    setSoundsEnabled(false);
    expect(getSoundsEnabled()).toBe(false);
    expect(getSoundVolume()).toBe(0);
    setSoundsEnabled(true);
    expect(getSoundsEnabled()).toBe(true);
    expect(getSoundVolume()).toBe(0.2);
  });

  it('persists search scope only when remember mode is enabled', () => {
    setRememberSearchMode(true);
    saveSearchScope('medications');
    expect(loadSearchScope()).toBe('medications');
    setRememberSearchMode(false);
    expect(window.localStorage.getItem(SEARCH_SCOPE_KEY)).toBeNull();
    saveSearchScope('legal');
    expect(window.localStorage.getItem(SEARCH_SCOPE_KEY)).toBeNull();
  });

  it('clears stored scope explicitly', () => {
    setRememberSearchMode(true);
    saveSearchScope('all');
    clearSearchScope();
    expect(loadSearchScope()).toBeNull();
  });

  it('accepts the personal search scope', () => {
    setRememberSearchMode(true);
    saveSearchScope('personal');
    expect(loadSearchScope()).toBe('personal');
  });

  it('remembers the МКБ-11 section and drops a stored scope it does not know', () => {
    setRememberSearchMode(true);
    saveSearchScope('icd11');
    expect(loadSearchScope()).toBe('icd11');
    window.localStorage.setItem(SEARCH_SCOPE_KEY, 'icd12');
    expect(loadSearchScope()).toBeNull();
  });

  it('updates sound volume through the setter', () => {
    setSoundVolume(0.45);
    expect(getSoundVolume()).toBe(0.45);
    saveAppPreferences({ ...loadAppPreferences(), soundVolume: -1 });
    expect(getSoundVolume()).toBe(0);
  });

  it('persists the floating-window preference', () => {
    expect(getFloatingWindowsEnabled()).toBe(false);
    setFloatingWindowsEnabled(true);
    expect(getFloatingWindowsEnabled()).toBe(true);
    setFloatingWindowsEnabled(false);
    expect(getFloatingWindowsEnabled()).toBe(false);
  });

  it('reads remember search mode from storage', () => {
    expect(getRememberSearchMode()).toBe(false);
    setRememberSearchMode(true);
    expect(getRememberSearchMode()).toBe(true);
  });

  it('persists the single-speaker dictation denoising preference', () => {
    expect(getDictationDenoiseEnabled()).toBe(false);
    setDictationDenoiseEnabled(true);
    expect(getDictationDenoiseEnabled()).toBe(true);
    expect(loadAppPreferences().dictationDenoiseEnabled).toBe(true);
    setDictationDenoiseEnabled(false);
    expect(getDictationDenoiseEnabled()).toBe(false);
  });
});
