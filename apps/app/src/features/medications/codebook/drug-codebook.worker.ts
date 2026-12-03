import type { CompiledDrugCodebookPack } from '@localmed/contracts';

export type CodebookWorkerResponse =
  | { readonly pack: CompiledDrugCodebookPack | null }
  | { readonly error: true };

async function fetchGzipJson(url: string): Promise<CompiledDrugCodebookPack | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as CompiledDrugCodebookPack;
  }
  if (typeof DecompressionStream !== 'undefined' && response.body) {
    const decompressed = response.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(decompressed).text();
    return JSON.parse(text) as CompiledDrugCodebookPack;
  }
  return null;
}

/** Android aapt strips the `.gz` suffix from packaged assets. */
export async function fetchDrugCodebookPack(
  urls: readonly string[],
): Promise<CompiledDrugCodebookPack | null> {
  for (const url of urls) {
    const pack = await fetchGzipJson(url);
    if (pack !== null) return pack;
  }
  return null;
}

// The shared fetch routine is also imported by the main-thread/SSR fallback.
if (
  typeof window === 'undefined' &&
  typeof self !== 'undefined' &&
  typeof self.postMessage === 'function'
) {
  self.onmessage = (event: MessageEvent<readonly string[]>) => {
    void fetchDrugCodebookPack(event.data).then(
      (pack) => self.postMessage({ pack } satisfies CodebookWorkerResponse),
      () => self.postMessage({ error: true } satisfies CodebookWorkerResponse),
    );
  };
}
