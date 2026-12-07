import { isSearchScope, type SearchScope } from '@/features/search/search-scopes';
import {
  DEFAULT_TOOL_AGE_FILTER,
  isToolAgeFilter,
  type ToolAgeFilter,
} from '@/features/tools/tool-age-filter';
import { normalizeSpecialtyProfiles } from '@/state/specialty-profiles';

/** AnimationManager speeds (Settings → Анимации); rates live in `src/state/motion.ts`. */
export type MotionSpeed = 'off' | 'fast' | 'normal' | 'slow';

export const MOTION_SPEEDS: readonly MotionSpeed[] = ['off', 'fast', 'normal', 'slow'];

export function isMotionSpeed(value: unknown): value is MotionSpeed {
  return typeof value === 'string' && (MOTION_SPEEDS as readonly string[]).includes(value);
}

export interface AppPreferences {
  readonly devLocalModuleArtifacts?: boolean;
  readonly splitNavigation: boolean;
  readonly vibrationEnabled: boolean;
  /**
   * The user turned «Вибрация» on or off themselves. Vibration is off by default (owner
   * 2026-11-03); a `true` saved before without this mark was only the old default, so it reads off.
   */
  readonly vibrationChosen?: boolean;
  readonly rememberSearchMode: boolean;
  readonly restoreLastPage: boolean;
  readonly notificationsEnabled: boolean;
  readonly recordingActivityEnabled: boolean;
  readonly showPageRestoreNotice: boolean;
  readonly soundVolume: number;
  readonly bookReadingMode: boolean;
  readonly floatingWindowsEnabled: boolean;
  /** Opt-in Clinical Tabs: keep multiple documents/searches open with swipe & tab bar (Wave 2.1). */
  readonly clinicalTabsEnabled: boolean;
  readonly experimentalModulesEnabled: boolean;
  readonly moduleAutoUpdatesEnabled: boolean;
  /** AnimationManager speed for every transition in the app. */
  readonly motionSpeed: MotionSpeed;
  /** «Полезные функции» on the search home were closed by the user; a link there brings them back. */
  readonly usefulFeaturesHidden: boolean;
  /** «Дети / Взрослые / Все» in every list of calculators, questionnaires and tools. */
  readonly toolAgeFilter: ToolAgeFilter;
  /** The reader's top bar stays in place while reading instead of sliding away (reader «⋯»). */
  readonly readerChromePinned: boolean;
  /** Selected clinical specialty profile ids (multi-select) used to personalize search, home, and tools. */
  readonly specialtyProfiles: readonly string[];
  /** True once the user explicitly confirmed or dismissed the one-time specialty selection prompt. */
  readonly specialtyPromptSeen: boolean;
  /** Opt-in Fast-DPDFNet single-speaker noise suppression for personal voice dictation. */
  readonly dictationDenoiseEnabled: boolean;
}

export const APP_PREFERENCES_KEY = 'minimed.app-preferences.v1';
export const SEARCH_SCOPE_KEY = 'minimed.search-scope.v1';
export const APP_PREFERENCES_EVENT = 'minimed:app-preferences';

/** The volume a plain «Звуки» switch turns on to (the settings slider sets finer values). */
export const DEFAULT_SOUND_VOLUME = 0.2;

const DEFAULT_PREFERENCES: AppPreferences = {
  splitNavigation: false,
  vibrationEnabled: false,
  rememberSearchMode: false,
  restoreLastPage: true,
  notificationsEnabled: true,
  recordingActivityEnabled: true,
  showPageRestoreNotice: true,
  soundVolume: DEFAULT_SOUND_VOLUME,
  bookReadingMode: false,
  floatingWindowsEnabled: false,
  clinicalTabsEnabled: false,
  experimentalModulesEnabled: true,
  moduleAutoUpdatesEnabled: true,
  motionSpeed: 'normal',
  usefulFeaturesHidden: false,
  toolAgeFilter: DEFAULT_TOOL_AGE_FILTER,
  readerChromePinned: false,
  specialtyProfiles: [],
  specialtyPromptSeen: false,
  dictationDenoiseEnabled: false,
};

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PREFERENCES.soundVolume;
  return Math.max(0, Math.min(1, value));
}

function normalizePreferences(value: unknown): AppPreferences {
  if (!value || typeof value !== 'object') return DEFAULT_PREFERENCES;
  const candidate = value as {
    readonly devLocalModuleArtifacts?: unknown;
    readonly splitNavigation?: unknown;
    readonly vibrationEnabled?: unknown;
    readonly vibrationChosen?: unknown;
    readonly rememberSearchMode?: unknown;
    readonly restoreLastPage?: unknown;
    readonly notificationsEnabled?: unknown;
    readonly recordingActivityEnabled?: unknown;
    readonly showPageRestoreNotice?: unknown;
    readonly soundVolume?: unknown;
    readonly bookReadingMode?: unknown;
    readonly floatingWindowsEnabled?: unknown;
    readonly clinicalTabsEnabled?: unknown;
    readonly experimentalModulesEnabled?: unknown;
    readonly moduleAutoUpdatesEnabled?: unknown;
    readonly motionSpeed?: unknown;
    readonly usefulFeaturesHidden?: unknown;
    readonly toolAgeFilter?: unknown;
    readonly readerChromePinned?: unknown;
    readonly specialtyProfiles?: unknown;
    readonly specialtyPromptSeen?: unknown;
    readonly dictationDenoiseEnabled?: unknown;
  };
  return {
    ...(typeof candidate.devLocalModuleArtifacts === 'boolean'
      ? { devLocalModuleArtifacts: candidate.devLocalModuleArtifacts }
      : {}),
    splitNavigation:
      typeof candidate.splitNavigation === 'boolean'
        ? candidate.splitNavigation
        : DEFAULT_PREFERENCES.splitNavigation,
    moduleAutoUpdatesEnabled:
      typeof candidate.moduleAutoUpdatesEnabled === 'boolean'
        ? candidate.moduleAutoUpdatesEnabled
        : DEFAULT_PREFERENCES.moduleAutoUpdatesEnabled,
    vibrationEnabled:
      candidate.vibrationChosen === true && typeof candidate.vibrationEnabled === 'boolean'
        ? candidate.vibrationEnabled
        : DEFAULT_PREFERENCES.vibrationEnabled,
    ...(candidate.vibrationChosen === true ? { vibrationChosen: true } : {}),
    rememberSearchMode:
      typeof candidate.rememberSearchMode === 'boolean'
        ? candidate.rememberSearchMode
        : DEFAULT_PREFERENCES.rememberSearchMode,
    restoreLastPage: candidate.restoreLastPage !== false,
    notificationsEnabled: candidate.notificationsEnabled !== false,
    recordingActivityEnabled: candidate.recordingActivityEnabled !== false,
    showPageRestoreNotice: candidate.showPageRestoreNotice !== false,
    soundVolume: clampVolume(
      typeof candidate.soundVolume === 'number'
        ? candidate.soundVolume
        : DEFAULT_PREFERENCES.soundVolume,
    ),
    bookReadingMode:
      typeof candidate.bookReadingMode === 'boolean'
        ? candidate.bookReadingMode
        : DEFAULT_PREFERENCES.bookReadingMode,
    floatingWindowsEnabled:
      typeof candidate.floatingWindowsEnabled === 'boolean'
        ? candidate.floatingWindowsEnabled
        : DEFAULT_PREFERENCES.floatingWindowsEnabled,
    clinicalTabsEnabled:
      typeof candidate.clinicalTabsEnabled === 'boolean'
        ? candidate.clinicalTabsEnabled
        : DEFAULT_PREFERENCES.clinicalTabsEnabled,
    experimentalModulesEnabled:
      typeof candidate.experimentalModulesEnabled === 'boolean'
        ? candidate.experimentalModulesEnabled
        : DEFAULT_PREFERENCES.experimentalModulesEnabled,
    motionSpeed: isMotionSpeed(candidate.motionSpeed)
      ? candidate.motionSpeed
      : DEFAULT_PREFERENCES.motionSpeed,
    usefulFeaturesHidden:
      typeof candidate.usefulFeaturesHidden === 'boolean'
        ? candidate.usefulFeaturesHidden
        : DEFAULT_PREFERENCES.usefulFeaturesHidden,
    toolAgeFilter: isToolAgeFilter(candidate.toolAgeFilter)
      ? candidate.toolAgeFilter
      : DEFAULT_PREFERENCES.toolAgeFilter,
    readerChromePinned:
      typeof candidate.readerChromePinned === 'boolean'
        ? candidate.readerChromePinned
        : DEFAULT_PREFERENCES.readerChromePinned,
    specialtyProfiles: normalizeSpecialtyProfiles(candidate.specialtyProfiles),
    specialtyPromptSeen:
      typeof candidate.specialtyPromptSeen === 'boolean'
        ? candidate.specialtyPromptSeen
        : DEFAULT_PREFERENCES.specialtyPromptSeen,
    dictationDenoiseEnabled:
      typeof candidate.dictationDenoiseEnabled === 'boolean'
        ? candidate.dictationDenoiseEnabled
        : DEFAULT_PREFERENCES.dictationDenoiseEnabled,
  };
}

function dispatchPreferencesChanged(preferences: AppPreferences): void {
  window.dispatchEvent(
    new CustomEvent<AppPreferences>(APP_PREFERENCES_EVENT, { detail: preferences }),
  );
}

function persist(preferences: AppPreferences): AppPreferences {
  window.localStorage.setItem(APP_PREFERENCES_KEY, JSON.stringify(preferences));
  dispatchPreferencesChanged(preferences);
  return preferences;
}

/**
 * The last read, keyed by the stored strings: hot paths (a release check per catalog module, per
 * document of the home catalog) read the preferences thousands of times, and parsing them each time
 * cost about a quarter of a second at phone speed. A changed string is read afresh.
 */
let lastRead:
  | { readonly raw: string | null; readonly legacy: string | null; readonly value: AppPreferences }
  | undefined;

export function loadAppPreferences(): AppPreferences {
  try {
    const raw = window.localStorage.getItem(APP_PREFERENCES_KEY);
    const legacy = window.localStorage.getItem('minimed.module-auto-updates-paused.v1');
    if (lastRead && lastRead.raw === raw && lastRead.legacy === legacy) return lastRead.value;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const preferences = normalizePreferences(parsed);
    const value =
      parsed && typeof parsed === 'object' && 'moduleAutoUpdatesEnabled' in parsed
        ? preferences
        : { ...preferences, moduleAutoUpdatesEnabled: legacy !== 'true' };
    lastRead = { raw, legacy, value };
    return value;
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function saveAppPreferences(preferences: AppPreferences): AppPreferences {
  return persist(normalizePreferences(preferences));
}

export function setReaderChromePinned(pinned: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), readerChromePinned: pinned });
}

export function setNotificationsEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), notificationsEnabled: enabled });
}

export function getRecordingActivityEnabled(): boolean {
  const preferences = loadAppPreferences();
  return preferences.notificationsEnabled && preferences.recordingActivityEnabled;
}

export function setRecordingActivityEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), recordingActivityEnabled: enabled });
}

export function setRestoreLastPage(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), restoreLastPage: enabled });
}

export function setShowPageRestoreNotice(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), showPageRestoreNotice: enabled });
}

export function getModuleAutoUpdatesEnabled(): boolean {
  return loadAppPreferences().moduleAutoUpdatesEnabled;
}

export function setModuleAutoUpdatesEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), moduleAutoUpdatesEnabled: enabled });
}

export function getVibrationEnabled(): boolean {
  return loadAppPreferences().vibrationEnabled;
}

export function setVibrationEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({
    ...loadAppPreferences(),
    vibrationEnabled: enabled,
    vibrationChosen: true,
  });
}

export function getRememberSearchMode(): boolean {
  return loadAppPreferences().rememberSearchMode;
}

export function setRememberSearchMode(enabled: boolean): AppPreferences {
  const current = loadAppPreferences();
  if (!enabled) clearSearchScope();
  return saveAppPreferences({ ...current, rememberSearchMode: enabled });
}

export function getSoundVolume(): number {
  return loadAppPreferences().soundVolume;
}

export function setSoundVolume(volume: number): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), soundVolume: clampVolume(volume) });
}

export function getSoundsEnabled(): boolean {
  return getSoundVolume() > 0;
}

/** On/off for surfaces without a slider: on keeps a volume already chosen, else the default. */
export function setSoundsEnabled(enabled: boolean): AppPreferences {
  if (!enabled) return setSoundVolume(0);
  return getSoundVolume() > 0 ? loadAppPreferences() : setSoundVolume(DEFAULT_SOUND_VOLUME);
}

export function getBookReadingMode(): boolean {
  return loadAppPreferences().bookReadingMode;
}

export function setBookReadingMode(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), bookReadingMode: enabled });
}

export function getFloatingWindowsEnabled(): boolean {
  return loadAppPreferences().floatingWindowsEnabled;
}

export function setFloatingWindowsEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), floatingWindowsEnabled: enabled });
}

export function getClinicalTabsEnabled(): boolean {
  return loadAppPreferences().clinicalTabsEnabled;
}

export function setClinicalTabsEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), clinicalTabsEnabled: enabled });
}

export function getMotionSpeed(): MotionSpeed {
  return loadAppPreferences().motionSpeed;
}

export function setMotionSpeed(speed: MotionSpeed): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), motionSpeed: speed });
}

export function getExperimentalModulesEnabled(): boolean {
  return loadAppPreferences().experimentalModulesEnabled;
}

export function setExperimentalModulesEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), experimentalModulesEnabled: enabled });
}

export function getUsefulFeaturesHidden(): boolean {
  return loadAppPreferences().usefulFeaturesHidden;
}

export function setUsefulFeaturesHidden(hidden: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), usefulFeaturesHidden: hidden });
}

export function getToolAgeFilter(): ToolAgeFilter {
  return loadAppPreferences().toolAgeFilter;
}

export function setToolAgeFilter(filter: ToolAgeFilter): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), toolAgeFilter: filter });
}

export function subscribeAppPreferences(
  listener: (preferences: AppPreferences) => void,
): () => void {
  const handleChange = (event: Event): void => {
    const detail = (event as CustomEvent<AppPreferences>).detail;
    listener(detail ?? loadAppPreferences());
  };
  window.addEventListener(APP_PREFERENCES_EVENT, handleChange);
  return () => window.removeEventListener(APP_PREFERENCES_EVENT, handleChange);
}

export function loadSearchScope(): SearchScope | null {
  try {
    const raw = window.localStorage.getItem(SEARCH_SCOPE_KEY);
    if (!raw || !isSearchScope(raw)) return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveSearchScope(scope: SearchScope): void {
  if (!getRememberSearchMode()) return;
  window.localStorage.setItem(SEARCH_SCOPE_KEY, scope);
}

export function clearSearchScope(): void {
  window.localStorage.removeItem(SEARCH_SCOPE_KEY);
}

export function getSplitNavigation(): boolean {
  return loadAppPreferences().splitNavigation;
}

export function setSplitNavigation(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), splitNavigation: enabled });
}

export function getSpecialtyProfiles(): readonly string[] {
  return loadAppPreferences().specialtyProfiles;
}

export function setSpecialtyProfiles(profileIds: readonly string[]): AppPreferences {
  const normalized = normalizeSpecialtyProfiles(profileIds);
  return saveAppPreferences({
    ...loadAppPreferences(),
    specialtyProfiles: normalized,
    specialtyPromptSeen: true,
  });
}

export function hasSeenSpecialtyPrompt(): boolean {
  const preferences = loadAppPreferences();
  return preferences.specialtyPromptSeen || preferences.specialtyProfiles.length > 0;
}

export function markSpecialtyPromptSeen(): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), specialtyPromptSeen: true });
}

export function getDictationDenoiseEnabled(): boolean {
  return loadAppPreferences().dictationDenoiseEnabled;
}

export function setDictationDenoiseEnabled(enabled: boolean): AppPreferences {
  return saveAppPreferences({ ...loadAppPreferences(), dictationDenoiseEnabled: enabled });
}
