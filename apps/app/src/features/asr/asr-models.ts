import {
  type AsrAssetRequirement,
  commitAsrModelCacheManifest,
  deleteCachedAsrModel,
  discardUnadmittedAsrAssets,
  hasCompleteCachedAsrModel,
  inspectCachedAsrAsset,
  readCachedAsrAsset,
  storeAsrAssetBytes,
  storeAsrAssetMetadata,
} from '@/features/asr/asr-asset-cache';
import { diarizeBrowserAudio } from '@/features/asr/browser-diarization';
import { applyOptionalSpeakerRegions } from '@/features/asr/speaker-alignment';
import { maybeDenoiseDictationPcm } from '@/features/asr/speech-denoiser';
import type { DownloadContext } from '@/features/downloads/download-queue';
import { getDownloadQueue } from '@/features/downloads/download-service';
import { downloadWithRetry } from '@/features/network/download-retry';
import { clearResumableDownloadsByPrefix } from '@/features/network/resumable-download';
import { setTranscriptionEngine, type TranscriptionOutput } from '@/state/note-transcription';
import type { AsrTranscribeMessage, AsrWorkerInMessage, AsrWorkerOutMessage } from './asr.worker';
import {
  ASR_DOWNLOAD_VERSION,
  type AsrAssetRequest,
  type AsrAssetResponse,
  asrDownloadId,
  assertAsrAssetRequest,
  isSupportedAsrModelId,
} from './asr-download-protocol';

export interface AsrModelDescriptor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** Plain choice label for Settings, e.g. «Быстрая». */
  readonly choiceLabel: string;
  readonly choiceHint: string;
  readonly language: 'ru' | 'multilingual';
  readonly preferredForRussian: boolean;
  /** False while the weights lack a transformers.js-executable export. */
  readonly runtimeReady: boolean;
  /** Bytes a first download transfers (q8 encoder, merged decoder and tokenizer files). */
  readonly downloadBytes?: number;
}

/** On-device ASR candidates supported by the current transformers.js pipeline. */
export const ASR_MODELS: readonly AsrModelDescriptor[] = [
  {
    id: 'onnx-community/whisper-base',
    name: 'Whisper Base (q8)',
    description: 'Компактная модель для обычных голосовых заметок.',
    choiceLabel: 'Быстрая',
    choiceHint: 'Для записи в тихой обстановке. Скачивается быстрее и занимает меньше памяти.',
    language: 'multilingual',
    preferredForRussian: true,
    runtimeReady: true,
    downloadBytes: 81_300_000,
  },
  {
    id: 'onnx-community/whisper-small',
    name: 'Whisper Small (q8)',
    description: 'Точнее на шумной записи, но требует больше памяти.',
    choiceLabel: 'Точная',
    choiceHint: 'Лучше разбирает речь с шумом. Файлы больше, расшифровка медленнее.',
    language: 'multilingual',
    preferredForRussian: false,
    runtimeReady: true,
    downloadBytes: 253_500_000,
  },
  {
    id: 'onnx-community/whisper-large-v3-turbo',
    name: 'Whisper Large v3 Turbo (q4)',
    description: 'Максимальная точность русской медицинской речи в браузере.',
    choiceLabel: 'Максимальная',
    choiceHint: 'Лучше всех разбирает термины и сложную речь. Требует около 805 МБ и больше ОЗУ.',
    language: 'multilingual',
    preferredForRussian: true,
    runtimeReady: true,
    downloadBytes: 805_400_000,
  },
  {
    id: 'parakeet-tdt-0.6b-v3-onnx',
    name: 'Parakeet TDT 0.6B v3 (INT8 ONNX)',
    description:
      'Быстрая многоязычная диктовка NVIDIA с русской пунктуацией через sherpa-onnx (нативное приложение).',
    choiceLabel: 'Ультра (Parakeet)',
    choiceHint:
      'Точная и быстрая диктовка с пунктуацией (~671 МБ, ~1.2 ГБ ОЗУ). Работает через sherpa-onnx в нативном приложении.',
    language: 'multilingual',
    preferredForRussian: true,
    runtimeReady: false,
    downloadBytes: 670_576_784,
  },
  {
    id: 'gigaam-v3-onnx',
    name: 'GigaAM v3 RNN-T (ONNX)',
    description: 'работает в приложении Android через sherpa-onnx',
    choiceLabel: 'Русская',
    choiceHint: 'Доступна в приложении для Android.',
    language: 'ru',
    preferredForRussian: true,
    runtimeReady: false,
  },
];

const SELECTED_KEY = 'minimed.asr.selected';
const TARGET_SAMPLE_RATE = 16_000;
const MAX_BROWSER_TRANSCRIPTION_SECONDS = 10 * 60;

type Listener = () => void;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function selectedAsrModelId(): string | null {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

export function selectAsrModel(id: string | null): void {
  try {
    if (id) localStorage.setItem(SELECTED_KEY, id);
    else localStorage.removeItem(SELECTED_KEY);
  } catch {
    // storage unavailable — selection stays in-memory for this page only
  }
  emit();
}

const readyModels = new Set<string>();

export function isModelReady(modelId: string): boolean {
  return readyModels.has(modelId);
}

export function subscribeAsr(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const progressListeners = new Map<string, Set<(fraction: number | null) => void>>();

/** Several screens can follow one model's download (Settings and the recording window). */
export function onAsrProgress(
  modelId: string,
  listener: (fraction: number | null) => void,
): () => void {
  const listeners = progressListeners.get(modelId) ?? new Set();
  listeners.add(listener);
  progressListeners.set(modelId, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && progressListeners.get(modelId) === listeners) {
      progressListeners.delete(modelId);
    }
  };
}

function reportProgress(modelId: string, fraction: number | null): void {
  for (const listener of progressListeners.get(modelId) ?? []) listener(fraction);
}

const downloadContexts = new Map<string, DownloadContext>();
const assetControllers = new Set<AbortController>();
const assetWork = new Map<string, Set<Promise<void>>>();
const assetProgress = new Map<string, Map<string, { loaded: number; total: number | null }>>();
const assetRequirements = new Map<string, Map<string, boolean>>();
const cachedOnlyActivations = new Set<string>();

function recordAssetRequirement(request: AsrAssetRequest): void {
  const requirements = assetRequirements.get(request.modelId) ?? new Map<string, boolean>();
  requirements.set(request.url, Boolean(requirements.get(request.url) || !request.metadataOnly));
  assetRequirements.set(request.modelId, requirements);
}

function assetRequirementsFor(modelId: string): readonly AsrAssetRequirement[] {
  return [...(assetRequirements.get(modelId) ?? new Map<string, boolean>())].map(
    ([url, needsBytes]) => ({ url, needsBytes }),
  );
}

function warnCache(cause: unknown, action: string): void {
  console.warn(
    cause instanceof Error
      ? `Не удалось ${action} кэш речевой модели: ${cause.message}`
      : `Не удалось ${action} кэш речевой модели.`,
  );
}

async function fetchAsset(instance: Worker, request: AsrAssetRequest): Promise<void> {
  let response: AsrAssetResponse | undefined;
  const controller = new AbortController();
  const context = downloadContexts.get(request.modelId);
  const abort = (): void => controller.abort();
  context?.signal.addEventListener('abort', abort, { once: true });
  assetControllers.add(controller);
  try {
    assertAsrAssetRequest(request);
    recordAssetRequirement(request);
    if (!context || context.signal.aborted)
      throw new DOMException('Download cancelled.', 'AbortError');

    if (request.metadataOnly) {
      try {
        const cached = await inspectCachedAsrAsset(request.modelId, request.url, {
          allowUnadmitted: !cachedOnlyActivations.has(request.modelId),
        });
        if (cached) {
          response = {
            type: 'asset-response',
            requestId: request.requestId,
            status: cached.status,
            headers: cached.headers,
            bytes: null,
          };
        }
      } catch (cause) {
        warnCache(cause, 'прочитать');
      }
      if (response === undefined && cachedOnlyActivations.has(request.modelId)) {
        throw new Error('Локальный кэш речевой модели неполный.');
      }
    } else {
      try {
        const cached = await readCachedAsrAsset(request.modelId, request.url, {
          allowUnadmitted: !cachedOnlyActivations.has(request.modelId),
        });
        if (cached) {
          const buffer = cached.bytes.buffer.slice(
            cached.bytes.byteOffset,
            cached.bytes.byteOffset + cached.bytes.byteLength,
          ) as ArrayBuffer;
          response = {
            type: 'asset-response',
            requestId: request.requestId,
            status: cached.status,
            headers: cached.headers,
            bytes: buffer,
          };
        }
      } catch (cause) {
        warnCache(cause, 'прочитать');
      }
      if (response === undefined && cachedOnlyActivations.has(request.modelId)) {
        throw new Error('Локальный кэш речевой модели неполный.');
      }
    }

    if (response !== undefined) {
      // Served from the verified persistent cache.
    } else if (request.metadataOnly) {
      response = await getDownloadQueue().transfer(
        context.id,
        `speech-metadata:${request.url}`,
        controller.signal,
        async () => {
          const head = await fetch(request.url, {
            signal: controller.signal,
            credentials: 'omit',
            headers: { Range: 'bytes=0-0' },
          });
          // The metadata API consumes headers only. Cancel even a server's ignored-range 200 body.
          await head.body?.cancel();
          const headers: [string, string][] = [];
          head.headers.forEach((value, key) => {
            if (['content-type', 'content-length', 'content-range'].includes(key))
              headers.push([key, value]);
          });
          const result: AsrAssetResponse = {
            type: 'asset-response',
            requestId: request.requestId,
            status: head.status,
            headers,
            bytes: null,
          };
          try {
            await storeAsrAssetMetadata({
              modelId: request.modelId,
              url: request.url,
              status: result.status,
              headers: result.headers,
            });
          } catch (cause) {
            warnCache(cause, 'сохранить');
          }
          return result;
        },
      );
    } else {
      const data = await downloadWithRetry({
        url: request.url,
        cacheKey: `speech:${ASR_DOWNLOAD_VERSION}:${request.url}`,
        jobId: context.id,
        signal: controller.signal,
        trackProgress: false,
        retryMissingAssets: false,
        onProgress: ({ downloadedBytes, totalBytes }) => {
          const progress =
            assetProgress.get(request.modelId) ??
            new Map<string, { loaded: number; total: number | null }>();
          progress.set(request.url, { loaded: downloadedBytes, total: totalBytes });
          assetProgress.set(request.modelId, progress);
          const items = [...progress.values()];
          // The complete file list is owned by transformers.js; do not invent an aggregate total.
          context.progress(
            items.reduce((sum, item) => sum + item.loaded, 0),
            null,
          );
        },
      });
      try {
        await storeAsrAssetBytes({
          modelId: request.modelId,
          url: request.url,
          bytes: data,
        });
      } catch (cause) {
        warnCache(cause, 'сохранить');
      }
      const buffer = data.buffer.slice(
        data.byteOffset,
        data.byteOffset + data.byteLength,
      ) as ArrayBuffer;
      response = {
        type: 'asset-response',
        requestId: request.requestId,
        status: 200,
        headers: [
          ['content-length', String(data.byteLength)],
          [
            'content-type',
            request.url.endsWith('.json') ? 'application/json' : 'application/octet-stream',
          ],
        ],
        bytes: buffer,
      };
    }
  } catch (cause) {
    const missing = cause instanceof Error && /HTTP 404/u.test(cause.message);
    response = {
      type: 'asset-response',
      requestId: request.requestId,
      status: missing ? 404 : 503,
      headers: [],
      bytes: null,
      ...(missing
        ? {}
        : {
            error: controller.signal.aborted
              ? 'Загрузка отменена.'
              : 'Не удалось скачать файл речевой модели.',
          }),
    };
  } finally {
    context?.signal.removeEventListener('abort', abort);
    assetControllers.delete(controller);
  }
  if (!response) return;
  if (worker === instance) instance.postMessage(response, response.bytes ? [response.bytes] : []);
}

let worker: Worker | null = null;
const activationWaiters = new Map<
  string,
  { resolve: () => void; reject: (error: Error) => void }
>();
const activations = new Map<string, Promise<void>>();
const pendingResults = new Map<
  string,
  { resolve: (output: TranscriptionOutput) => void; reject: (error: Error) => void }
>();
let requestCounter = 0;

function failAll(error: Error): void {
  for (const waiter of activationWaiters.values()) waiter.reject(error);
  activationWaiters.clear();
  activations.clear();
  for (const pending of pendingResults.values()) pending.reject(error);
  pendingResults.clear();
  emit();
}

function stopAsrRuntime(error: Error): void {
  const instance = worker;
  worker = null;
  for (const controller of assetControllers) controller.abort();
  instance?.terminate();
  readyModels.clear();
  cachedOnlyActivations.clear();
  assetRequirements.clear();
  setTranscriptionEngine(null);
  for (const model of ASR_MODELS) reportProgress(model.id, null);
  failAll(error);
}

function workerInstance(): Worker {
  if (worker) return worker;
  const instance = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' });
  instance.onmessage = (event: MessageEvent<AsrWorkerOutMessage>) => {
    const message = event.data;
    switch (message.type) {
      case 'fetch-asset': {
        const work = fetchAsset(instance, message);
        const pending = assetWork.get(message.modelId) ?? new Set<Promise<void>>();
        pending.add(work);
        assetWork.set(message.modelId, pending);
        void work.then(
          () => pending.delete(work),
          () => {
            pending.delete(work);
            failAll(new Error('Не удалось передать файл речевому движку.'));
          },
        );
        break;
      }
      case 'loading':
        reportProgress(message.modelId, message.progress);
        if (message.progress !== null && message.progress >= 1) {
          const context = downloadContexts.get(message.modelId);
          if (context && !context.signal.aborted) context.phase('verifying');
        }
        break;
      case 'ready': {
        void (async () => {
          if (isSupportedAsrModelId(message.modelId)) {
            try {
              await commitAsrModelCacheManifest(
                message.modelId,
                assetRequirementsFor(message.modelId),
              );
            } catch (cause) {
              warnCache(cause, 'зафиксировать');
            }
          }
          if (worker !== instance) return;
          // One worker owns exactly one pipeline. Loading another model replaces the previous one.
          readyModels.clear();
          readyModels.add(message.modelId);
          cachedOnlyActivations.delete(message.modelId);
          reportProgress(message.modelId, null);
          activationWaiters.get(message.modelId)?.resolve();
          activationWaiters.delete(message.modelId);
          selectAsrModel(message.modelId);
          setTranscriptionEngine(makeEngine(instance, message.modelId));
          emit();
        })();
        break;
      }
      case 'load-error': {
        const wasCachedOnly = cachedOnlyActivations.has(message.modelId);
        cachedOnlyActivations.delete(message.modelId);
        assetRequirements.delete(message.modelId);
        if (!wasCachedOnly && isSupportedAsrModelId(message.modelId)) {
          void discardUnadmittedAsrAssets(message.modelId).catch((cause) =>
            warnCache(cause, 'очистить незавершённый'),
          );
        }
        reportProgress(message.modelId, null);
        const waiter = activationWaiters.get(message.modelId);
        waiter?.reject(new Error(message.message));
        activationWaiters.delete(message.modelId);
        emit();
        break;
      }
      case 'result': {
        pendingResults.get(message.requestId)?.resolve({
          text: message.text,
          ...(message.segments?.length ? { segments: message.segments } : {}),
        });
        pendingResults.delete(message.requestId);
        break;
      }
      case 'transcribe-error': {
        pendingResults.get(message.requestId)?.reject(new Error(message.message));
        pendingResults.delete(message.requestId);
        break;
      }
    }
  };
  instance.onerror = () => {
    for (const controller of assetControllers) controller.abort();
    for (const modelId of assetRequirements.keys()) {
      if (isSupportedAsrModelId(modelId) && !cachedOnlyActivations.has(modelId)) {
        void discardUnadmittedAsrAssets(modelId).catch((cause) =>
          warnCache(cause, 'очистить незавершённый'),
        );
      }
    }
    worker = null;
    readyModels.clear();
    cachedOnlyActivations.clear();
    assetRequirements.clear();
    setTranscriptionEngine(null);
    selectAsrModel(null);
    failAll(new Error('Речевой движок остановился с ошибкой.'));
  };
  worker = instance;
  return instance;
}

async function readAudioDurationSeconds(audio: Blob): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const url = URL.createObjectURL(audio);
  const element = document.createElement('audio');
  element.preload = 'metadata';
  try {
    return await new Promise<number | null>((resolve) => {
      let settled = false;
      const finish = (value: number | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        element.removeAttribute('src');
        element.load();
        resolve(value);
      };
      const timeout = window.setTimeout(() => finish(null), 5_000);
      element.onloadedmetadata = () =>
        finish(Number.isFinite(element.duration) && element.duration > 0 ? element.duration : null);
      element.onerror = () => finish(null);
      element.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function decodeToPcm16k(audio: Blob): Promise<Float32Array> {
  const bytes = await audio.arrayBuffer();
  const decodeContext = new OfflineAudioContext(1, 1, TARGET_SAMPLE_RATE);
  const decoded = await decodeContext.decodeAudioData(bytes);
  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
  const resampler = new OfflineAudioContext(1, frames, TARGET_SAMPLE_RATE);
  const source = resampler.createBufferSource();
  source.buffer = decoded;
  source.connect(resampler.destination);
  source.start();
  const rendered = await resampler.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

export interface TranscribeBlobOptions {
  /**
   * True for personal single-voice dictation (notes, worksheets, diary voice notes).
   * Enables optional Fast-DPDFNet noise suppression when opted in and skips multi-speaker
   * diarization; never set for doctor-patient visit recordings.
   */
  readonly singleSpeaker?: boolean;
}

function makeEngine(instance: Worker, modelId: string, options: TranscribeBlobOptions = {}) {
  return async (audio: Blob): Promise<TranscriptionOutput> => {
    if (!readyModels.has(modelId)) throw new Error('Модель не активирована');
    const duration = await readAudioDurationSeconds(audio);
    if (duration !== null && duration > MAX_BROWSER_TRANSCRIPTION_SECONDS) {
      throw new Error(
        'В браузере безопасная расшифровка ограничена 10 минутами на один аудиофайл. Разделите запись на части.',
      );
    }
    let pcm = await decodeToPcm16k(audio);

    if (options.singleSpeaker) {
      pcm = await maybeDenoiseDictationPcm(pcm);
    }

    // Diarization is optional and runs first so the ASR transfer can move the original PCM buffer
    // without keeping a second full recording in WebView memory. It must never make plain ASR fail.
    let speakerRegions: Awaited<ReturnType<typeof diarizeBrowserAudio>> = null;
    if (!options.singleSpeaker) {
      try {
        speakerRegions = await diarizeBrowserAudio(pcm);
      } catch (cause) {
        console.warn(
          cause instanceof Error
            ? `Не удалось разделить спикеров: ${cause.message}`
            : 'Не удалось разделить спикеров.',
        );
      }
    }

    requestCounter += 1;
    const requestId = `asr-${requestCounter}`;
    const promise = new Promise<TranscriptionOutput>((resolve, reject) => {
      pendingResults.set(requestId, { resolve, reject });
    });
    const message: AsrTranscribeMessage = {
      type: 'transcribe',
      requestId,
      audio: pcm,
      modelId,
    };
    instance.postMessage(message satisfies AsrWorkerInMessage, [pcm.buffer]);

    const output = await promise;
    if (!output.segments?.length) return output;
    const speakerTurns = applyOptionalSpeakerRegions(output.segments, speakerRegions);
    return {
      ...output,
      segments: speakerTurns.segments,
      ...(speakerTurns.diarized ? { diarized: true } : {}),
    };
  };
}

/** True while a speech model is loaded in the worker, so audio can be recognised right now. */
export function liveRecognitionReady(): boolean {
  return worker !== null && readyModels.size > 0;
}

/**
 * Recognises one short stretch of speech (mono 16 kHz PCM) with the loaded model, skipping the
 * speaker split: for live text during a recording. The text is returned, never logged.
 */
export async function recogniseLivePcm(pcm: Float32Array): Promise<string> {
  const instance = worker;
  const modelId = [...readyModels][0];
  if (!instance || !modelId) throw new Error('Речевая модель не загружена.');
  requestCounter += 1;
  const requestId = `asr-live-${requestCounter}`;
  const promise = new Promise<TranscriptionOutput>((resolve, reject) => {
    pendingResults.set(requestId, { resolve, reject });
  });
  const message: AsrTranscribeMessage = {
    type: 'transcribe',
    requestId,
    audio: pcm,
    modelId,
    timestamps: false,
  };
  instance.postMessage(message satisfies AsrWorkerInMessage, [pcm.buffer]);
  return (await promise).text;
}

interface ActivateAsrModelOptions {
  readonly cachedOnly?: boolean;
}

/** Loads the model into the worker and registers it as transcription engine. */
export function activateAsrModel(id: string, options: ActivateAsrModelOptions = {}): Promise<void> {
  const inFlight = activations.get(id);
  if (inFlight) return inFlight;
  if (!isSupportedAsrModelId(id)) {
    return Promise.reject(new Error('Модель недоступна в этом рантайме.'));
  }
  const switchingRuntime =
    Boolean(worker) &&
    !readyModels.has(id) &&
    (readyModels.size > 0 || [...activations.keys()].some((activeId) => activeId !== id));
  if (switchingRuntime) {
    stopAsrRuntime(new AsrCancelledError());
    if (selectedAsrModelId() !== id) selectAsrModel(null);
  }
  if (readyModels.has(id)) {
    selectAsrModel(id);
    setTranscriptionEngine(makeEngine(workerInstance(), id));
    return Promise.resolve();
  }
  const descriptor = ASR_MODELS.find((model) => model.id === id);
  assetRequirements.delete(id);
  if (options.cachedOnly) cachedOnlyActivations.add(id);
  else cachedOnlyActivations.delete(id);
  const promise = getDownloadQueue().run(
    {
      id: asrDownloadId(id),
      kind: 'speech',
      title: descriptor?.name ?? 'Речевая модель',
      resume: { kind: 'speech', id, version: ASR_DOWNLOAD_VERSION },
    },
    async (context) => {
      downloadContexts.set(id, context);
      assetProgress.delete(id);
      const abort = (): void => pauseAsrDownloads();
      context.signal.addEventListener('abort', abort, { once: true });
      try {
        await new Promise<void>((resolve, reject) => {
          activationWaiters.set(id, { resolve, reject });
          workerInstance().postMessage({ type: 'load', modelId: id } satisfies AsrWorkerInMessage);
        });
        context.signal.throwIfAborted();
      } finally {
        context.signal.removeEventListener('abort', abort);
        downloadContexts.delete(id);
        // Terminating a worker alone does not abort the host's downloads. Wait for those too.
        await Promise.allSettled([...(assetWork.get(id) ?? [])]);
        assetWork.delete(id);
        assetProgress.delete(id);
      }
    },
    { retry: () => activateAsrModel(id, options) },
  );
  activations.set(id, promise);
  const cleanup = (): void => {
    if (activations.get(id) === promise) activations.delete(id);
    cachedOnlyActivations.delete(id);
    assetRequirements.delete(id);
  };
  void promise.then(cleanup, cleanup);
  return promise;
}

export async function activateSelectedAsrModel(): Promise<boolean> {
  const id = selectedAsrModelId();
  if (!id || !isSupportedAsrModelId(id)) {
    setTranscriptionEngine(null);
    return false;
  }

  let cached = false;
  try {
    cached = await hasCompleteCachedAsrModel(id);
  } catch (cause) {
    warnCache(cause, 'проверить');
  }
  if (!cached) {
    selectAsrModel(null);
    setTranscriptionEngine(null);
    return false;
  }

  try {
    await activateAsrModel(id, { cachedOnly: true });
    return true;
  } catch {
    readyModels.delete(id);
    selectAsrModel(null);
    setTranscriptionEngine(null);
    return false;
  }
}

/** Rejection payload for loads interrupted by `pauseAsrDownloads` — never user-facing. */
export class AsrCancelledError extends Error {
  constructor() {
    super('Загрузка модели отменена.');
    this.name = 'AbortError';
  }
}

/**
 * Stops any in-flight model download by terminating the worker (loaded models
 * die with it). No-op when nothing is loading, so a finished model survives
 * switching selection.
 */
export function pauseAsrDownloads(): void {
  if (!worker || activations.size === 0) return;
  stopAsrRuntime(new AsrCancelledError());
}

export function deactivateAsrModel(): void {
  selectAsrModel(null);
  if (worker) stopAsrRuntime(new AsrCancelledError());
  else {
    readyModels.clear();
    setTranscriptionEngine(null);
    emit();
  }
}

export async function isAsrModelCached(id: string): Promise<boolean> {
  if (!isSupportedAsrModelId(id)) return false;
  try {
    return await hasCompleteCachedAsrModel(id);
  } catch (cause) {
    warnCache(cause, 'проверить');
    return false;
  }
}

export async function removeAsrModel(id: string): Promise<void> {
  if (!isSupportedAsrModelId(id)) throw new Error('Модель недоступна в этом рантайме.');

  const queue = getDownloadQueue();
  const task = queue.get(asrDownloadId(id));
  if (task?.canCancel) await queue.cancel(task.id);

  const selected = selectedAsrModelId() === id;
  const active = selected || readyModels.has(id) || activations.has(id);
  if (active && worker) stopAsrRuntime(new AsrCancelledError());
  readyModels.delete(id);
  if (selected) selectAsrModel(null);

  await deleteCachedAsrModel(id);
  await clearResumableDownloadsByPrefix(
    `speech:${ASR_DOWNLOAD_VERSION}:https://huggingface.co/${id}/resolve/`,
  );
  reportProgress(id, null);
  emit();
}

export function isAsrReady(): boolean {
  const id = selectedAsrModelId();
  return Boolean(id && readyModels.has(id));
}

/** Runs the selected ready model over an audio blob. Throws when no model is active. */
export function transcribeBlob(
  audio: Blob,
  options?: TranscribeBlobOptions,
): Promise<TranscriptionOutput> {
  const id = selectedAsrModelId();
  if (!id || !readyModels.has(id))
    return Promise.reject(new Error('Модель расшифровки не активна.'));
  return makeEngine(workerInstance(), id, options)(audio);
}
