/**
 * The colour theme: «Системная / Светлая / Тёмная» (Settings → Внешний вид → Тема).
 *
 * A chosen theme is written as `data-theme="light|dark"` on `<html>`; every `prefers-color-scheme`
 * block in the CSS honours it (build step `src/dev-server/postcss-color-scheme.ts`). «Системная»
 * leaves the attribute off, so the device's scheme decides. index.html applies the stored choice
 * before the first paint; this module keeps it in sync afterwards. The Android status-bar icons
 * follow the same theme (`state/native-system-ui.ts`).
 */
import { motionRate } from '@/state/motion';
import { setNativeThemeOverride } from '@/state/native-system-ui';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type ThemeStyle = 'paper' | 'clean';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];
export const THEME_STYLES: readonly ThemeStyle[] = ['paper', 'clean'];
export const THEME_KEY = 'minimed.theme.v1';
export const THEME_STYLE_KEY = 'minimed.theme-style.v1';

const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';
const listeners = new Set<(theme: ResolvedTheme) => void>();
const styleListeners = new Set<(style: ThemeStyle) => void>();

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === 'string' && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function isThemeStyle(value: unknown): value is ThemeStyle {
  return typeof value === 'string' && (THEME_STYLES as readonly string[]).includes(value);
}

export function getThemeStyle(): ThemeStyle {
  try {
    const stored = window.localStorage.getItem(THEME_STYLE_KEY);
    return isThemeStyle(stored) ? stored : 'paper';
  } catch {
    return 'paper';
  }
}

export function getThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return isThemePreference(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(SYSTEM_DARK_QUERY).matches;
}

/** The theme on screen now: the chosen one, or the device's for «Системная». */
export function resolvedTheme(): ResolvedTheme {
  const preference = getThemePreference();
  if (preference !== 'system') return preference;
  return systemPrefersDark() ? 'dark' : 'light';
}

function writeAttribute(preference: ThemePreference): void {
  const root = document.documentElement;
  if (preference === 'system') delete root.dataset['theme'];
  else root.dataset['theme'] = preference;
  setNativeThemeOverride(preference === 'system' ? undefined : preference);
}

function notify(): void {
  const theme = resolvedTheme();
  for (const listener of listeners) listener(theme);
}

/** Saves the choice and applies it at once, with a short cross-fade when animations are on. */
export function setThemePreference(preference: ThemePreference): void {
  if (preference === getThemePreference()) return;
  try {
    if (preference === 'system') window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, preference);
  } catch (cause) {
    console.warn('Тема не сохранена в хранилище браузера.', cause);
  }
  const apply = (): void => {
    writeAttribute(preference);
    notify();
  };
  if (
    typeof document.startViewTransition !== 'function' ||
    motionRate() === 0 ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply();
    return;
  }
  const transition = document.startViewTransition(apply);
  transition.finished.catch((cause: unknown) => {
    console.warn('Переход между темами прерван.', cause);
  });
}

/** Calls `listener` with the resolved theme whenever the choice or the device's scheme changes. */
export function subscribeTheme(listener: (theme: ResolvedTheme) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function writeStyleAttribute(style: ThemeStyle): void {
  const root = document.documentElement;
  if (style === 'paper') delete root.dataset['themeStyle'];
  else root.dataset['themeStyle'] = style;
}

function notifyStyle(): void {
  const style = getThemeStyle();
  for (const listener of styleListeners) listener(style);
}

/** Switches the visual design language (classic Paper vs experimental Apple Clean) with cross-fade. */
export function setThemeStyle(style: ThemeStyle): void {
  if (style === getThemeStyle()) return;
  try {
    if (style === 'paper') window.localStorage.removeItem(THEME_STYLE_KEY);
    else window.localStorage.setItem(THEME_STYLE_KEY, style);
  } catch (cause) {
    console.warn('Стиль оформления не сохранён в хранилище браузера.', cause);
  }
  const apply = (): void => {
    writeStyleAttribute(style);
    notifyStyle();
  };
  if (
    typeof document.startViewTransition !== 'function' ||
    motionRate() === 0 ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply();
    return;
  }
  const transition = document.startViewTransition(apply);
  transition.finished.catch((cause: unknown) => {
    console.warn('Переход между стилями оформления прерван.', cause);
  });
}

export function subscribeThemeStyle(listener: (style: ThemeStyle) => void): () => void {
  styleListeners.add(listener);
  return () => {
    styleListeners.delete(listener);
  };
}

/** Applies the stored choice and follows the device's scheme; returns the cleanup. */
export function installTheme(): () => void {
  writeAttribute(getThemePreference());
  writeStyleAttribute(getThemeStyle());
  const media = window.matchMedia(SYSTEM_DARK_QUERY);
  media.addEventListener('change', notify);
  return () => {
    media.removeEventListener('change', notify);
  };
}
