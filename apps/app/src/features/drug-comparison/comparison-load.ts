import {
  type ComparisonIndex,
  type ComparisonIndexAsset,
  createComparisonIndexSliced,
  parseComparisonIndexSliced,
} from '@/features/drug-comparison/comparison-index';
import type {
  ComparisonIndexWorkerRequest,
  ComparisonIndexWorkerResponse,
} from '@/features/drug-comparison/comparison-index.worker';
import { registerMemoryConsumer } from '@/state/memory-budget';
import { scheduleMacrotask } from '@/state/yield-task';

/**
 * Loader of the drug-comparison index. The JSON is its own chunk: it is fetched the first time the
 * comparison tool opens and never belongs to the start-up bundle. Built by
 * `scripts/build-drug-comparison.ts` from the released instruction modules, the ЕСКЛП cards and the
 * ГРЛС register; a generated file, never edited by hand.
 */
const ESTIMATED_COMPARISON_INDEX_BYTES = 32 * 1024 * 1024;
let pending: Promise<ComparisonIndex> | undefined;
let loaded = false;

registerMemoryConsumer({
  id: 'drug-comparison-index',
  priority: 'cache',
  estimatedBytes: () => (loaded ? ESTIMATED_COMPARISON_INDEX_BYTES : 0),
  evict: () => {
    pending = undefined;
    loaded = false;
  },
});

export function loadComparisonIndex(): Promise<ComparisonIndex> {
  // The asset is fetched and validated off-thread. The UI receives bounded batches and builds its
  // lookup maps in slices. Browsers without workers retain the original sliced loader.
  pending ??= afterVisiblePaint()
    .then(async () => {
      const url = new URL('./data/comparison-index.json', import.meta.url).href;
      if (typeof Worker !== 'undefined') {
        try {
          return await loadAssetInWorker(url);
        } catch {
          // Discard a partially transferred asset before the local fallback.
        }
      }
      if (import.meta.env.SSR) {
        // Unit tests run in Node, where fetch cannot read a bundled file URL.
        const module = await import('@/features/drug-comparison/data/comparison-index.json');
        return parseComparisonIndexSliced(module.default as unknown);
      }
      const response = await fetch(url);
      if (!response.ok) throw new Error('Drug-comparison index unavailable.');
      return parseComparisonIndexSliced(await response.json());
    })
    .then(inNextTask)
    .then(createComparisonIndexSliced)
    .then((index) => {
      loaded = true;
      return index;
    })
    .catch((error: unknown) => {
      pending = undefined;
      loaded = false;
      throw error;
    });
  // Each caller continues in a task of its own: several screens wait for the index, and what they
  // build from it ran back to back in the task that parsed it (a 1.3 s step on a phone).
  return pending.then(inNextTask);
}

function loadAssetInWorker(url: string): Promise<ComparisonIndexAsset> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./comparison-index.worker.ts', import.meta.url), {
      type: 'module',
    });
    const cards: ComparisonIndexAsset['cards'][number][] = [];
    const documents: Record<string, ComparisonIndexAsset['documents'][string]> = {};
    let header:
      | Pick<ComparisonIndexAsset, 'schemaVersion' | 'basis' | 'modules' | 'forms'>
      | undefined;
    let settled = false;
    const fail = (): void => {
      if (settled) return;
      settled = true;
      worker.terminate();
      reject(new Error('Drug-comparison index worker unavailable.'));
    };
    const send = (request: ComparisonIndexWorkerRequest): void => {
      if (settled) return;
      try {
        worker.postMessage(request);
      } catch {
        fail();
      }
    };
    worker.onmessage = (event: MessageEvent<ComparisonIndexWorkerResponse>) => {
      if (settled) return;
      const message = event.data;
      switch (message.type) {
        case 'header':
          if (header) return fail();
          header = message.header;
          break;
        case 'cards':
          if (!header) return fail();
          cards.push(...message.cards);
          break;
        case 'documents':
          if (!header) return fail();
          for (const [id, document] of message.documents) documents[id] = document;
          break;
        case 'done':
          if (!header) return fail();
          settled = true;
          worker.terminate();
          resolve({ ...header, cards, documents });
          return;
        case 'error':
          return fail();
        default:
          return fail();
      }
      scheduleMacrotask(() => send('next'));
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    send({ type: 'load', url });
  });
}

function inNextTask<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(value), 0);
  });
}

function afterVisiblePaint(): Promise<void> {
  if (
    typeof requestAnimationFrame === 'undefined' ||
    typeof document === 'undefined' ||
    document.visibilityState !== 'visible'
  ) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}
