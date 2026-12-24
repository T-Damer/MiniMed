import {
  type Icd10Icd11Result,
  icd10ToIcd11,
  loadIcd10Icd11Data,
  normalizeIcd10Code,
} from '@/features/icd11/icd10-icd11-map-data';
import { registerMemoryConsumer } from '@/state/memory-budget';

export * from '@/features/icd11/icd10-icd11-map-data';

interface MappingRequest {
  readonly id: number;
  readonly codes: readonly string[];
}

export type MappingResponse =
  | { readonly id: number; readonly results: readonly Icd10Icd11Result[] }
  | { readonly id: number; readonly error: string };

const ICD_WORKER_IDLE_MS = 30_000;
const ESTIMATED_ICD_WORKER_BYTES = 18 * 1024 * 1024;

let worker: Worker | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let nextId = 0;
const pending = new Map<
  number,
  {
    resolve: (results: readonly Icd10Icd11Result[]) => void;
    reject: (error: Error) => void;
  }
>();

function clearIdleTimer(): void {
  if (idleTimer !== undefined) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
}

function stopIdleWorker(): void {
  clearIdleTimer();
  if (pending.size > 0) return;
  worker?.terminate();
  worker = undefined;
}

function scheduleIdleStop(): void {
  clearIdleTimer();
  if (!worker || pending.size > 0) return;
  idleTimer = setTimeout(() => {
    idleTimer = undefined;
    stopIdleWorker();
  }, ICD_WORKER_IDLE_MS);
}

registerMemoryConsumer({
  id: 'icd10-icd11-map-worker',
  priority: 'worker',
  estimatedBytes: () => (worker ? ESTIMATED_ICD_WORKER_BYTES : 0),
  evict: stopIdleWorker,
});

function getWorker(): Worker {
  clearIdleTimer();
  if (worker) return worker;
  const created = new Worker(new URL('./icd10-icd11-map.worker.ts', import.meta.url), {
    type: 'module',
  });
  created.onmessage = ({ data }: MessageEvent<MappingResponse>) => {
    const request = pending.get(data.id);
    if (!request) return;
    pending.delete(data.id);
    if (pending.size === 0) scheduleIdleStop();
    if ('error' in data) request.reject(new Error(data.error));
    else request.resolve(data.results);
  };
  const fail = (): void => {
    clearIdleTimer();
    created.terminate();
    worker = undefined;
    for (const request of pending.values()) request.reject(new Error('ICD mapping worker failed'));
    pending.clear();
  };
  created.onerror = fail;
  created.onmessageerror = fail;
  worker = created;
  return created;
}

/** WHO's ICD-11 counterpart of an ICD-10 code, loaded off the UI thread on first use. */
export async function icd11ForIcd10(code: string): Promise<Icd10Icd11Result | null> {
  return (await icd11ForIcd10Codes([code]))[0] ?? null;
}

/** The codes of a document that WHO's tables know, de-duplicated, in the order given. */
export async function icd11ForIcd10Codes(
  codes: readonly string[],
): Promise<readonly Icd10Icd11Result[]> {
  const normalized = [...new Set(codes.flatMap((code) => normalizeIcd10Code(code) ?? []))];
  if (normalized.length === 0) return [];
  if (typeof Worker === 'undefined') {
    const data = await loadIcd10Icd11Data();
    return normalized.flatMap((code) => icd10ToIcd11(data, code) ?? []);
  }
  const activeWorker = getWorker();
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      activeWorker.postMessage({ id, codes: normalized } satisfies MappingRequest);
    } catch (cause) {
      pending.delete(id);
      reject(cause);
    }
  });
}
