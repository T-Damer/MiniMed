import type { CompiledKrBriefing, CompiledKrBriefingsPack } from '@localmed/contracts';

import { loadSickLeaveData } from '@/features/sick-leave/sick-leave-data';
import { registerMemoryConsumer } from '@/state/memory-budget';

export interface LoadedKrBriefings {
  readonly pack: CompiledKrBriefingsPack;
  readonly byKrId: ReadonlyMap<string, CompiledKrBriefing>;
  readonly byOfficialId: ReadonlyMap<string, CompiledKrBriefing>;
}

const ESTIMATED_KR_BRIEFINGS_BYTES = 14 * 1024 * 1024;
let cachedPromise: Promise<LoadedKrBriefings | null> | null = null;
let cachedValue: LoadedKrBriefings | null = null;
const cachedByOfficialId = new Map<string, CompiledKrBriefing | null>();

/** Drops the in-memory KR briefings pack under memory pressure; reloaded lazily on next read. */
export function evictKrBriefingsCache(): void {
  cachedValue = null;
  cachedPromise = null;
  cachedByOfficialId.clear();
}

registerMemoryConsumer({
  id: 'kr-briefings-cache',
  priority: 'cache',
  estimatedBytes: () =>
    (cachedValue ? ESTIMATED_KR_BRIEFINGS_BYTES : 0) + cachedByOfficialId.size * 24_000,
  evict: evictKrBriefingsCache,
});

/** Synchronous peek of already-loaded KR briefings so opening a recommendation has zero async pop-in. */
export function peekKrBriefings(): LoadedKrBriefings | null {
  return cachedValue;
}

/**
 * Synchronous peek for a single КР briefing: returns `undefined` if not fetched yet,
 * `null` if confirmed absent, or the cached briefing.
 */
export function peekKrBriefing(officialId: string): CompiledKrBriefing | null | undefined {
  const fromPack = cachedValue?.byOfficialId.get(officialId);
  if (fromPack) return fromPack;
  return cachedByOfficialId.get(officialId);
}

export function resolveContentUrl(filename: string): string {
  const base =
    typeof import.meta !== 'undefined' && typeof import.meta.env?.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}content/${filename}`;
}

async function fetchGzipJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (!response.ok) return null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('text/html')) return null;
  if (contentType.includes('application/json') || url.endsWith('.json')) {
    return (await response.json()) as T;
  }
  if (typeof DecompressionStream !== 'undefined' && response.body) {
    const decompressed = response.body.pipeThrough(new DecompressionStream('gzip'));
    const text = await new Response(decompressed).text();
    return JSON.parse(text) as T;
  }
  return null;
}

export function loadKrBriefings(): Promise<LoadedKrBriefings | null> {
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    try {
      // Android aapt strips the `.gz` suffix from packaged assets, so fall back to plain `.json`.
      const pack =
        (await fetchGzipJson<CompiledKrBriefingsPack>(resolveContentUrl('kr-briefings.json.gz'))) ??
        (await fetchGzipJson<CompiledKrBriefingsPack>(resolveContentUrl('kr-briefings.json')));
      if (pack?.schemaVersion !== 1 || !Array.isArray(pack.briefings)) return null;
      // Resolve the optional tile before exposing the briefing: no late grid reflow.
      await loadSickLeaveData().catch((failure: unknown) => {
        console.warn(
          'Сроки нетрудоспособности не загрузились.',
          failure instanceof Error ? failure.name : 'unknown',
        );
      });
      const byKrId = new Map<string, CompiledKrBriefing>();
      const byOfficialId = new Map<string, CompiledKrBriefing>();
      for (const item of pack.briefings) {
        byKrId.set(item.krId, item);
        byOfficialId.set(item.officialId, item);
      }
      cachedValue = { pack, byKrId, byOfficialId };
      return cachedValue;
    } catch (cause: unknown) {
      console.warn('KR briefings pack unavailable.', cause);
      return null;
    }
  })();
  const request = cachedPromise;
  void request.then((value) => {
    if (!value && cachedPromise === request) cachedPromise = null;
  });
  return request;
}

export function lookupKrBriefing(
  loaded: LoadedKrBriefings | null | undefined,
  documentId: string | null | undefined,
  officialId?: string | null,
): CompiledKrBriefing | null {
  if (!loaded) return null;
  if (documentId) {
    const direct = loaded.byKrId.get(documentId);
    if (direct) return direct;
    const match = documentId.match(/^kr\.rf\.([^.]+)/u);
    if (match?.[1]) {
      const byMatch = loaded.byOfficialId.get(match[1]);
      if (byMatch) return byMatch;
    }
  }
  if (officialId) {
    const byOff = loaded.byOfficialId.get(officialId);
    if (byOff) return byOff;
  }
  return null;
}

/** Each reader opens only its own compact document. Older installs may have only the aggregate pack. */
export async function loadKrBriefing(officialId: string): Promise<CompiledKrBriefing | null> {
  if (!/^\d+(?:_\d+)?$/u.test(officialId)) return null;
  const cached = peekKrBriefing(officialId);
  if (cached !== undefined) return cached;
  const briefing = await fetchGzipJson<CompiledKrBriefing>(
    resolveContentUrl(`kr-briefings/${officialId}.json`),
  ).catch((error: unknown) => {
    console.warn(
      'Не удалось открыть файл схемы КР.',
      error instanceof Error ? error.name : 'unknown',
    );
    return null;
  });
  if (briefing?.officialId === officialId && Array.isArray(briefing.treatmentLines)) {
    await loadSickLeaveData().catch((failure: unknown) => {
      console.warn(
        'Сроки нетрудоспособности не загрузились.',
        failure instanceof Error ? failure.name : 'unknown',
      );
    });
    cachedByOfficialId.set(officialId, briefing);
    return briefing;
  }
  const pack = await loadKrBriefings();
  if (!pack) throw new Error('KR briefing assets unavailable');
  const fallback = lookupKrBriefing(pack, null, officialId);
  cachedByOfficialId.set(officialId, fallback);
  return fallback;
}
