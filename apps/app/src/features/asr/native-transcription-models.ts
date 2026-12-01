export type NativeAsrEngineId = 'gigaam-v3' | 'parakeet-tdt-0.6b-v3';

export interface NativeTranscriptionModelArtifact {
  readonly id:
    | 'gigaam-encoder'
    | 'gigaam-decoder'
    | 'gigaam-joiner'
    | 'gigaam-tokens'
    | 'parakeet-v3-encoder'
    | 'parakeet-v3-decoder'
    | 'parakeet-v3-joiner'
    | 'parakeet-v3-tokens'
    | 'pyannote-segmentation'
    | 'campplus-speaker';
  readonly fileName: string;
  readonly url: string;
  readonly expectedBytes: number;
  readonly expectedSha256: string;
  readonly license: 'MIT' | 'Apache-2.0' | 'CC-BY-4.0';
  readonly source: string;
}

const GIGAAM_V3_RNNT_REV = 'a6039be7cee829a9044a69ac0ebaf1c191217c97';
const GIGAAM_V3_RNNT_SOURCE =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-transducer-punct-giga-am-v3-russian-2025-12-16';

const PARAKEET_TDT_V3_REV = 'ed5d745623472f97cfc2e6c2916ee248798fc5a8';
const PARAKEET_TDT_V3_SOURCE =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8';

export const NATIVE_TRANSCRIPTION_MODELS: readonly NativeTranscriptionModelArtifact[] = [
  {
    id: 'gigaam-encoder',
    fileName: 'gigaam-v3-rnnt-punct.encoder.int8.onnx',
    url: `${GIGAAM_V3_RNNT_SOURCE}/resolve/${GIGAAM_V3_RNNT_REV}/encoder.int8.onnx?download=true`,
    expectedBytes: 224_570_820,
    expectedSha256: '369f35a71bf288d3b8e0391fabd8dba5f2314088d440bca474056b7b4b6e66bf',
    license: 'MIT',
    source: GIGAAM_V3_RNNT_SOURCE,
  },
  {
    id: 'gigaam-decoder',
    fileName: 'gigaam-v3-rnnt-punct.decoder.onnx',
    url: `${GIGAAM_V3_RNNT_SOURCE}/resolve/${GIGAAM_V3_RNNT_REV}/decoder.onnx?download=true`,
    expectedBytes: 4_600_132,
    expectedSha256: '38fc7475443ea2a26f63211ca350f73ac50fff824ab7a3876ee2bd610c53bbc4',
    license: 'MIT',
    source: GIGAAM_V3_RNNT_SOURCE,
  },
  {
    id: 'gigaam-joiner',
    fileName: 'gigaam-v3-rnnt-punct.joiner.onnx',
    url: `${GIGAAM_V3_RNNT_SOURCE}/resolve/${GIGAAM_V3_RNNT_REV}/joiner.onnx?download=true`,
    expectedBytes: 2_712_896,
    expectedSha256: '602ff7017a93311aad34df1437c8d7f49911353c13d6eae7a6ee7b041339465c',
    license: 'MIT',
    source: GIGAAM_V3_RNNT_SOURCE,
  },
  {
    id: 'gigaam-tokens',
    fileName: 'gigaam-v3-rnnt-punct.tokens.txt',
    url: `${GIGAAM_V3_RNNT_SOURCE}/resolve/${GIGAAM_V3_RNNT_REV}/tokens.txt?download=true`,
    expectedBytes: 13_354,
    expectedSha256: '39abae20e692998290c574e606f11a9edef2902a1995463fcff63d1490cf22b7',
    license: 'MIT',
    source: GIGAAM_V3_RNNT_SOURCE,
  },
  {
    id: 'pyannote-segmentation',
    fileName: 'pyannote-segmentation-3.0.int8.onnx',
    url: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.int8.onnx?download=true',
    expectedBytes: 1_540_506,
    expectedSha256: 'd582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d',
    license: 'MIT',
    source: 'https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0',
  },
  {
    id: 'campplus-speaker',
    fileName: 'campplus-voxceleb-16k.onnx',
    url: 'https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/8be2a75c9ed7a590538b268e46fbb65e1aa9d208/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx?download=true',
    expectedBytes: 29_596_978,
    expectedSha256: '357a834f702b80161e5b981182c038e18553c1f2ca752ed6cec2052365d4129b',
    license: 'Apache-2.0',
    source: 'https://huggingface.co/csukuangfj/speaker-embedding-models',
  },
] as const;

export const NATIVE_TRANSCRIPTION_MODEL_BYTES = NATIVE_TRANSCRIPTION_MODELS.reduce(
  (total, artifact) => total + artifact.expectedBytes,
  0,
);

/**
 * NVIDIA Parakeet TDT 0.6B v3 (INT8, 25 European languages including Russian, native punctuation)
 * packaged for sherpa-onnx transducer inference on native Android / desktop runtimes.
 */
export const PARAKEET_TDT_V3_MODELS: readonly NativeTranscriptionModelArtifact[] = [
  {
    id: 'parakeet-v3-encoder',
    fileName: 'parakeet-tdt-0.6b-v3.encoder.int8.onnx',
    url: `${PARAKEET_TDT_V3_SOURCE}/resolve/${PARAKEET_TDT_V3_REV}/encoder.int8.onnx?download=true`,
    expectedBytes: 652_282_294,
    expectedSha256: '1afbe69c1ffdabee94755f42e4daf1d93549131a3da11356bda84fcef0f2c479',
    license: 'CC-BY-4.0',
    source: PARAKEET_TDT_V3_SOURCE,
  },
  {
    id: 'parakeet-v3-decoder',
    fileName: 'parakeet-tdt-0.6b-v3.decoder.int8.onnx',
    url: `${PARAKEET_TDT_V3_SOURCE}/resolve/${PARAKEET_TDT_V3_REV}/decoder.int8.onnx?download=true`,
    expectedBytes: 11_845_274,
    expectedSha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5',
    license: 'CC-BY-4.0',
    source: PARAKEET_TDT_V3_SOURCE,
  },
  {
    id: 'parakeet-v3-joiner',
    fileName: 'parakeet-tdt-0.6b-v3.joiner.int8.onnx',
    url: `${PARAKEET_TDT_V3_SOURCE}/resolve/${PARAKEET_TDT_V3_REV}/joiner.int8.onnx?download=true`,
    expectedBytes: 6_355_277,
    expectedSha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98',
    license: 'CC-BY-4.0',
    source: PARAKEET_TDT_V3_SOURCE,
  },
  {
    id: 'parakeet-v3-tokens',
    fileName: 'parakeet-tdt-0.6b-v3.tokens.txt',
    url: `${PARAKEET_TDT_V3_SOURCE}/resolve/${PARAKEET_TDT_V3_REV}/tokens.txt?download=true`,
    expectedBytes: 93_939,
    expectedSha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
    license: 'CC-BY-4.0',
    source: PARAKEET_TDT_V3_SOURCE,
  },
] as const;

export const PARAKEET_TDT_V3_MODEL_BYTES = PARAKEET_TDT_V3_MODELS.reduce(
  (total, artifact) => total + artifact.expectedBytes,
  0,
);

/** Returns the complete sherpa-onnx artifact bundle (ASR + speaker diarization) for the chosen engine. */
export function nativeModelsForEngine(
  engine: NativeAsrEngineId,
): readonly NativeTranscriptionModelArtifact[] {
  if (engine === 'gigaam-v3') return NATIVE_TRANSCRIPTION_MODELS;
  const diarization = NATIVE_TRANSCRIPTION_MODELS.filter(
    (artifact) => artifact.id === 'pyannote-segmentation' || artifact.id === 'campplus-speaker',
  );
  return [...PARAKEET_TDT_V3_MODELS, ...diarization];
}
