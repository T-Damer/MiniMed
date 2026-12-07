import {
  DPDFNET_ERB_NORM_INIT,
  DPDFNET_FREQ_BINS,
  DPDFNET_HOP_LENGTH,
  DPDFNET_N_FFT,
  DPDFNET_SPEC_NORM_INIT,
  DPDFNET_STATE_SIZE,
} from './speech-denoiser-model';

const N = DPDFNET_N_FFT; // 320 = 5 * 64
const N5 = 5;
const N64 = 64;
const TWO_PI = Math.PI * 2;

// Precomputed 64-point bit-reversal permutation and twiddle factors for radix-2 FFT.
const BIT_REV_64 = new Uint8Array(N64);
for (let i = 0; i < N64; i += 1) {
  let rev = 0;
  let x = i;
  for (let bit = 0; bit < 6; bit += 1) {
    rev = (rev << 1) | (x & 1);
    x >>= 1;
  }
  BIT_REV_64[i] = rev;
}

const COS_320 = new Float64Array(N);
const SIN_320 = new Float64Array(N);
for (let k = 0; k < N; k += 1) {
  const angle = (TWO_PI * k) / N;
  COS_320[k] = Math.cos(angle);
  SIN_320[k] = Math.sin(angle);
}

/** Exact Vorbis analysis/synthesis window of length 320 used by DPDFNet. */
export function makeVorbisWindow(nFft = DPDFNET_N_FFT): Float32Array {
  const win = new Float32Array(nFft);
  for (let i = 0; i < nFft; i += 1) {
    const s = Math.sin((Math.PI * (i + 0.5)) / nFft);
    win[i] = Math.sin(0.5 * Math.PI * s * s);
  }
  return win;
}

/** Initial flat recurrent + normalizer state vector (`[38256]`) for `dpdfnet_baseline_t1_qint8.onnx`. */
export function createInitialDpdfNetState(): Float32Array {
  const state = new Float32Array(DPDFNET_STATE_SIZE);
  for (let i = 0; i < DPDFNET_ERB_NORM_INIT.length; i += 1) {
    state[i] = DPDFNET_ERB_NORM_INIT[i] ?? 0;
  }
  const specOffset = DPDFNET_ERB_NORM_INIT.length;
  for (let i = 0; i < DPDFNET_SPEC_NORM_INIT.length; i += 1) {
    state[specOffset + i] = DPDFNET_SPEC_NORM_INIT[i] ?? 0;
  }
  return state;
}

function reflectIndex(index: number, length: number): number {
  if (length <= 1) return 0;
  let current = index;
  while (current < 0 || current >= length) {
    if (current < 0) current = -current;
    if (current >= length) current = 2 * length - 2 - current;
  }
  return current;
}

/**
 * Reflect-pads 16 kHz mono audio for DPDFNet's centered STFT and 2-frame causal lookahead:
 * 160 samples on the left, at least 480 samples on the right, rounded up to a hop multiple.
 */
export function reflectPadDpdfNet(samples: Float32Array): {
  readonly padded: Float32Array;
  readonly frameCount: number;
} {
  const origLen = samples.length;
  const leftPad = DPDFNET_HOP_LENGTH;
  const minRightPad = 480;
  const minFrames = Math.ceil((origLen + minRightPad) / DPDFNET_HOP_LENGTH);
  const frameCount = Math.max(1, minFrames);
  const totalLen = leftPad + frameCount * DPDFNET_HOP_LENGTH + DPDFNET_HOP_LENGTH;
  const padded = new Float32Array(totalLen);
  for (let i = 0; i < totalLen; i += 1) {
    padded[i] = samples[reflectIndex(i - leftPad, origLen)] ?? 0;
  }
  return { padded, frameCount };
}

/** In-place 64-point complex FFT (`sign = -1` forward, `+1` inverse without 1/N scaling). */
function fft64(re: Float64Array, im: Float64Array, sign: -1 | 1): void {
  for (let i = 0; i < N64; i += 1) {
    const j = BIT_REV_64[i] ?? 0;
    if (j > i) {
      const tr = re[i] ?? 0;
      const ti = im[i] ?? 0;
      re[i] = re[j] ?? 0;
      im[i] = im[j] ?? 0;
      re[j] = tr;
      im[j] = ti;
    }
  }

  for (let size = 2; size <= N64; size <<= 1) {
    const half = size >> 1;
    const step = N / size;
    for (let start = 0; start < N64; start += size) {
      for (let k = 0; k < half; k += 1) {
        const twIdx = k * step;
        const wr = COS_320[twIdx] ?? 1;
        const wi = sign * (SIN_320[twIdx] ?? 0);
        const even = start + k;
        const odd = even + half;
        const or = re[odd] ?? 0;
        const oi = im[odd] ?? 0;
        const vr = wr * or - wi * oi;
        const vi = wr * oi + wi * or;
        const er = re[even] ?? 0;
        const ei = im[even] ?? 0;
        re[even] = er + vr;
        im[even] = ei + vi;
        re[odd] = er - vr;
        im[odd] = ei - vi;
      }
    }
  }
}

/** Reusable scratch buffers for zero-allocation 320-point real FFT / inverse real FFT. */
export interface DpdfNetFftScratch {
  readonly subRe: readonly Float64Array[];
  readonly subIm: readonly Float64Array[];
  readonly fullRe: Float64Array;
  readonly fullIm: Float64Array;
}

export function createDpdfNetFftScratch(): DpdfNetFftScratch {
  const subRe: Float64Array[] = [];
  const subIm: Float64Array[] = [];
  for (let p = 0; p < N5; p += 1) {
    subRe.push(new Float64Array(N64));
    subIm.push(new Float64Array(N64));
  }
  return {
    subRe,
    subIm,
    fullRe: new Float64Array(N),
    fullIm: new Float64Array(N),
  };
}

/**
 * Exact 320-point real forward FFT (`numpy.fft.rfft(frame, n=320)`).
 * Writes 161 interleaved `(real, imag)` float32 pairs into `outSpec` (`length >= 322`).
 */
export function rfft320(
  frame: Float32Array,
  outSpec: Float32Array,
  scratch: DpdfNetFftScratch,
): void {
  for (let p = 0; p < N5; p += 1) {
    const re = scratch.subRe[p] as Float64Array;
    const im = scratch.subIm[p] as Float64Array;
    for (let m = 0; m < N64; m += 1) {
      re[m] = frame[m * N5 + p] ?? 0;
      im[m] = 0;
    }
    fft64(re, im, -1);
  }

  // Combine 5 × 64-point sub-DFTs for bins k = 0..160.
  for (let k = 0; k < DPDFNET_FREQ_BINS; k += 1) {
    const k64 = k & 63;
    let sumRe = 0;
    let sumIm = 0;
    for (let p = 0; p < N5; p += 1) {
      const twIdx = (p * k) % N;
      const wr = COS_320[twIdx] ?? 1;
      const wi = -(SIN_320[twIdx] ?? 0);
      const xr = (scratch.subRe[p] as Float64Array)[k64] ?? 0;
      const xi = (scratch.subIm[p] as Float64Array)[k64] ?? 0;
      sumRe += wr * xr - wi * xi;
      sumIm += wr * xi + wi * xr;
    }
    outSpec[2 * k] = sumRe;
    outSpec[2 * k + 1] = sumIm;
  }
}

/**
 * Exact 320-point real inverse FFT (`numpy.fft.irfft(spec, n=320)`).
 * Reads 161 interleaved `(real, imag)` float32 pairs from `spec` and writes 320 time-domain samples
 * into `outFrame`.
 */
export function irfft320(
  spec: Float32Array,
  outFrame: Float32Array,
  scratch: DpdfNetFftScratch,
): void {
  const fullRe = scratch.fullRe;
  const fullIm = scratch.fullIm;
  fullRe[0] = spec[0] ?? 0;
  fullIm[0] = 0;
  fullRe[160] = spec[320] ?? 0;
  fullIm[160] = 0;
  for (let k = 1; k < 160; k += 1) {
    const re = spec[2 * k] ?? 0;
    const im = spec[2 * k + 1] ?? 0;
    fullRe[k] = re;
    fullIm[k] = im;
    fullRe[N - k] = re;
    fullIm[N - k] = -im;
  }

  for (let p = 0; p < N5; p += 1) {
    const re = scratch.subRe[p] as Float64Array;
    const im = scratch.subIm[p] as Float64Array;
    for (let m = 0; m < N64; m += 1) {
      const idx = m * N5 + p;
      re[m] = fullRe[idx] ?? 0;
      im[m] = fullIm[idx] ?? 0;
    }
    fft64(re, im, 1);
  }

  const invN = 1 / N;
  for (let n = 0; n < N; n += 1) {
    const n64 = n & 63;
    let sumRe = 0;
    for (let p = 0; p < N5; p += 1) {
      const twIdx = (p * n) % N;
      const wr = COS_320[twIdx] ?? 1;
      const wi = SIN_320[twIdx] ?? 0;
      const xr = (scratch.subRe[p] as Float64Array)[n64] ?? 0;
      const xi = (scratch.subIm[p] as Float64Array)[n64] ?? 0;
      sumRe += wr * xr - wi * xi;
    }
    outFrame[n] = sumRe * invN;
  }
}
