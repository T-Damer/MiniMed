import { getDownloadQueue } from '@/features/downloads/download-service';
import { downloadWithRetry } from '@/features/network/download-retry';
import { createIdleRelease } from '@/features/onnx/idle-release';
import { getDictationDenoiseEnabled, setDictationDenoiseEnabled } from '@/state/app-preferences';
import {
  denoiseNativePcm,
  ensureNativeDenoiserModel,
  isNativeDenoiserInstalled,
  isNativeSpeechSupported,
  removeNativeDenoiserModel,
} from '@/state/native-transcriber';
import type {
  SpeechDenoiserWorkerInMessage,
  SpeechDenoiserWorkerOutMessage,
} from './speech-denoiser.worker';
import {
  SPEECH_DENOISER_DOWNLOAD_ID,
  SPEECH_DENOISER_MODEL,
  type SpeechDenoiserModelArtifact,
} from './speech-denoiser-model';

const CACHE_DATABASE = 'minimed-speech-denoiser-v1';
const CACHE_VERSION = 1;
const CACHE_STORE = 'models';

interface CachedDenoiserRecord {
  readonly id: SpeechDenoiserModelArtifact['id'];
  readonly sha256: string;
  readonly expectedBytes: number;
  readonly data: Blob;
  readonly updatedAt: string;
}

type Listener = () => void;
const listeners = new Set<Listener>();
const progressListeners = new Set<(fraction: number | null) => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function reportProgress(fraction: number | null): void {
  for (const listener of progressListeners) listener(fraction);
}

export function subscribeSpeechDenoiser(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function onSpeechDenoiserProgress(listener: (fraction: number | null) => void): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifySpeechDenoiserBytes(
  bytes: Uint8Array,
  artifact: SpeechDenoiserModelArtifact = SPEECH_DENOISER_MODEL,
): Promise<void> {
  if (bytes.byteLength !== artifact.expectedBytes) {
    throw new Error(
      `Размер модели шумоподавления не совпал: ${bytes.byteLength} != ${artifact.expectedBytes}.`,
    );
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes)));
  const actual = bytesToHex(digest);
  if (actual !== artifact.expectedSha256) {
    throw new Error('Контрольная сумма модели шумоподавления не совпала.');
  }
}

function hasIndexedDb(): boolean {
  return typeof globalThis.indexedDB?.open === 'function';
}

function cacheRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Не удалось прочитать кэш модели шумоподавления.'));
  });
}

function cacheTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Не удалось обновить кэш модели шумоподавления.'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Обновление кэша модели шумоподавления отменено.'));
  });
}

async function openCache(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(CACHE_DATABASE, CACHE_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(CACHE_STORE)) {
        request.result.createObjectStore(CACHE_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Не удалось открыть кэш модели шумоподавления.'));
  });
}

async function deleteWebCachedModel(): Promise<void> {
  if (!hasIndexedDb()) return;
  const database = await openCache();
  try {
    const transaction = database.transaction(CACHE_STORE, 'readwrite');
    transaction.objectStore(CACHE_STORE).delete(SPEECH_DENOISER_MODEL.id);
    await cacheTransaction(transaction);
  } finally {
    database.close();
  }
}

async function loadWebCachedModel(): Promise<Uint8Array | null> {
  if (!hasIndexedDb()) return null;
  const database = await openCache();
  let record: CachedDenoiserRecord | undefined;
  try {
    const transaction = database.transaction(CACHE_STORE, 'readonly');
    const completed = cacheTransaction(transaction);
    record = await cacheRequest(
      transaction.objectStore(CACHE_STORE).get(SPEECH_DENOISER_MODEL.id) as IDBRequest<
        CachedDenoiserRecord | undefined
      >,
    );
    await completed;
  } finally {
    database.close();
  }
  if (!record) return null;
  if (
    record.sha256 !== SPEECH_DENOISER_MODEL.expectedSha256 ||
    record.expectedBytes !== SPEECH_DENOISER_MODEL.expectedBytes ||
    record.data.size !== SPEECH_DENOISER_MODEL.expectedBytes
  ) {
    await deleteWebCachedModel();
    return null;
  }
  const bytes = new Uint8Array(await record.data.arrayBuffer());
  try {
    await verifySpeechDenoiserBytes(bytes);
    return bytes;
  } catch {
    await deleteWebCachedModel();
    return null;
  }
}

async function storeWebCachedModel(bytes: Uint8Array): Promise<void> {
  if (!hasIndexedDb()) return;
  const database = await openCache();
  try {
    const transaction = database.transaction(CACHE_STORE, 'readwrite');
    const record: CachedDenoiserRecord = {
      id: SPEECH_DENOISER_MODEL.id,
      sha256: SPEECH_DENOISER_MODEL.expectedSha256,
      expectedBytes: SPEECH_DENOISER_MODEL.expectedBytes,
      data: new Blob([Uint8Array.from(bytes)], { type: 'application/octet-stream' }),
      updatedAt: new Date().toISOString(),
    };
    transaction.objectStore(CACHE_STORE).put(record);
    await cacheTransaction(transaction);
  } finally {
    database.close();
  }
}

let worker: Worker | null = null;
let workerHasModel = false;
let requestCounter = 0;
const pending = new Map<
  string,
  { readonly resolve: (audio: Float32Array) => void; readonly reject: (error: Error) => void }
>();

function stopWorker(): void {
  idleRelease.busy();
  const current = worker;
  worker = null;
  workerHasModel = false;
  if (current) current.terminate();
  for (const waiter of pending.values()) {
    waiter.reject(new Error('Обработчик шумоподавления остановлен.'));
  }
  pending.clear();
}

const idleRelease = createIdleRelease(() => {
  if (pending.size === 0) stopWorker();
});

function workerInstance(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('./speech-denoiser.worker.ts', import.meta.url), {
    type: 'module',
  });
  instance.onmessage = (event: MessageEvent<SpeechDenoiserWorkerOutMessage>) => {
    const message = event.data;
    const waiter = pending.get(message.requestId);
    if (!waiter) return;
    pending.delete(message.requestId);
    if (message.type === 'result') waiter.resolve(message.audio);
    else waiter.reject(new Error(message.message));
  };
  instance.onerror = () => {
    stopWorker();
  };
  worker = instance;
  return instance;
}

async function denoiseInWebWorker(pcm: Float32Array): Promise<Float32Array> {
  idleRelease.busy();
  try {
    let modelBuffer: ArrayBuffer | undefined;
    if (!workerHasModel) {
      const cached = await loadWebCachedModel();
      if (!cached) return pcm;
      modelBuffer = Uint8Array.from(cached).buffer;
    }
    const instance = workerInstance();
    requestCounter += 1;
    const requestId = `denoise-${requestCounter}`;
    const inputCopy = new Float32Array(pcm);
    const transfer: Transferable[] = [inputCopy.buffer];
    if (modelBuffer) transfer.push(modelBuffer);

    const promise = new Promise<Float32Array>((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
    });
    instance.postMessage(
      {
        type: 'denoise',
        requestId,
        audio: inputCopy,
        ...(modelBuffer ? { modelBytes: modelBuffer } : {}),
      } satisfies SpeechDenoiserWorkerInMessage,
      transfer,
    );
    const clean = await promise;
    workerHasModel = true;
    return clean;
  } finally {
    if (pending.size === 0 && worker) idleRelease.idle();
  }
}

/** True when the denoiser model is installed locally (Android native storage or browser cache). */
export async function isSpeechDenoiserInstalled(): Promise<boolean> {
  if (isNativeSpeechSupported()) {
    try {
      return await isNativeDenoiserInstalled();
    } catch {
      return false;
    }
  }
  try {
    return (await loadWebCachedModel()) !== null;
  } catch {
    return false;
  }
}

let inFlightInstall: Promise<void> | null = null;

/** Downloads and verifies the ~2.8 MB Fast-DPDFNet model once for single-speaker dictation. */
export function installSpeechDenoiser(): Promise<void> {
  if (inFlightInstall) return inFlightInstall;
  const run = getDownloadQueue().run(
    {
      id: SPEECH_DENOISER_DOWNLOAD_ID,
      kind: 'speech',
      title: 'Шумоподавление (Fast-DPDFNet)',
      totalBytes: SPEECH_DENOISER_MODEL.expectedBytes,
    },
    async (context) => {
      reportProgress(0);
      try {
        if (isNativeSpeechSupported()) {
          const ok = await ensureNativeDenoiserModel(({ bytesReady, bytesTotal }) => {
            const fraction = bytesTotal > 0 ? Math.min(1, bytesReady / bytesTotal) : null;
            reportProgress(fraction);
            context.progress(bytesReady, bytesTotal);
          });
          if (!ok) throw new Error('Не удалось установить модель шумоподавления.');
        } else {
          const existing = await loadWebCachedModel();
          if (!existing) {
            const bytes = await downloadWithRetry({
              url: SPEECH_DENOISER_MODEL.url,
              signal: context.signal,
              cacheKey: `web-denoiser:${SPEECH_DENOISER_MODEL.id}:${SPEECH_DENOISER_MODEL.expectedSha256}`,
              expectedBytes: SPEECH_DENOISER_MODEL.expectedBytes,
              onProgress: (progress) => {
                const total = progress.totalBytes ?? SPEECH_DENOISER_MODEL.expectedBytes;
                const fraction = total > 0 ? Math.min(1, progress.downloadedBytes / total) : null;
                reportProgress(fraction);
                context.progress(progress.downloadedBytes, total);
              },
            });
            context.phase('verifying', false);
            await verifySpeechDenoiserBytes(bytes);
            context.phase('installing', false);
            await storeWebCachedModel(bytes);
          }
        }
        reportProgress(1);
        emit();
      } finally {
        reportProgress(null);
      }
    },
    { retry: () => installSpeechDenoiser() },
  );
  inFlightInstall = run;
  const cleanup = (): void => {
    if (inFlightInstall === run) inFlightInstall = null;
  };
  void run.then(cleanup, cleanup);
  return run;
}

/** Removes the cached denoiser model and turns off dictation denoising. */
export async function removeSpeechDenoiser(): Promise<void> {
  const queue = getDownloadQueue();
  const task = queue.get(SPEECH_DENOISER_DOWNLOAD_ID);
  if (task?.canCancel) await queue.cancel(task.id);
  setDictationDenoiseEnabled(false);
  stopWorker();
  if (isNativeSpeechSupported()) {
    await removeNativeDenoiserModel();
  } else {
    await deleteWebCachedModel();
  }
  emit();
}

/**
 * Optionally denoises single-speaker 16 kHz mono dictation PCM when the user opted in and the
 * Fast-DPDFNet model is installed. Never throws and never blocks offline transcription.
 */
export async function maybeDenoiseDictationPcm(pcm: Float32Array): Promise<Float32Array> {
  if (!getDictationDenoiseEnabled() || pcm.length === 0) return pcm;
  try {
    if (isNativeSpeechSupported()) {
      if (!(await isNativeDenoiserInstalled())) return pcm;
      return await denoiseNativePcm(pcm);
    }
    return await denoiseInWebWorker(pcm);
  } catch (cause) {
    console.warn(
      cause instanceof Error
        ? `Шумоподавление пропущено: ${cause.message}`
        : 'Шумоподавление пропущено.',
    );
    return pcm;
  }
}
