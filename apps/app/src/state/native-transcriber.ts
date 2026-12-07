import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import type {
  NativeRecordingResult,
  NativeTranscriptionModelStatus,
  NativeTranscriptionProgress,
  NativeTranscriptionResult,
} from '@localmed/contracts';
import {
  NativeRecordingResultSchema,
  NativeTranscriptionProgressSchema,
  NativeTranscriptionResultSchema,
} from '@localmed/contracts';

import {
  NATIVE_TRANSCRIPTION_MODEL_BYTES,
  NATIVE_TRANSCRIPTION_MODELS,
  type NativeTranscriptionModelArtifact,
} from '@/features/asr/native-transcription-models';
import { DPDFNET_SAMPLE_RATE, SPEECH_DENOISER_MODEL } from '@/features/asr/speech-denoiser-model';
import {
  type MicrophoneOsPermission,
  microphonePermissionFromNative,
} from '@/features/conversations/microphone-access';
import { downloadFileWithRetry } from '@/features/network/download-retry';

interface NativePermissionStatus {
  readonly microphone?: 'prompt' | 'prompt-with-rationale' | 'granted' | 'denied';
}

interface NativeModelInspection {
  readonly valid: boolean;
  readonly sizeBytes: number;
}

interface LocalMedTranscriberPlugin {
  inspectModel(options: {
    readonly fileName: string;
    readonly expectedBytes: number;
    readonly expectedSha256: string;
  }): Promise<NativeModelInspection>;
  installModelFile(options: {
    readonly fileName: string;
    readonly sourcePath: string;
    readonly expectedBytes: number;
    readonly expectedSha256: string;
  }): Promise<NativeModelInspection>;
  removeOptionalModel(options: {
    readonly fileName: string;
  }): Promise<{ readonly removed?: boolean }>;
  startRecording(): Promise<void>;
  stopRecording(): Promise<unknown>;
  transcribe(options: { readonly filePath: string }): Promise<unknown>;
  recognizePcm(options: {
    readonly pcm: string;
    readonly denoise?: boolean;
  }): Promise<{ readonly text?: unknown }>;
  denoisePcm(options: { readonly pcm: string }): Promise<{ readonly pcm?: unknown }>;
  prepareSpeech(): Promise<void>;
  deleteRecording(options: { readonly filePath: string }): Promise<void>;
  openAppSettings(): Promise<void>;
  microphoneStatusAfterRefusal(): Promise<NativePermissionStatus>;
  checkPermissions(): Promise<NativePermissionStatus>;
  requestPermissions(options?: {
    readonly permissions?: readonly ['microphone'];
  }): Promise<NativePermissionStatus>;
  addListener(
    eventName: 'transcriptionProgress',
    listenerFunc: (progress: unknown) => void,
  ): Promise<PluginListenerHandle>;
}

const localMedTranscriber = registerPlugin<LocalMedTranscriberPlugin>('LocalMedTranscriber');

function assertNativeTranscriber(): void {
  if (Capacitor.getPlatform() !== 'android') {
    throw new Error('Запись с локальным распознаванием пока доступна только в Android-приложении.');
  }
}

async function inspectArtifact(
  artifact: NativeTranscriptionModelArtifact,
): Promise<NativeModelInspection> {
  return localMedTranscriber.inspectModel({
    fileName: artifact.fileName,
    expectedBytes: artifact.expectedBytes,
    expectedSha256: artifact.expectedSha256,
  });
}

export function isNativeTranscriberAvailable(): boolean {
  return Capacitor.getPlatform() === 'android';
}

/** The Android app carries the GigaAM recogniser (the models may still need a download). */
export function isNativeSpeechSupported(): boolean {
  return isNativeTranscriberAvailable() && Capacitor.isPluginAvailable('LocalMedTranscriber');
}

/** Mono samples in [-1, 1] as base64 of little-endian 16-bit PCM, the bridge's format. */
export function pcm16Base64(samples: Float32Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const value = Math.max(-1, Math.min(1, samples[index] ?? 0));
    view.setInt16(index * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true);
  }
  let binary = '';
  const CHUNK = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

/** Inverse of `pcm16Base64`: base64 of little-endian 16-bit PCM to mono samples in [-1, 1]. */
export function pcm16FromBase64(encoded: string): Float32Array {
  const binary = atob(encoded);
  const byteLength = binary.length;
  if (byteLength % 2 !== 0) {
    throw new Error('Некорректная длина очищенного аудио.');
  }
  const bytes = new Uint8Array(byteLength);
  for (let index = 0; index < byteLength; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(byteLength / 2);
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = view.getInt16(index * 2, true) / 0x8000;
  }
  return samples;
}

const MAX_NATIVE_DENOISE_CHUNK_SAMPLES = 90 * DPDFNET_SAMPLE_RATE;

/**
 * Recognises one stretch of speech (16 kHz mono) with the native GigaAM v3 model. The text is
 * returned, never logged.
 */
export async function recogniseNativePcm(
  samples: Float32Array,
  options?: { readonly denoise?: boolean },
): Promise<string> {
  assertNativeTranscriber();
  const result = await localMedTranscriber.recognizePcm({
    pcm: pcm16Base64(samples),
    ...(options?.denoise ? { denoise: true } : {}),
  });
  return typeof result.text === 'string' ? result.text : '';
}

/** True when the optional Fast-DPDFNet speech denoiser model is installed and checksum-verified. */
export async function isNativeDenoiserInstalled(): Promise<boolean> {
  if (!isNativeSpeechSupported()) return false;
  const inspection = await localMedTranscriber.inspectModel({
    fileName: SPEECH_DENOISER_MODEL.fileName,
    expectedBytes: SPEECH_DENOISER_MODEL.expectedBytes,
    expectedSha256: SPEECH_DENOISER_MODEL.expectedSha256,
  });
  return inspection.valid;
}

/** Downloads, verifies and installs the optional Fast-DPDFNet model for Android single-voice dictation. */
export async function ensureNativeDenoiserModel(
  onProgress?: (progress: { readonly bytesReady: number; readonly bytesTotal: number }) => void,
): Promise<boolean> {
  assertNativeTranscriber();
  if (await isNativeDenoiserInstalled()) {
    onProgress?.({
      bytesReady: SPEECH_DENOISER_MODEL.expectedBytes,
      bytesTotal: SPEECH_DENOISER_MODEL.expectedBytes,
    });
    return true;
  }
  await downloadFileWithRetry(
    {
      url: SPEECH_DENOISER_MODEL.url,
      cacheKey: `native-denoiser:${SPEECH_DENOISER_MODEL.id}:${SPEECH_DENOISER_MODEL.expectedSha256}`,
      expectedBytes: SPEECH_DENOISER_MODEL.expectedBytes,
      onProgress: (progress) =>
        onProgress?.({
          bytesReady: progress.downloadedBytes,
          bytesTotal: SPEECH_DENOISER_MODEL.expectedBytes,
        }),
    },
    async (file) => {
      const installed = await localMedTranscriber.installModelFile({
        fileName: SPEECH_DENOISER_MODEL.fileName,
        sourcePath: file.filePath,
        expectedBytes: SPEECH_DENOISER_MODEL.expectedBytes,
        expectedSha256: SPEECH_DENOISER_MODEL.expectedSha256,
      });
      if (!installed.valid) {
        throw new Error('Не удалось проверить модель шумоподавления.');
      }
    },
  );
  return isNativeDenoiserInstalled();
}

/** Removes the optional Fast-DPDFNet speech denoiser model from Android storage. */
export async function removeNativeDenoiserModel(): Promise<void> {
  assertNativeTranscriber();
  await localMedTranscriber.removeOptionalModel({ fileName: SPEECH_DENOISER_MODEL.fileName });
}

/**
 * Denoises single-speaker 16 kHz mono PCM through sherpa-onnx's native Fast-DPDFNet denoiser.
 * Long clips are split into bounded chunks within the native bridge limit.
 */
export async function denoiseNativePcm(samples: Float32Array): Promise<Float32Array> {
  assertNativeTranscriber();
  if (samples.length === 0) return samples;
  if (samples.length <= MAX_NATIVE_DENOISE_CHUNK_SAMPLES) {
    const result = await localMedTranscriber.denoisePcm({ pcm: pcm16Base64(samples) });
    if (typeof result.pcm !== 'string') {
      throw new Error('Нативный модуль не вернул очищенное аудио.');
    }
    return pcm16FromBase64(result.pcm);
  }
  const output = new Float32Array(samples.length);
  for (let offset = 0; offset < samples.length; offset += MAX_NATIVE_DENOISE_CHUNK_SAMPLES) {
    const end = Math.min(samples.length, offset + MAX_NATIVE_DENOISE_CHUNK_SAMPLES);
    const slice = samples.subarray(offset, end);
    const result = await localMedTranscriber.denoisePcm({ pcm: pcm16Base64(slice) });
    if (typeof result.pcm !== 'string') {
      throw new Error('Нативный модуль не вернул очищенное аудио.');
    }
    const clean = pcm16FromBase64(result.pcm);
    const copyLen = Math.min(clean.length, end - offset);
    output.set(clean.subarray(0, copyLen), offset);
  }
  return output;
}

/**
 * Loads the native speech model ahead of the first stretch of a recording (about 3 s on a phone,
 * which the first words otherwise wait for). A model that is not installed yet is not an error
 * here: the first stretch reports it.
 */
export function warmNativeSpeech(): void {
  if (!isNativeSpeechSupported()) return;
  localMedTranscriber.prepareSpeech().catch((cause: unknown) => {
    console.warn('The native speech model was not loaded ahead of the recording.', cause);
  });
}

export async function getNativeTranscriptionModelStatus(): Promise<NativeTranscriptionModelStatus> {
  assertNativeTranscriber();
  const inspections = await Promise.all(NATIVE_TRANSCRIPTION_MODELS.map(inspectArtifact));
  const missingFiles = NATIVE_TRANSCRIPTION_MODELS.flatMap((artifact, index) =>
    inspections[index]?.valid ? [] : [artifact.fileName],
  );
  const bytesReady = inspections.reduce(
    (total, inspection, index) =>
      total + (inspection.valid ? (NATIVE_TRANSCRIPTION_MODELS[index]?.expectedBytes ?? 0) : 0),
    0,
  );
  return {
    ready: missingFiles.length === 0,
    missingFiles,
    bytesReady,
    bytesTotal: NATIVE_TRANSCRIPTION_MODEL_BYTES,
  };
}

export async function ensureNativeTranscriptionModels(
  onProgress?: (progress: { readonly bytesReady: number; readonly bytesTotal: number }) => void,
): Promise<NativeTranscriptionModelStatus> {
  assertNativeTranscriber();
  let completedBytes = 0;
  for (const artifact of NATIVE_TRANSCRIPTION_MODELS) {
    if ((await inspectArtifact(artifact)).valid) {
      completedBytes += artifact.expectedBytes;
      onProgress?.({ bytesReady: completedBytes, bytesTotal: NATIVE_TRANSCRIPTION_MODEL_BYTES });
      continue;
    }
    await downloadFileWithRetry(
      {
        url: artifact.url,
        cacheKey: `native-transcription:${artifact.id}:${artifact.expectedSha256}`,
        expectedBytes: artifact.expectedBytes,
        onProgress: (progress) =>
          onProgress?.({
            bytesReady: completedBytes + progress.downloadedBytes,
            bytesTotal: NATIVE_TRANSCRIPTION_MODEL_BYTES,
          }),
      },
      async (file) => {
        const installed = await localMedTranscriber.installModelFile({
          fileName: artifact.fileName,
          sourcePath: file.filePath,
          expectedBytes: artifact.expectedBytes,
          expectedSha256: artifact.expectedSha256,
        });
        if (!installed.valid) {
          throw new Error(`Не удалось проверить модель распознавания «${artifact.fileName}».`);
        }
      },
    );
    completedBytes += artifact.expectedBytes;
  }
  return getNativeTranscriptionModelStatus();
}

/**
 * The Android microphone permission right after a refusal. Capacitor's checkPermissions reports
 * `prompt` for a permission the WebView's own request has already been refused for good, so the
 * native side answers from the OS (granted / still askable / refused for good). `unknown`
 * outside the Android app.
 */
export async function readNativeMicrophonePermission(): Promise<MicrophoneOsPermission> {
  if (!isNativeTranscriberAvailable()) return 'unknown';
  return microphonePermissionFromNative(
    (await localMedTranscriber.microphoneStatusAfterRefusal()).microphone,
  );
}

/** Asks Android for the microphone when it is not granted yet; returns the resulting state. */
export async function requestNativeMicrophonePermission(): Promise<MicrophoneOsPermission> {
  assertNativeTranscriber();
  const current = microphonePermissionFromNative(
    (await localMedTranscriber.checkPermissions()).microphone,
  );
  if (current === 'granted') return current;
  const requested = microphonePermissionFromNative(
    (await localMedTranscriber.requestPermissions({ permissions: ['microphone'] })).microphone,
  );
  return requested === 'granted' ? requested : readNativeMicrophonePermission();
}

export async function openNativeAppSettings(): Promise<void> {
  assertNativeTranscriber();
  await localMedTranscriber.openAppSettings();
}

export async function startNativeRecording(): Promise<void> {
  assertNativeTranscriber();
  await localMedTranscriber.startRecording();
}

export async function stopNativeRecording(): Promise<NativeRecordingResult> {
  assertNativeTranscriber();
  return NativeRecordingResultSchema.parse(await localMedTranscriber.stopRecording());
}

export async function transcribeNativeRecording(
  filePath: string,
): Promise<NativeTranscriptionResult> {
  assertNativeTranscriber();
  if (!filePath.trim()) throw new Error('Путь к аудиозаписи пуст.');
  return NativeTranscriptionResultSchema.parse(await localMedTranscriber.transcribe({ filePath }));
}

export async function watchNativeTranscription(
  listener: (progress: NativeTranscriptionProgress) => void,
): Promise<PluginListenerHandle> {
  assertNativeTranscriber();
  return localMedTranscriber.addListener('transcriptionProgress', (value) => {
    const parsed = NativeTranscriptionProgressSchema.safeParse(value);
    if (parsed.success) listener(parsed.data);
  });
}

/** Reads a finished visit recording through the WebView file bridge (no base64 over the bridge). */
export async function readNativeRecording(filePath: string): Promise<Uint8Array> {
  assertNativeTranscriber();
  const response = await fetch(Capacitor.convertFileSrc(filePath));
  if (!response.ok) throw new Error('Не удалось прочитать аудиозапись.');
  return new Uint8Array(await response.arrayBuffer());
}

export async function deleteNativeRecording(filePath: string): Promise<void> {
  assertNativeTranscriber();
  await localMedTranscriber.deleteRecording({ filePath });
}
