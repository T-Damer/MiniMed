import { Capacitor } from '@capacitor/core';
import { localMedSystemUi } from '@/state/native-system-ui';

export interface DevicePowerState {
  readonly powerSave: boolean;
  readonly batteryLevel?: number;
}

export interface DeviceCapabilityHints {
  readonly deviceMemory?: number | undefined;
  readonly hardwareConcurrency?: number | undefined;
  readonly connection?: { readonly saveData?: boolean | undefined } | undefined;
}

interface BrowserBattery extends EventTarget {
  readonly level: number;
}

export function conservePower(state: DevicePowerState): boolean {
  return (
    state.powerSave ||
    (typeof state.batteryLevel === 'number' && state.batteryLevel >= 0 && state.batteryLevel <= 0.2)
  );
}

/**
 * True on low-end / constrained hardware (≤3 GB RAM, ≤2 CPU cores, or OS/browser Save-Data mode)
 * where decorative WebGL shaders should stay on the static artwork on both Search Home and the
 * History sidebar.
 */
export function isLowEndDevice(
  nav: DeviceCapabilityHints = typeof navigator !== 'undefined'
    ? (navigator as Navigator & DeviceCapabilityHints)
    : {},
): boolean {
  const memory = nav.deviceMemory;
  const cores = nav.hardwareConcurrency;
  return (
    (typeof memory === 'number' && Number.isFinite(memory) && memory > 0 && memory <= 3) ||
    (typeof cores === 'number' && Number.isFinite(cores) && cores > 0 && cores <= 2) ||
    nav.connection?.saveData === true
  );
}

/** Event-driven on native shells, best-effort Battery API in ordinary browsers. */
export function watchDevicePower(callback: (conserve: boolean) => void): () => void {
  let disposed = false;
  let cleanup: (() => void) | undefined;
  const update = (state: DevicePowerState): void => {
    if (!disposed) callback(conservePower(state));
  };
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalMedSystemUi')) {
    void localMedSystemUi
      .addListener('powerStateChanged', update)
      .then((handle) => {
        if (disposed) void handle.remove();
        else cleanup = () => void handle.remove();
        return localMedSystemUi.getPowerState();
      })
      .then(update)
      .catch((cause: unknown) => {
        console.warn('Device power state unavailable.', cause);
        // Do not start decorative video if the native power policy could not be read.
      });
  } else {
    const batteryNavigator = navigator as Navigator & {
      getBattery?: () => Promise<BrowserBattery>;
    };
    if (!batteryNavigator.getBattery) update({ powerSave: false });
    else
      void batteryNavigator
        .getBattery()
        .then((battery) => {
          if (disposed) return;
          const refresh = () => update({ powerSave: false, batteryLevel: battery.level });
          battery.addEventListener('levelchange', refresh);
          cleanup = () => battery.removeEventListener('levelchange', refresh);
          refresh();
        })
        .catch(() => update({ powerSave: false }));
  }
  return () => {
    disposed = true;
    cleanup?.();
  };
}
