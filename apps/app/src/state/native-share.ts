import { Capacitor, registerPlugin } from '@capacitor/core';

interface LocalMedSharePlugin {
  shareText(options: { readonly title: string; readonly text: string }): Promise<void>;
  saveFile(options: {
    readonly fileName: string;
    readonly mimeType: string;
    readonly data: string;
  }): Promise<void>;
  shareFile(options: {
    readonly title: string;
    readonly fileName: string;
    readonly mimeType: string;
    readonly data: string;
  }): Promise<void>;
}

let localMedSharePlugin: LocalMedSharePlugin | undefined;

/** Registered on first use: importing this module (note files do) must not need the native bridge. */
function localMedShare(): LocalMedSharePlugin {
  localMedSharePlugin ??= registerPlugin<LocalMedSharePlugin>('LocalMedShare');
  return localMedSharePlugin;
}

export function isAndroidNativeShareAvailable(): boolean {
  return Capacitor.getPlatform() === 'android';
}

export async function nativeAndroidShareText(title: string, text: string): Promise<void> {
  if (!isAndroidNativeShareAvailable()) {
    throw new Error('Android share is not available.');
  }
  await localMedShare().shareText({ title, text });
}

function downloadFile(blob: Blob, fileName: string): 'downloaded' {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
  }
  return btoa(binary);
}

export async function shareSystemFile(input: {
  readonly title: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly blob: Blob;
}): Promise<'shared' | 'cancelled' | 'downloaded'> {
  if (isAndroidNativeShareAvailable()) {
    await localMedShare().shareFile({
      title: input.title,
      fileName: input.fileName,
      mimeType: input.mimeType || 'application/octet-stream',
      data: await blobBase64(input.blob),
    });
    return 'shared';
  }

  if (!('share' in navigator) || typeof navigator.share !== 'function') {
    return downloadFile(input.blob, input.fileName);
  }
  const file = new File([input.blob], input.fileName, {
    type: input.mimeType || 'application/octet-stream',
  });
  const payload: ShareData = { title: input.title, files: [file] };
  if (typeof navigator.canShare === 'function' && !navigator.canShare(payload)) {
    return downloadFile(input.blob, input.fileName);
  }
  try {
    await navigator.share(payload);
    return 'shared';
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') return 'cancelled';
    if (cause instanceof DOMException && cause.name === 'NotAllowedError') {
      return downloadFile(input.blob, input.fileName);
    }
    throw cause;
  }
}

/**
 * Whether saving a file goes through the system share sheet («Сохранить в Файлы», AirDrop, Mail).
 * The iOS web view ignores `<a download>` for blob URLs (nothing happens, no error), while the
 * share sheet works there, also on iPad where it opens as a popover.
 */
export function savesThroughShareSheet(platform: string = Capacitor.getPlatform()): boolean {
  return platform === 'ios';
}

/** Saves a file for the user: a browser download, or the share sheet inside the iOS app. */
export async function saveBlobAsFile(blob: Blob, fileName: string, title?: string): Promise<void> {
  if (!savesThroughShareSheet()) {
    downloadFile(blob, fileName);
    return;
  }
  await shareSystemFile({
    title: title ?? fileName,
    fileName,
    mimeType: blob.type || 'application/octet-stream',
    blob,
  });
}

/** Backups must actually reach a chosen file on Android before success is reported. */
export async function saveBackupBlobAsFile(blob: Blob, fileName: string): Promise<void> {
  if (isAndroidNativeShareAvailable()) {
    await localMedShare().saveFile({
      fileName,
      mimeType: blob.type || 'application/octet-stream',
      data: await blobBase64(blob),
    });
    return;
  }
  await saveBlobAsFile(blob, fileName);
}
