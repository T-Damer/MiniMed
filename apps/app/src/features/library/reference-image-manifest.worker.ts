import {
  decodeReferenceImageManifest,
  type ManifestImageRecord,
  type ReferenceManifestResponse,
} from '@/features/library/reference-image-manifest';

self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    const manifest = decodeReferenceImageManifest(data);
    // Don't deserialize the whole 4 MB manifest in one main-thread message.
    let batch: Array<readonly [string, readonly ManifestImageRecord[]]> = [];
    for (const entry of manifest.images) {
      batch.push(entry);
      if (batch.length >= 128) {
        self.postMessage({ images: batch } satisfies ReferenceManifestResponse);
        batch = [];
      }
    }
    if (batch.length > 0) self.postMessage({ images: batch } satisfies ReferenceManifestResponse);
    self.postMessage({ done: true } satisfies ReferenceManifestResponse);
  } catch (cause) {
    self.postMessage({
      error: cause instanceof Error ? cause.message : String(cause),
    } satisfies ReferenceManifestResponse);
  }
};
