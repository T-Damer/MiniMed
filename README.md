# MiniMed speech denoiser (Fast-DPDFNet)

On-device single-speaker speech enhancement model for personal voice dictation in MiniMed.
Optimised from [Ceva-IP/DPDFNet](https://github.com/ceva-ip/DPDFNet) (`dpdfnet_baseline.onnx`,
Apache-2.0) using [suyash-singh101/fast-dpdfnet](https://github.com/suyash-singh101/fast-dpdfnet)
(Apache-2.0, `optimize --model baseline`).

| File | Size (bytes) | SHA-256 |
|---|---|---|
| `models/speech-denoiser/dpdfnet_baseline_t1_qint8.onnx` | 2896114 | `6079c2011a2cb6e09c14d2f5a3dc54964acadb463f3c563458d31cc892bce444` |

- Sample rate: 16 kHz mono (`n_fft=320`, `hop_length=160`, Vorbis window).
- Drop-in compatible with `sherpa-onnx` `OfflineSpeechDenoiserDpdfNetModelConfig` (Android) and
  `onnxruntime-web` (Web/PWA).
- License: Apache License 2.0 (Ceva, Inc. & suyash-singh101).
