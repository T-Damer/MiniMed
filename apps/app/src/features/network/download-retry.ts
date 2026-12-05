import { getDownloadQueue } from '@/features/downloads/download-service';

import {
  downloadNativeBytes,
  hasRetainedNativeDownload,
  type NativeDownloadedFile,
  shouldUseNativeDownload,
  withNativeDownloadedFile,
} from '@/features/network/native-download';

import {
  downloadWithResume,
  type ResumableDownloadOptions,
} from '@/features/network/resumable-download';

export const DOWNLOAD_RETRY_DELAYS_MS = [1_000, 2_500, 5_000, 15_000, 30_000, 60_000] as const;

const TRANSIENT_MESSAGE_MARKERS = [
  // Browser fetch failures differ per engine: Chrome says "Failed to fetch", Firefox reports a
  // NetworkError, Safari says "Load failed". None of them are actionable for a doctor.
  'failed to fetch',
  'networkerror',
  'network error',
  'load failed',
  'network request failed',
  'connection',
  'timeout',
  'timed out',
  'нестабильной сети',
  // Our own transport errors, raised in Russian with the status appended.
  // Published catalogs can briefly lead their release assets; keep polling until the file appears.
  'http 404',
  'http 408',
  'http 425',
  'http 429',
  'http 500',
  'http 502',
  'http 503',
  'http 504',
  // A truncated transfer keeps its partial bytes, so the next attempt resumes instead of restarting.
  'размер файла не совпал',
  // Reading a staged Android DownloadManager file can transiently fail under storage pressure.
  'не удалось прочитать скачанный файл',
  // The browser's message for a Blob whose file is gone (NotReadableError), as the installer reports it.
  'requested file could not be read',
] as const;

/**
 * Transient Android DownloadManager failure reasons (ERROR_UNKNOWN=1000,
 * ERROR_UNHANDLED_HTTP_CODE=1002, ERROR_HTTP_DATA_ERROR=1004, ERROR_TOO_MANY_REDIRECTS=1005,
 * ERROR_CANNOT_RESUME=1008, ERROR_FILE_ALREADY_EXISTS=1009). Storage errors (1001/1006/1007) stay
 * non-transient so disk-full or unavailable-storage failures surface immediately.
 */
const TRANSIENT_NATIVE_DOWNLOAD_ERROR =
  /системная загрузка завершилась с ошибкой \((?:1000|1002|1004|1005|1008|1009|неизвестно)\)/u;

/**
 * A download failure worth retrying without telling the doctor anything. Aborts are excluded: the
 * user asked for the download to stop, so resuming it would fight them.
 */
export function isTransientDownloadError(cause: unknown): boolean {
  if (cause instanceof DOMException && cause.name === 'AbortError') return false;
  if (cause instanceof Error && cause.name === 'AbortError') return false;
  if (!(cause instanceof Error)) return false;
  // A stored partial whose file vanished is dropped by the transport; a read that still fails
  // (storage under pressure) works on the next attempt, which starts from clean bytes.
  if (cause.name === 'NotReadableError') return true;
  if ('code' in cause && cause.code === 'NATIVE_DOWNLOAD_BUSY') return true;
  const normalized = cause.message.toLowerCase();
  return (
    TRANSIENT_NATIVE_DOWNLOAD_ERROR.test(normalized) ||
    TRANSIENT_MESSAGE_MARKERS.some((marker) => normalized.includes(marker))
  );
}

function waitForRetry(delayMs: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Download aborted.', 'AbortError'));
  return new Promise((resolve, reject) => {
    const timeout = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = (): void => {
      globalThis.clearTimeout(timeout);
      signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Download aborted.', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface RetryingDownloadOptions extends ResumableDownloadOptions {
  /** Logical job whose owner includes validation/installation after this transfer. */
  readonly jobId?: string;
  /** Fetch internal content through the app queue, without a new OS download for every file. */
  readonly appManaged?: boolean;
  /** Multi-artifact owners report aggregate progress themselves. */
  readonly trackProgress?: boolean;
  /** Overridable so tests do not have to wait out the real backoff. */
  readonly retryDelaysMs?: readonly number[];
  /** Keep retrying transient failures until the caller aborts. */
  readonly retryForever?: boolean;
  /** Disable retries for a known-published asset, where HTTP 404 is a permanent error. */
  readonly retryMissingAssets?: boolean;
}

/**
 * Downloads an artifact, recovering from transient network failures on its own. Partial bytes are
 * preserved between attempts by the resumable layer, so a retry continues instead of restarting.
 * Only an exhausted retry budget, an abort, or a non-transient cause reaches the caller.
 */
export function downloadWithRetry(options: RetryingDownloadOptions): Promise<Uint8Array> {
  return queuedTransfer(options, (request, retained) =>
    shouldUseNativeDownload(request.url) && (!options.appManaged || retained)
      ? downloadNativeBytes(request)
      : downloadWithResume(request),
  );
}

export function hasRetainedFileDownload(options: ResumableDownloadOptions): Promise<boolean> {
  return shouldUseNativeDownload(options.url)
    ? hasRetainedNativeDownload(options)
    : Promise.resolve(false);
}

/** Native core uses the same retry/admission path, retaining file ownership through installation. */
export function downloadFileWithRetry<T>(
  options: RetryingDownloadOptions,
  consume: (file: NativeDownloadedFile) => Promise<T>,
): Promise<T> {
  if (!shouldUseNativeDownload(options.url))
    throw new Error('Native file transfer requires Android HTTPS.');
  return queuedTransfer(options, (request) => withNativeDownloadedFile(request, consume));
}

async function queuedTransfer<T>(
  options: RetryingDownloadOptions,
  transfer: (request: ResumableDownloadOptions, retained: boolean) => Promise<T>,
): Promise<T> {
  if (options.jobId) return retryTransfer(options, transfer);
  // A legacy caller still participates in global admission. No URLs/headers enter the UI journal.
  const hash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(options.cacheKey)),
  );
  const id = `file:${Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  return getDownloadQueue().run(
    { id, title: 'Файл приложения', kind: 'document', totalBytes: options.expectedBytes ?? null },
    (context) => retryTransfer({ ...options, jobId: id, signal: context.signal }, transfer),
    { ...(options.signal ? { signal: options.signal } : {}) },
  );
}

async function retryTransfer<T>(
  options: RetryingDownloadOptions,
  transfer: (request: ResumableDownloadOptions, retained: boolean) => Promise<T>,
): Promise<T> {
  const {
    retryDelaysMs = DOWNLOAD_RETRY_DELAYS_MS,
    retryForever = false,
    retryMissingAssets = true,
    jobId = '',
    trackProgress = true,
    ...downloadOptions
  } = options;
  let lastError: unknown;
  let attempt = 0;

  while (retryForever || attempt <= retryDelaysMs.length) {
    const delay =
      attempt === 0 ? 0 : (retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)] ?? 0);
    if (delay > 0) {
      getDownloadQueue().retrying(jobId, attempt, delay);
      await waitForRetry(delay, downloadOptions.signal);
    }
    try {
      const signal = downloadOptions.signal ?? new AbortController().signal;
      let requiresNetwork =
        /^https?:\/\//u.test(options.url) &&
        (typeof window === 'undefined' || new URL(options.url).origin !== window.location.origin);
      // Adopt work already queued by an older Android build, even while offline.
      const retained =
        requiresNetwork &&
        shouldUseNativeDownload(options.url) &&
        (await hasRetainedNativeDownload(downloadOptions));
      if (retained) requiresNetwork = false;
      return await getDownloadQueue().transfer(
        jobId,
        `${options.cacheKey}:${options.url}`,
        signal,
        (attempt) =>
          transfer(
            {
              ...downloadOptions,
              // The queue aborts `attempt` to pause: the partial bytes stay, «Продолжить» resumes.
              signal: attempt,
              onProgress: (progress) => {
                if (trackProgress)
                  getDownloadQueue().progress(jobId, progress.downloadedBytes, progress.totalBytes);
                downloadOptions.onProgress?.(progress);
              },
            },
            retained,
          ),
        requiresNetwork,
      );
    } catch (cause) {
      // Restored OS tasks count towards the native cap. Yield the JS slot so those tasks can
      // be adopted, instead of three new callers holding every slot while polling BUSY forever.
      if (
        typeof cause === 'object' &&
        cause !== null &&
        'code' in cause &&
        cause.code === 'NATIVE_DOWNLOAD_BUSY'
      ) {
        getDownloadQueue().retrying(jobId, attempt, 500);
        await waitForRetry(500, downloadOptions.signal);
        continue;
      }
      lastError = cause;
      const missingAsset =
        cause instanceof Error && cause.message.toLowerCase().includes('http 404');
      if (
        !isTransientDownloadError(cause) ||
        (!retryMissingAssets && missingAsset) ||
        downloadOptions.signal?.aborted
      ) {
        throw cause;
      }
    }
    attempt += 1;
  }

  throw new Error(
    'Не удалось завершить загрузку из-за нестабильной сети. Скачанная часть сохранена — попробуйте позже.',
    { cause: lastError },
  );
}
