import {
  type AssetCard,
  type AssetDocument,
  type ComparisonIndexAsset,
  parseComparisonIndex,
} from '@/features/drug-comparison/comparison-index';

export type ComparisonIndexWorkerRequest = { readonly type: 'load'; readonly url: string } | 'next';

export type ComparisonIndexWorkerResponse =
  | {
      readonly type: 'header';
      readonly header: Pick<ComparisonIndexAsset, 'schemaVersion' | 'basis' | 'modules' | 'forms'>;
    }
  | { readonly type: 'cards'; readonly cards: readonly AssetCard[] }
  | {
      readonly type: 'documents';
      readonly documents: readonly (readonly [string, AssetDocument])[];
    }
  | { readonly type: 'done' }
  | { readonly type: 'error' };

const CARD_BATCH_SIZE = 128;
const DOCUMENT_BATCH_SIZE = 256;

export function* streamIndex(
  asset: ComparisonIndexAsset,
): Generator<ComparisonIndexWorkerResponse> {
  const { cards, documents, ...header } = asset;
  yield { type: 'header', header };
  for (let start = 0; start < cards.length; start += CARD_BATCH_SIZE) {
    yield { type: 'cards', cards: cards.slice(start, start + CARD_BATCH_SIZE) };
  }
  const entries = Object.entries(documents);
  for (let start = 0; start < entries.length; start += DOCUMENT_BATCH_SIZE) {
    yield { type: 'documents', documents: entries.slice(start, start + DOCUMENT_BATCH_SIZE) };
  }
  yield { type: 'done' };
}

// A generated 2.4 MB JSON module used to be evaluated and validated on the UI thread. Fetch and
// validate it here, then send bounded batches so no single structured clone blocks a tap or frame.
if (typeof window === 'undefined' && typeof self !== 'undefined' && self.postMessage) {
  let chunks: Generator<ComparisonIndexWorkerResponse> | undefined;
  const fail = (): void => {
    chunks = undefined;
    self.postMessage({ type: 'error' } satisfies ComparisonIndexWorkerResponse);
  };
  const sendNext = (): void => {
    try {
      const next = chunks?.next();
      if (next && !next.done) self.postMessage(next.value);
    } catch {
      fail();
    }
  };
  self.onmessage = (event: MessageEvent<ComparisonIndexWorkerRequest>) => {
    if (event.data === 'next') {
      sendNext();
      return;
    }
    void fetch(event.data.url)
      .then((response) => {
        if (!response.ok) throw new Error('Comparison index unavailable.');
        return response.json() as Promise<unknown>;
      })
      .then((raw) => {
        chunks = streamIndex(parseComparisonIndex(raw));
        sendNext();
      }, fail);
  };
}
