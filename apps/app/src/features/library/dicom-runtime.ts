import { cache, init as initCornerstone } from '@cornerstonejs/core';
import { init as initDicomImageLoader } from '@cornerstonejs/dicom-image-loader';

let runtimeInitialization: Promise<void> | undefined;

const DESKTOP_CACHE_BYTES = 256 * 1024 * 1024;
const TOUCH_CACHE_BYTES = 128 * 1024 * 1024;

function isTouchDevice(): boolean {
  return (
    navigator.maxTouchPoints > 0 ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches)
  );
}

function dicomWorkerCount(): number {
  const hardwareWorkers = Math.max(
    1,
    Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)),
  );
  return isTouchDevice() ? Math.min(2, hardwareWorkers) : hardwareWorkers;
}

export function initializeDicomRuntime(): Promise<void> {
  runtimeInitialization ??= Promise.resolve()
    .then(() => {
      initCornerstone();
      // Cap Cornerstone's decoded-image cache so large CT series cannot exhaust browser memory.
      cache.setMaxCacheSize(isTouchDevice() ? TOUCH_CACHE_BYTES : DESKTOP_CACHE_BYTES);
      initDicomImageLoader({
        maxWebWorkers: dicomWorkerCount(),
        wasmBasePath: new URL('cornerstone-codecs', document.baseURI).toString(),
      });
    })
    .catch((cause: unknown) => {
      runtimeInitialization = undefined;
      throw cause;
    });
  return runtimeInitialization;
}
