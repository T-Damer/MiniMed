import { Capacitor } from '@capacitor/core';
import { createSignal } from 'solid-js';

export const IOS_PWA_HINT_DISMISSED_KEY = 'minimed.ios-pwa-hint-dismissed.v1';

export interface IosInstallHintEnv {
  readonly userAgent?: string | undefined;
  readonly platform?: string | undefined;
  readonly maxTouchPoints?: number | undefined;
  readonly standalone?: boolean | undefined;
  readonly displayModeStandalone?: boolean | undefined;
  readonly isNativePlatform?: boolean | undefined;
}

/**
 * True when MiniMed is opened in a mobile Safari/iOS browser tab rather than as an installed
 * Home-Screen PWA or native Capacitor app.
 */
export function isIosNonPwaBrowser(env?: IosInstallHintEnv): boolean {
  const native = env?.isNativePlatform ?? Capacitor.isNativePlatform();
  if (native) return false;
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { readonly standalone?: boolean })
      : undefined;
  const ua = env?.userAgent ?? nav?.userAgent ?? '';
  const platform = env?.platform ?? nav?.platform ?? '';
  const touchPoints = env?.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const isIos = /iPhone|iPad|iPod/iu.test(ua) || (platform === 'MacIntel' && touchPoints > 1);
  if (!isIos) return false;
  const navStandalone = env?.standalone ?? nav?.standalone === true;
  const mediaStandalone =
    env?.displayModeStandalone ??
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches);
  return !navStandalone && !mediaStandalone;
}

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(IOS_PWA_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

const [dismissed, setDismissed] = createSignal<boolean>(readDismissed());

export function showIosInstallHint(env?: IosInstallHintEnv): boolean {
  return !dismissed() && isIosNonPwaBrowser(env);
}

export function dismissIosInstallHint(): void {
  try {
    window.localStorage.setItem(IOS_PWA_HINT_DISMISSED_KEY, '1');
  } catch {
    // Storage unavailable — hide for this session.
  }
  setDismissed(true);
}

export function resetIosInstallHintForTests(): void {
  try {
    window.localStorage.removeItem(IOS_PWA_HINT_DISMISSED_KEY);
  } catch {
    // ignore
  }
  setDismissed(false);
}
