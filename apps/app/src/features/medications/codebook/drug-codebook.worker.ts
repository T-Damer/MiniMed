import type {
  CompiledDrugCodebookPack,
  CompiledDrugRecord,
  DrugCodebookDictionary,
} from '@localmed/contracts';

type DictionaryKey = keyof DrugCodebookDictionary;
type DictionaryValue = DrugCodebookDictionary[DictionaryKey][string];
type CodebookHeader = Omit<CompiledDrugCodebookPack, 'drugs'>;
export type CodebookWorkerRequest = readonly string[] | 'next';
export type CodebookWorkerResponse =
  | { readonly type: 'header'; readonly header: CodebookHeader }
  | {
      readonly type: 'dictionary';
      readonly key: DictionaryKey;
      readonly entries: readonly [string, DictionaryValue][];
    }
  | { readonly type: 'drugs'; readonly drugs: readonly CompiledDrugRecord[] }
  | { readonly type: 'done' }
  | { readonly type: 'error' };

const DICTIONARY_BATCH_SIZE = 200;
const DRUG_BATCH_SIZE = 50;

function* streamPack(pack: CompiledDrugCodebookPack | null): Generator<CodebookWorkerResponse> {
  if (pack?.schemaVersion === 1 && Array.isArray(pack.drugs)) {
    const { dict, drugs, ...metadata } = pack;
    const header: CodebookHeader = {
      ...metadata,
      dict: {
        icd10: {},
        icd11: {},
        icd10To11: {},
        cond: {},
        eff: {},
        rec: {},
        mon: {},
        ant: {},
        grp: {},
        formDesc: {},
      },
    };
    yield { type: 'header', header };
    for (const key of Object.keys(header.dict) as DictionaryKey[]) {
      const entries: [string, DictionaryValue][] = Object.entries(dict[key]);
      for (let i = 0; i < entries.length; i += DICTIONARY_BATCH_SIZE) {
        yield { type: 'dictionary', key, entries: entries.slice(i, i + DICTIONARY_BATCH_SIZE) };
      }
    }
    for (let i = 0; i < drugs.length; i += DRUG_BATCH_SIZE) {
      yield { type: 'drugs', drugs: drugs.slice(i, i + DRUG_BATCH_SIZE) };
    }
  }
  yield { type: 'done' };
}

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
  let chunks: Generator<CodebookWorkerResponse> | undefined;
  const fail = (): void => {
    chunks = undefined;
    self.postMessage({ type: 'error' } satisfies CodebookWorkerResponse);
  };
  const sendNext = (): void => {
    try {
      const next = chunks?.next();
      if (next && !next.done) self.postMessage(next.value);
    } catch {
      fail();
    }
  };
  self.onmessage = (event: MessageEvent<CodebookWorkerRequest>) => {
    if (event.data === 'next') {
      sendNext();
      return;
    }
    void fetchDrugCodebookPack(event.data).then((pack) => {
      chunks = streamPack(pack);
      sendNext();
    }, fail);
  };
}
