import { peaksOfSamples } from '@/features/conversations/recording-audio';

// Decoding an entire compressed recording can allocate a surprisingly large PCM buffer.
// Keep the overview optional: longer recordings still use the normal seekable player.
const MAX_WAVEFORM_BYTES = 8 * 1024 * 1024;
const MAX_WAVEFORM_MS = 180_000;

export function canDecodeAudioWaveform(bytes: number | undefined, durationMs: number): boolean {
  return (
    bytes !== undefined &&
    bytes > 0 &&
    bytes <= MAX_WAVEFORM_BYTES &&
    durationMs > 0 &&
    durationMs <= MAX_WAVEFORM_MS
  );
}

/** Decode only an eligible local attachment, at a low sample rate, without an active audio graph. */
export async function decodeAudioWaveform(src: string, signal: AbortSignal): Promise<number[]> {
  const response = await fetch(src, { signal });
  if (!response.ok) throw new Error('Audio attachment unavailable');
  const bytes = await response.arrayBuffer();
  if (signal.aborted || bytes.byteLength > MAX_WAVEFORM_BYTES) return [];
  const context = new OfflineAudioContext(1, 1, 8_000);
  const decoded = await context.decodeAudioData(bytes);
  if (signal.aborted || decoded.duration * 1000 > MAX_WAVEFORM_MS) return [];
  const step = Math.max(0.01, decoded.duration / 200);
  const peaks = peaksOfSamples(decoded.getChannelData(0), decoded.sampleRate, step);
  for (let channel = 1; channel < decoded.numberOfChannels; channel += 1) {
    const next = peaksOfSamples(decoded.getChannelData(channel), decoded.sampleRate, step);
    for (let index = 0; index < peaks.length; index += 1) {
      peaks[index] = Math.max(peaks[index] ?? 0, next[index] ?? 0);
    }
  }
  return peaks;
}
