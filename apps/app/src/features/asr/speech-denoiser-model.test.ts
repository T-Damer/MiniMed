import { describe, expect, it } from 'vitest';

import { verifySpeechDenoiserBytes } from './speech-denoiser';
import {
  DPDFNET_ERB_NORM_INIT,
  DPDFNET_SPEC_NORM_INIT,
  SPEECH_DENOISER_MODEL,
} from './speech-denoiser-model';

describe('speech-denoiser-model', () => {
  it('pins an immutable HTTPS mirror URL, exact size, SHA-256 and Apache-2.0 metadata', () => {
    expect(SPEECH_DENOISER_MODEL.url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/T-Damer\/MiniMed\/datasets\/speech-denoiser-dpdfnet-\d{4}\.\d{2}\.\d{2}\//u,
    );
    expect(SPEECH_DENOISER_MODEL.expectedBytes).toBe(2_896_114);
    expect(SPEECH_DENOISER_MODEL.expectedSha256).toMatch(/^[a-f0-9]{64}$/u);
    expect(SPEECH_DENOISER_MODEL.license).toBe('Apache-2.0');
    expect(DPDFNET_ERB_NORM_INIT).toHaveLength(32);
    expect(DPDFNET_SPEC_NORM_INIT).toHaveLength(96);
  });

  it('rejects truncated and corrupted model bytes before caching', async () => {
    const sample = new TextEncoder().encode('minimed-dpdfnet-test');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', sample));
    const sha256 = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');

    const artifact = {
      ...SPEECH_DENOISER_MODEL,
      expectedBytes: sample.byteLength,
      expectedSha256: sha256,
    };

    await expect(verifySpeechDenoiserBytes(sample, artifact)).resolves.toBeUndefined();
    await expect(verifySpeechDenoiserBytes(sample.subarray(0, 5), artifact)).rejects.toThrow(
      /Размер модели/u,
    );

    const corrupted = Uint8Array.from(sample);
    corrupted[0] = (corrupted[0] ?? 0) ^ 0xff;
    await expect(verifySpeechDenoiserBytes(corrupted, artifact)).rejects.toThrow(
      /Контрольная сумма/u,
    );
  });
});
