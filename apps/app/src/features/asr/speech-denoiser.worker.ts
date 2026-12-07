import * as ort from 'onnxruntime-web';
import { pinOrtWasmFiles } from '@/features/onnx/ort-wasm-paths';
import {
  createDpdfNetFftScratch,
  createInitialDpdfNetState,
  irfft320,
  makeVorbisWindow,
  reflectPadDpdfNet,
  rfft320,
} from './dpdfnet-dsp';
import {
  DPDFNET_FREQ_BINS,
  DPDFNET_HOP_LENGTH,
  DPDFNET_LOOKAHEAD_SAMPLES,
  DPDFNET_N_FFT,
  DPDFNET_STATE_SIZE,
} from './speech-denoiser-model';

export interface DenoiserRunMessage {
  readonly type: 'denoise';
  readonly requestId: string;
  readonly audio: Float32Array;
  readonly modelBytes?: ArrayBuffer;
}

export type SpeechDenoiserWorkerInMessage = DenoiserRunMessage;

export interface DenoiserResultMessage {
  readonly type: 'result';
  readonly requestId: string;
  readonly audio: Float32Array;
}

export interface DenoiserErrorMessage {
  readonly type: 'error';
  readonly requestId: string;
  readonly message: string;
}

export type SpeechDenoiserWorkerOutMessage = DenoiserResultMessage | DenoiserErrorMessage;

pinOrtWasmFiles(ort.env as Parameters<typeof pinOrtWasmFiles>[0]);

let cachedSession: ort.InferenceSession | null = null;
const vorbisWindow = makeVorbisWindow(DPDFNET_N_FFT);
const fftScratch = createDpdfNetFftScratch();

async function getSession(modelBytes?: ArrayBuffer): Promise<ort.InferenceSession> {
  if (cachedSession) return cachedSession;
  if (!modelBytes) {
    throw new Error('Модель шумоподавления не передана в обработчик.');
  }
  cachedSession = await ort.InferenceSession.create(new Uint8Array(modelBytes), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return cachedSession;
}

async function denoisePcm16k(
  session: ort.InferenceSession,
  samples: Float32Array,
): Promise<Float32Array> {
  const origLen = samples.length;
  if (origLen === 0) return new Float32Array(0);

  const { padded, frameCount } = reflectPadDpdfNet(samples);
  const frameBuf = new Float32Array(DPDFNET_N_FFT);
  const specBuf = new Float32Array(DPDFNET_FREQ_BINS * 2);
  const timeBuf = new Float32Array(DPDFNET_N_FFT);
  const ola = new Float32Array((frameCount + 1) * DPDFNET_HOP_LENGTH);

  let stateTensor: ort.Tensor = new ort.Tensor('float32', createInitialDpdfNetState(), [
    DPDFNET_STATE_SIZE,
  ]);
  const specTensor = new ort.Tensor('float32', specBuf, [1, 1, DPDFNET_FREQ_BINS, 2]);

  for (let frameIdx = 0; frameIdx < frameCount; frameIdx += 1) {
    const start = frameIdx * DPDFNET_HOP_LENGTH;
    for (let i = 0; i < DPDFNET_N_FFT; i += 1) {
      frameBuf[i] = (padded[start + i] ?? 0) * (vorbisWindow[i] ?? 0);
    }
    rfft320(frameBuf, specBuf, fftScratch);

    const outputs = await session.run({
      spec: specTensor,
      state_in: stateTensor,
    });
    const specOut = outputs['spec_e'];
    const stateOut = outputs['state_out'];
    if (!specOut || !stateOut) {
      throw new Error('Модель шумоподавления вернула неполный результат.');
    }
    stateTensor = stateOut;

    irfft320(specOut.data as Float32Array, timeBuf, fftScratch);
    for (let i = 0; i < DPDFNET_N_FFT; i += 1) {
      ola[start + i] = (ola[start + i] ?? 0) + (timeBuf[i] ?? 0) * (vorbisWindow[i] ?? 0);
    }
  }

  const output = new Float32Array(origLen);
  const available = Math.max(0, Math.min(origLen, ola.length - DPDFNET_LOOKAHEAD_SAMPLES));
  output.set(ola.subarray(DPDFNET_LOOKAHEAD_SAMPLES, DPDFNET_LOOKAHEAD_SAMPLES + available));
  return output;
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = async (event: MessageEvent<SpeechDenoiserWorkerInMessage>) => {
    const message = event.data;
    try {
      const session = await getSession(message.modelBytes);
      const clean = await denoisePcm16k(session, message.audio);
      self.postMessage(
        {
          type: 'result',
          requestId: message.requestId,
          audio: clean,
        } satisfies SpeechDenoiserWorkerOutMessage,
        { transfer: [clean.buffer] },
      );
    } catch (cause) {
      self.postMessage({
        type: 'error',
        requestId: message.requestId,
        message: cause instanceof Error ? cause.message : 'Не удалось очистить речь от шума.',
      } satisfies SpeechDenoiserWorkerOutMessage);
    }
  };
}
