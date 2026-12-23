import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import type { DevicePowerState } from '@/state/device-power';

interface LocalMedSystemUiPlugin {
  getPowerState(): Promise<DevicePowerState>;
  addListener(
    event: 'powerStateChanged',
    listener: (state: DevicePowerState) => void,
  ): Promise<PluginListenerHandle>;
  setStatusBar(options: {
    readonly backgroundColor: string;
    readonly darkIcons?: boolean;
  }): Promise<void>;
  openInAppBrowser(options: {
    readonly url: string;
    readonly toolbarColor?: string;
    readonly dark?: boolean;
  }): Promise<void>;
}

export const localMedSystemUi = registerPlugin<LocalMedSystemUiPlugin>('LocalMedSystemUi');
const MEDICAL_IMAGE_STATUS_BAR_FALLBACK = '#171c19';
const TRANSPARENT_STATUS_BAR = '#00000000';

let medicalImageStatusBarActive = false;
let darkHeaderOverlayCount = 0;
/** The theme the user chose in the app; the status-bar icons follow it instead of the device's. */
let themeOverride: 'light' | 'dark' | undefined;
/** The shade the colour under the bar needs (dark band → light icons); wins over the theme. */
let topEdgeDarkIcons: boolean | undefined;

function medicalImageStatusBarColor(): string {
  const viewer = document.querySelector<HTMLElement>('.medical-image-viewer');
  const color = viewer
    ? getComputedStyle(viewer).getPropertyValue('--medical-image-status-bar-color').trim()
    : '';
  return color || MEDICAL_IMAGE_STATUS_BAR_FALLBACK;
}

function syncStatusBar(): void {
  if (Capacitor.getPlatform() !== 'android') return;
  if (typeof window !== 'undefined' && window.parent && window.parent !== window) return;
  const lightIcons = medicalImageStatusBarActive || darkHeaderOverlayCount > 0;
  void localMedSystemUi
    .setStatusBar({
      backgroundColor:
        medicalImageStatusBarActive && darkHeaderOverlayCount === 0
          ? medicalImageStatusBarColor()
          : TRANSPARENT_STATUS_BAR,
      ...(lightIcons
        ? { darkIcons: false }
        : topEdgeDarkIcons !== undefined
          ? { darkIcons: topEdgeDarkIcons }
          : themeOverride !== undefined
            ? { darkIcons: themeOverride === 'light' }
            : {}),
    })
    .catch((cause: unknown) => {
      console.warn('Не удалось изменить тему status bar.', cause);
    });
}

/** The app's own theme choice (`undefined`: follow the device); redraws the status bar icons. */
export function setNativeThemeOverride(theme: 'light' | 'dark' | undefined): void {
  if (theme === themeOverride) return;
  themeOverride = theme;
  syncStatusBar();
}

/** The icon shade the page under the transparent bar needs (`watchTopEdgeContrast`). */
export function setTopEdgeStatusBarIcons(darkIcons: boolean | undefined): void {
  if (darkIcons === topEdgeDarkIcons) return;
  topEdgeDarkIcons = darkIcons;
  syncStatusBar();
}

export function setMedicalImageStatusBar(active: boolean): void {
  medicalImageStatusBarActive = active;
  syncStatusBar();
}

export function setDarkHeaderStatusBar(active: boolean): void {
  darkHeaderOverlayCount = Math.max(0, darkHeaderOverlayCount + (active ? 1 : -1));
  syncStatusBar();
}

interface NativeBootBridge {
  ready(): void;
  readyForHandOff?(): void;
}

function nativeBootBridge(): NativeBootBridge | undefined {
  return (window as { MiniMedBoot?: NativeBootBridge }).MiniMedBoot;
}

/** True when the page is hosted inside the Android shell with a native splash screen. */
export function hasNativeBootBridge(): boolean {
  return nativeBootBridge() !== undefined;
}

/**
 * Tells the Android shell that the first screen is ready, so its native splash can finish and
 * reveal the app. A synchronous JavaScript interface (MainActivity.BootBridge), because plugin
 * calls queue behind the database plugin while it opens the core. True when a native splash was
 * told.
 */
export function reportNativeBootReady(options?: { readonly handOff?: boolean }): boolean {
  const bridge = nativeBootBridge();
  if (!bridge) return false;
  if (options?.handOff && typeof bridge.readyForHandOff === 'function') {
    bridge.readyForHandOff();
  } else {
    bridge.ready();
  }
  return true;
}

function normalizedHttpUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(
      trimmed,
      typeof window !== 'undefined' ? window.location.href : undefined,
    );
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.href;
  } catch {
    return undefined;
  }
}

function currentInAppBrowserTheme(): { readonly toolbarColor?: string; readonly dark: boolean } {
  if (typeof document === 'undefined') return { dark: false };
  const root = document.documentElement;
  const dark =
    root.dataset['theme'] === 'dark' ||
    (!root.dataset['theme'] &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const surface = getComputedStyle(root).getPropertyValue('--theme-surface').trim();
  const toolbarColor = /^#[0-9a-f]{6}$/iu.test(surface) ? surface : dark ? '#171c19' : '#f7f2e7';
  return { toolbarColor, dark };
}

/**
 * Opens an external http(s) link inside Android's native Custom Tabs in-app browser when running
 * in the Android app, falling back cleanly to a safe new browser tab on web/desktop.
 */
export async function openExternalUrl(rawUrl: string): Promise<void> {
  const url = normalizedHttpUrl(rawUrl);
  if (!url) return;
  if (Capacitor.getPlatform() === 'android') {
    const { toolbarColor, dark } = currentInAppBrowserTheme();
    try {
      await localMedSystemUi.openInAppBrowser({
        url,
        ...(toolbarColor ? { toolbarColor } : {}),
        dark,
      });
      return;
    } catch (cause: unknown) {
      console.warn('Не удалось открыть ссылку во внутреннем браузере.', cause);
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Routes external `<a target="_blank" href="https://...">` taps on Android through the native
 * in-app Custom Tabs browser without requiring every component to wire its own click handler.
 */
export function installExternalLinkInterceptor(): () => void {
  if (typeof document === 'undefined' || Capacitor.getPlatform() !== 'android') {
    return () => undefined;
  }
  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || anchor.hasAttribute('download')) return;
    const rawHref = anchor.getAttribute('href')?.trim() ?? '';
    if (!rawHref || rawHref.startsWith('#')) return;
    const url = normalizedHttpUrl(anchor.href);
    if (!url) return;
    const sameOrigin =
      typeof window !== 'undefined' && new URL(url).origin === window.location.origin;
    if (sameOrigin && anchor.target !== '_blank') return;
    event.preventDefault();
    void openExternalUrl(url);
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}
