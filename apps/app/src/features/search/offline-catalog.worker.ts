import {
  type CatalogHit,
  type CatalogRow,
  OFFLINE_CATALOG_FILE,
  readOfflineCatalog,
  searchOfflineCatalog,
} from '@localmed/core/offline-catalog';
import { readBoundedResponse } from '@/composition/bounded-response';

export type CatalogRequest = { readonly id: number; readonly base: string; readonly query: string };
export type CatalogReply = { readonly id: number } & (
  | { readonly kind: 'ready'; readonly hits: CatalogHit[] }
  | { readonly kind: 'unavailable' }
);

async function readJson(response: Response, limit: number): Promise<unknown> {
  if (!response.ok) throw new Error('Missing catalog asset');
  const bytes = await readBoundedResponse(response, limit);
  if (!bytes) throw new Error('Oversized catalog asset');
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function load(base: string): Promise<readonly CatalogRow[]> {
  const folder = new URL('content/', base);
  const [report, response] = await Promise.all([
    fetch(new URL('core-report.json', folder)).then((r) => readJson(r, 64 * 1024)),
    fetch(new URL(OFFLINE_CATALOG_FILE, folder)),
  ]);
  if (
    !report ||
    typeof report !== 'object' ||
    !('outputChecksum' in report) ||
    typeof report.outputChecksum !== 'string'
  )
    throw new Error('Missing catalog edition');
  // Android may package gzip assets uncompressed and strip the suffix.
  const decoded =
    response.ok && response.body
      ? new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
      : await fetch(new URL(OFFLINE_CATALOG_FILE.replace(/\.gz$/u, ''), folder));
  return readOfflineCatalog(await readJson(decoded, 24 * 1024 * 1024), report.outputChecksum);
}

let loading: Promise<readonly CatalogRow[]> | undefined;
let latest = 0;
self.onmessage = async ({ data }: MessageEvent<CatalogRequest>) => {
  latest = data.id;
  loading ??= load(data.base);
  const pending = loading;
  try {
    const rows = await pending;
    if (data.id !== latest) return;
    self.postMessage({
      id: data.id,
      kind: 'ready',
      hits: searchOfflineCatalog(rows, data.query),
    } satisfies CatalogReply);
  } catch (cause) {
    if (loading === pending) loading = undefined;
    console.warn('Offline catalog unavailable', cause instanceof Error ? cause.name : 'unexpected');
    self.postMessage({ id: data.id, kind: 'unavailable' } satisfies CatalogReply);
  }
};
