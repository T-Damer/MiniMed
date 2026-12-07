import { describe, expect, it } from 'vitest';

import {
  createDpdfNetFftScratch,
  createInitialDpdfNetState,
  irfft320,
  makeVorbisWindow,
  reflectPadDpdfNet,
  rfft320,
} from './dpdfnet-dsp';
import {
  DPDFNET_ERB_NORM_INIT,
  DPDFNET_FREQ_BINS,
  DPDFNET_HOP_LENGTH,
  DPDFNET_N_FFT,
  DPDFNET_SPEC_NORM_INIT,
  DPDFNET_STATE_SIZE,
} from './speech-denoiser-model';

describe('dpdfnet-dsp', () => {
  it('builds a symmetric Vorbis analysis/synthesis window whose squared overlap-add equals 1', () => {
    const win = makeVorbisWindow(DPDFNET_N_FFT);
    expect(win).toHaveLength(DPDFNET_N_FFT);
    for (let i = 0; i < DPDFNET_HOP_LENGTH; i += 1) {
      const left = win[i] ?? 0;
      const mirror = win[DPDFNET_N_FFT - 1 - i] ?? 0;
      expect(left).toBeCloseTo(mirror, 6);
      const right = win[i + DPDFNET_HOP_LENGTH] ?? 0;
      expect(left * left + right * right).toBeCloseTo(1, 5);
    }
  });

  it('initialises DPDFNet recurrent state with pinned ERB and spectrum normalisers', () => {
    const state = createInitialDpdfNetState();
    expect(state).toHaveLength(DPDFNET_STATE_SIZE);
    expect(state[0]).toBeCloseTo(DPDFNET_ERB_NORM_INIT[0] ?? 0, 5);
    expect(state[31]).toBeCloseTo(DPDFNET_ERB_NORM_INIT[31] ?? 0, 5);
    expect(state[32]).toBeCloseTo(DPDFNET_SPEC_NORM_INIT[0] ?? 0, 6);
    expect(state[127]).toBeCloseTo(DPDFNET_SPEC_NORM_INIT[95] ?? 0, 6);
    expect(state[128]).toBe(0);
    expect(state[DPDFNET_STATE_SIZE - 1]).toBe(0);
  });

  it('reflect-pads short and multi-frame clips cleanly without NaN or out-of-bounds reads', () => {
    for (const length of [1, 17, 160, 1600]) {
      const input = new Float32Array(length);
      for (let i = 0; i < length; i += 1) input[i] = (i + 1) / (length + 1);
      const { padded, frameCount } = reflectPadDpdfNet(input);
      expect(frameCount).toBeGreaterThanOrEqual(4);
      expect(padded.length).toBe(DPDFNET_HOP_LENGTH + (frameCount + 1) * DPDFNET_HOP_LENGTH);
      for (let i = 0; i < length; i += 1) {
        expect(padded[DPDFNET_HOP_LENGTH + i]).toBeCloseTo(input[i] ?? 0, 6);
      }
      expect(padded.every((sample) => Number.isFinite(sample))).toBe(true);
    }
  });

  it('matches exact 320-point real FFT / inverse FFT roundtrip and pure cosine bin', () => {
    const scratch = createDpdfNetFftScratch();
    const signal = new Float32Array(DPDFNET_N_FFT);
    for (let n = 0; n < DPDFNET_N_FFT; n += 1) {
      signal[n] =
        0.5 +
        0.8 * Math.cos((2 * Math.PI * 12 * n) / DPDFNET_N_FFT) -
        0.3 * Math.sin((2 * Math.PI * 53 * n) / DPDFNET_N_FFT);
    }

    const spec = new Float32Array(DPDFNET_FREQ_BINS * 2);
    const restored = new Float32Array(DPDFNET_N_FFT);
    rfft320(signal, spec, scratch);

    // DC bin = 0.5 * 320 = 160, cosine bin 12 real = 0.8 * 160 = 128, sine bin 53 imag = +0.3 * 160 = 48
    expect(spec[0]).toBeCloseTo(160, 3);
    expect(spec[1]).toBeCloseTo(0, 4);
    expect(spec[12 * 2]).toBeCloseTo(128, 3);
    expect(spec[12 * 2 + 1]).toBeCloseTo(0, 3);
    expect(spec[53 * 2]).toBeCloseTo(0, 3);
    expect(spec[53 * 2 + 1]).toBeCloseTo(48, 3);

    irfft320(spec, restored, scratch);
    for (let n = 0; n < DPDFNET_N_FFT; n += 1) {
      expect(restored[n]).toBeCloseTo(signal[n] ?? 0, 5);
    }
  });
});
