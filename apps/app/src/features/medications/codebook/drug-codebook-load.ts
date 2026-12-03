import type {
  CodedTermRef,
  CompiledDrugCodebookPack,
  CompiledDrugRecord,
  DrugCodebookDictionary,
} from '@localmed/contracts';
import { createTimeSlicer } from '@localmed/search-lexical';
import {
  type CodebookWorkerResponse,
  fetchDrugCodebookPack,
} from '@/features/medications/codebook/drug-codebook.worker';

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

async function indexPack(pack: CompiledDrugCodebookPack): Promise<LoadedDrugCodebook> {
  const bySlug = new Map<string, CompiledDrugRecord>();
  const byInn = new Map<string, CompiledDrugRecord>();
  const byTradeName = new Map<string, CompiledDrugRecord>();
  const byDocId = new Map<string, CompiledDrugRecord>();
  const slice = createTimeSlicer(4);
  for (const drug of pack.drugs) {
    bySlug.set(normalizeLookupKey(drug.slug), drug);
    byInn.set(normalizeLookupKey(drug.inn), drug);
    for (const tn of drug.tradeNames) {
      const k = normalizeLookupKey(tn);
      if (k && !byTradeName.has(k)) byTradeName.set(k, drug);
    }
    for (const docId of drug.sourceDocIds) {
      if (!byDocId.has(docId)) byDocId.set(docId, drug);
    }
    const due = slice();
    if (due) await due;
  }
  return { pack, bySlug, byInn, byTradeName, byDocId };
}

let cachedPromise: Promise<LoadedDrugCodebook | null> | null = null;
let cachedValue: LoadedDrugCodebook | null = null;

/** Synchronous peek of the already-loaded Drug Codebook so re-opening the reader renders on frame 0 without flicker. */
export function peekDrugCodebook(): LoadedDrugCodebook | null {
  return cachedValue;
}

function fetchPackInWorker(urls: readonly string[]): Promise<CompiledDrugCodebookPack | null> {
  if (typeof Worker === 'undefined') return fetchDrugCodebookPack(urls);
  return new Promise<CompiledDrugCodebookPack | null>((resolve, reject) => {
    const worker = new Worker(new URL('./drug-codebook.worker.ts', import.meta.url), {
      type: 'module',
    });
    const fail = (): void => {
      worker.terminate();
      reject(new Error('Drug codebook worker unavailable.'));
    };
    worker.onmessage = (event: MessageEvent<CodebookWorkerResponse>) => {
      if ('error' in event.data) {
        fail();
        return;
      }
      worker.terminate();
      resolve(event.data.pack);
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    try {
      // Relative content URLs must resolve against the page, not the worker script.
      worker.postMessage(
        typeof document === 'undefined'
          ? urls
          : urls.map((url) => new URL(url, document.baseURI).href),
      );
    } catch (cause) {
      worker.terminate();
      reject(cause);
    }
  }).catch(() => fetchDrugCodebookPack(urls));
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
      const pack = await fetchPackInWorker([
        resolveContentUrl('drug-codebook.json.gz'),
        resolveContentUrl('drug-codebook.json'),
      ]);
      if (pack?.schemaVersion !== 1 || !Array.isArray(pack.drugs)) return null;
      cachedValue = await indexPack(pack);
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
