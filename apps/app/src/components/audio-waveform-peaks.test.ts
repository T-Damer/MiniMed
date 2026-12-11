import { describe, expect, it } from 'vitest';
import { canDecodeAudioWaveform } from '@/components/audio-waveform-peaks';

describe('imported recording waveform budget', () => {
  it('allows a short, known-size voice attachment', () => {
    expect(canDecodeAudioWaveform(19 * 1024, 2000)).toBe(true);
  });

  it('does not decode a long, large, or unmeasured recording', () => {
    expect(canDecodeAudioWaveform(9 * 1024 * 1024, 2000)).toBe(false);
    expect(canDecodeAudioWaveform(19 * 1024, 181_000)).toBe(false);
    expect(canDecodeAudioWaveform(19 * 1024, 0)).toBe(false);
    expect(canDecodeAudioWaveform(19 * 1024, Infinity)).toBe(false);
    expect(canDecodeAudioWaveform(undefined, 2000)).toBe(false);
  });
});
