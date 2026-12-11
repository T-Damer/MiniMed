import type {
  CodedTermRef,
  CompiledDrugCodebookPack,
  CompiledDrugRecord,
  DrugCodebookDictionary,
} from '@localmed/contracts';
import { createTimeSlicer } from '@localmed/search-lexical';
import {
  type CodebookWorkerRequest,
  type CodebookWorkerResponse,
  fetchDrugCodebookPack,
} from '@/features/medications/codebook/drug-codebook.worker';
import {
  detectMemoryEnvironment,
  enforceMemoryBudget,
  registerMemoryConsumer,
} from '@/state/memory-budget';
import { scheduleMacrotask } from '@/state/yield-task';

export interface DecodedTerm {
  readonly code: string;
  readonly label: string;
  readonly icd10?: string | undefined;
  readonly icd11?: readonly string[] | undefined;
  readonly note?: string | undefined;
}

export interface DecodedEffect {
  readonly id: string;
  readonly label: string;
  readonly receptors: readonly {
    readonly id: string;
    readonly name: string;
    readonly zone?: string | undefined;
  }[];
  readonly confirmed: boolean;
}

export interface DecodedTextbookGroup {
  readonly id: string;
  readonly ru: string;
  readonly short?: string | undefined;
  readonly alt?: string | undefined;
}

export interface LoadedDrugCodebook {
  readonly pack: CompiledDrugCodebookPack;
  readonly bySlug: ReadonlyMap<string, CompiledDrugRecord>;
  readonly byInn: ReadonlyMap<string, CompiledDrugRecord>;
  readonly byTradeName: ReadonlyMap<string, CompiledDrugRecord>;
  readonly byDocId: ReadonlyMap<string, CompiledDrugRecord>;
}

const ROUTE_LABELS_RU: Readonly<Record<string, string>> = {
  oral: 'Внутрь',
  sublingual: 'Подъязычно',
  iv: 'Внутривенно',
  im: 'Внутримышечно',
  subcutaneous: 'Подкожно',
  inhaled: 'Ингаляционно',
  nasal: 'Интраназально',
  ophthalmic: 'В глаза',
  otic: 'В уши',
  topical: 'Наружно',
  transdermal: 'Трансдермально',
  rectal: 'Ректально',
  vaginal: 'Вагинально',
  other: 'По инструкции',
};

export function routeLabelRu(route: string): string {
  return ROUTE_LABELS_RU[route] ?? route;
}

export function normalizeLookupKey(value: string): string {
  return value
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е')
    .replace(/[®™©«»"']/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function createDrugIndexes() {
  return {
    bySlug: new Map<string, CompiledDrugRecord>(),
    byInn: new Map<string, CompiledDrugRecord>(),
    byTradeName: new Map<string, CompiledDrugRecord>(),
    byDocId: new Map<string, CompiledDrugRecord>(),
  };
}

function indexDrug(
  { bySlug, byInn, byTradeName, byDocId }: ReturnType<typeof createDrugIndexes>,
  drug: CompiledDrugRecord,
): void {
  bySlug.set(normalizeLookupKey(drug.slug), drug);
  byInn.set(normalizeLookupKey(drug.inn), drug);
  for (const tn of drug.tradeNames) {
    const k = normalizeLookupKey(tn);
    if (k && !byTradeName.has(k)) byTradeName.set(k, drug);
  }
  for (const docId of drug.sourceDocIds) {
    if (!byDocId.has(docId)) byDocId.set(docId, drug);
  }
}

async function indexPack(pack: CompiledDrugCodebookPack): Promise<LoadedDrugCodebook> {
  const indexes = createDrugIndexes();
  const slice = createTimeSlicer(4);
  for (const drug of pack.drugs) {
    indexDrug(indexes, drug);
    const due = slice();
    if (due) await due;
  }
  return { pack, ...indexes };
}

let cachedPromise: Promise<LoadedDrugCodebook | null> | null = null;
let cachedValue: LoadedDrugCodebook | null = null;
// The expanded JSON is ~34 MiB before V8 objects and indexes. Account for
// the in-memory representation instead of treating the compressed file size
// as the cost. Active readers may retain their value until they close.
const CODEBOOK_MEMORY_BYTES = 100 * 1024 * 1024;
registerMemoryConsumer({
  id: 'drug-codebook',
  priority: 'cache',
  estimatedBytes: () => (cachedValue ? CODEBOOK_MEMORY_BYTES : 0),
  evict: () => {
    if (!cachedValue) return;
    cachedValue = null;
    cachedPromise = null;
  },
});

/** Synchronous peek of the already-loaded Drug Codebook so re-opening the reader renders on frame 0 without flicker. */
export function peekDrugCodebook(): LoadedDrugCodebook | null {
  return cachedValue;
}

function loadPackInWorker(urls: readonly string[]): Promise<LoadedDrugCodebook | null> {
  return new Promise<LoadedDrugCodebook | null>((resolve, reject) => {
    // Relative content URLs must resolve against the page, not the worker script.
    const resolvedUrls =
      typeof document === 'undefined'
        ? urls
        : urls.map((url) => new URL(url, document.baseURI).href);
    const worker = new Worker(new URL('./drug-codebook.worker.ts', import.meta.url), {
      type: 'module',
    });
    const drugs: CompiledDrugRecord[] = [];
    const indexes = createDrugIndexes();
    let loaded: LoadedDrugCodebook | null = null;
    let settled = false;
    const fail = (): void => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error('Drug codebook worker unavailable.'));
    };
    const send = (request: CodebookWorkerRequest): void => {
      if (settled) return;
      try {
        worker.postMessage(request);
      } catch {
        fail();
      }
    };
    worker.onmessage = (event: MessageEvent<CodebookWorkerResponse>) => {
      if (settled) return;
      const message = event.data;
      try {
        switch (message.type) {
          case 'header':
            if (loaded || message.header.schemaVersion !== 1) throw new Error('Invalid header');
            loaded = { pack: { ...message.header, drugs }, ...indexes };
            break;
          case 'dictionary':
            if (!loaded || !Object.hasOwn(loaded.pack.dict, message.key)) {
              throw new Error('Invalid dictionary chunk');
            }
            for (const [key, value] of message.entries) {
              Object.defineProperty(loaded.pack.dict[message.key], key, {
                value,
                enumerable: true,
                configurable: true,
                writable: true,
              });
            }
            break;
          case 'drugs':
            if (!loaded) throw new Error('Missing codebook header');
            for (const drug of message.drugs) {
              drugs.push(drug);
              indexDrug(indexes, drug);
            }
            break;
          case 'done':
            settled = true;
            worker.terminate();
            resolve(loaded);
            return;
          case 'error':
            fail();
            return;
          default:
            throw new Error('Invalid codebook worker message');
        }
        // Acknowledge in a separate task so the next clone cannot pile into this frame.
        scheduleMacrotask(() => send('next'));
      } catch {
        fail();
      }
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    send(resolvedUrls);
  });
}

async function loadPack(urls: readonly string[]): Promise<LoadedDrugCodebook | null> {
  if (typeof Worker !== 'undefined') {
    try {
      return await loadPackInWorker(urls);
    } catch (cause: unknown) {
      // Do not immediately repeat a large decode on the main thread of a
      // mobile WebView after its worker has failed.
      if (detectMemoryEnvironment().isMobileLike) throw cause;
      console.warn('Drug codebook worker failed; retrying on the main thread.', cause);
    }
  }
  const pack = await fetchDrugCodebookPack(urls);
  return pack?.schemaVersion === 1 && Array.isArray(pack.drugs) ? indexPack(pack) : null;
}

function resolveContentUrl(filename: string): string {
  const base =
    typeof import.meta !== 'undefined' && typeof import.meta.env?.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}content/${filename}`;
}

/** Lazily loads and indexes the compiled offline Drug Codebook (`content/drug-codebook.json.gz` or `.json`). */
export function loadDrugCodebook(): Promise<LoadedDrugCodebook | null> {
  if (cachedPromise) return cachedPromise;
  cachedPromise = (async () => {
    try {
      await enforceMemoryBudget(CODEBOOK_MEMORY_BYTES);
      cachedValue = await loadPack([
        resolveContentUrl('drug-codebook.json.gz'),
        resolveContentUrl('drug-codebook.json'),
      ]);
      return cachedValue;
    } catch (cause: unknown) {
      console.warn('Drug codebook pack unavailable; falling back to instruction text only.', cause);
      return null;
    }
  })();
  return cachedPromise;
}

export function lookupCompiledDrug(
  loaded: LoadedDrugCodebook | null | undefined,
  candidates: readonly (string | null | undefined)[],
  docId?: string | null,
): CompiledDrugRecord | null {
  if (!loaded) return null;
  if (docId) {
    const byDoc = loaded.byDocId.get(docId);
    if (byDoc) return byDoc;
  }
  for (const raw of candidates) {
    if (!raw?.trim()) continue;
    const key = normalizeLookupKey(raw);
    if (!key) continue;
    const direct = loaded.byInn.get(key) ?? loaded.bySlug.get(key) ?? loaded.byTradeName.get(key);
    if (direct) return direct;
  }
  return null;
}

export function decodeTermRef(ref: CodedTermRef, dict: DrugCodebookDictionary): DecodedTerm {
  const code = typeof ref === 'string' ? ref : ref[0];
  const note = typeof ref === 'string' ? undefined : ref[1];
  if (code.startsWith('11:')) {
    const icd11Code = code.slice(3);
    const title = dict.icd11[icd11Code];
    return {
      code,
      label: note ?? title ?? `МКБ-11 ${icd11Code}`,
      icd11: [icd11Code],
      note,
    };
  }
  if (dict.icd10[code]) {
    const icd11 = dict.icd10To11[code];
    return {
      code,
      label: note ?? dict.icd10[code],
      icd10: code,
      icd11: icd11 && icd11.length > 0 ? icd11 : undefined,
      note,
    };
  }
  if (dict.cond[code]) {
    const entry = dict.cond[code];
    return {
      code,
      label: note ?? entry.ru,
      icd10: entry.icd10,
      icd11: entry.icd11 ? [entry.icd11] : undefined,
      note,
    };
  }
  if (dict.mon[code]) {
    return { code, label: note ?? dict.mon[code], note };
  }
  return { code, label: note ?? code, note };
}

export function decodeEffects(
  drug: CompiledDrugRecord,
  dict: DrugCodebookDictionary,
): readonly DecodedEffect[] {
  return drug.effects.map((entry) => {
    const effMeta = dict.eff[entry.e];
    const receptors = (entry.r ?? []).flatMap((rid) => {
      const rec = dict.rec[rid];
      return rec ? [{ id: rid, name: rec.name, zone: rec.zone }] : [];
    });
    return {
      id: entry.e,
      label: effMeta?.ru ?? entry.e,
      receptors,
      confirmed: entry.confirmed,
    };
  });
}

export function decodeTextbookGroups(
  drug: CompiledDrugRecord,
  dict: DrugCodebookDictionary,
): readonly DecodedTextbookGroup[] {
  return drug.textbookGroups.flatMap((gid) => {
    const entry = dict.grp[gid];
    return entry ? [{ id: gid, ru: entry.ru, short: entry.short, alt: entry.alt }] : [];
  });
}
