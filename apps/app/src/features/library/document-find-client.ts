import {
  type DocumentFindMatch,
  type DocumentFindMode,
  type DocumentFindUnit,
  findInUnits,
} from '@/features/library/document-find';
import type {
  DocumentFindWorkerRequest,
  DocumentFindWorkerResponse,
} from '@/features/library/document-find-protocol';
import { registerMemoryConsumer } from '@/state/memory-budget';

const IDLE_SHUTDOWN_MS = 30_000;
const ESTIMATED_WORKER_BYTES = 12 * 1024 * 1024;
let nextClientId = 0;

export class DocumentFindClient {
  private readonly consumerId = `document-find-worker:${++nextClientId}`;
  private worker: Worker | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private unitsSynced = false;
  private readonly unregisterBudget: () => void;
  private readonly pending = new Map<
    number,
    {
      readonly query: string;
      readonly mode: DocumentFindMode;
      readonly resolve: (matches: readonly DocumentFindMatch[]) => void;
    }
  >();
  private requestId = 0;
  private latestFindId = 0;
  private units: readonly DocumentFindUnit[] = [];
  private workerFailed = false;
  private allowWorker: boolean;

  public constructor(options?: { readonly allowWorker?: boolean }) {
    this.allowWorker = options?.allowWorker ?? true;
    // Worker is spawned lazily on the first actual search so opening a document without Find
    // never keeps an idle DedicatedWorker + cloned document text in WebView renderer RAM.
    this.unregisterBudget = registerMemoryConsumer({
      id: this.consumerId,
      priority: 'worker',
      estimatedBytes: () => (this.worker ? ESTIMATED_WORKER_BYTES : 0),
      evict: () => {
        if (this.pending.size === 0) this.stopIdleWorker();
      },
    });
  }

  public setUnits(units: readonly DocumentFindUnit[]): void {
    this.units = units;
    this.unitsSynced = false;
    if (!this.worker || this.workerFailed || !this.allowWorker) return;
    this.syncUnitsToWorker();
  }

  public find(query: string, mode: DocumentFindMode): Promise<readonly DocumentFindMatch[]> {
    const trimmed = query.trim();
    if (!trimmed) return Promise.resolve([]);
    const id = ++this.requestId;
    this.latestFindId = id;
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.resolve(findInUnits(this.units, trimmed, mode));
    }
    this.clearIdleTimer();
    if (!this.unitsSynced) this.syncUnitsToWorker();
    return new Promise((resolve) => {
      this.pending.set(id, { query: trimmed, mode, resolve });
      worker.postMessage({
        id,
        type: 'find',
        query: trimmed,
        mode,
      } satisfies DocumentFindWorkerRequest);
    });
  }

  public dispose(): void {
    this.unregisterBudget();
    this.disableWorker();
  }

  private ensureWorker(): Worker | undefined {
    if (this.workerFailed || !this.allowWorker || typeof Worker === 'undefined') return undefined;
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./document-find.worker.ts', import.meta.url), {
      type: 'module',
    });
    this.worker = worker;
    this.unitsSynced = false;
    worker.onmessage = (event: MessageEvent<DocumentFindWorkerResponse>) => {
      const pending = this.pending.get(event.data.id);
      if (!pending) return;
      this.pending.delete(event.data.id);
      if (this.pending.size === 0) this.scheduleIdleShutdown();
      if (event.data.id !== this.latestFindId) return pending.resolve([]);
      if ('error' in event.data) {
        pending.resolve(findInUnits(this.units, pending.query, pending.mode));
        return;
      }
      pending.resolve(event.data.matches);
    };
    worker.onerror = () => {
      this.workerFailed = true;
      this.disableWorker();
    };
    return worker;
  }

  private syncUnitsToWorker(): void {
    if (!this.worker) return;
    this.unitsSynced = true;
    this.worker.postMessage({
      id: ++this.requestId,
      type: 'set-units',
      units: this.units,
    } satisfies DocumentFindWorkerRequest);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== undefined) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    }
  }

  private scheduleIdleShutdown(): void {
    this.clearIdleTimer();
    if (!this.worker || this.pending.size > 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      if (this.pending.size === 0) this.stopIdleWorker();
    }, IDLE_SHUTDOWN_MS);
  }

  private stopIdleWorker(): void {
    this.clearIdleTimer();
    this.worker?.terminate();
    this.worker = undefined;
    this.unitsSynced = false;
  }

  private resolvePendingOnMainThread(): void {
    for (const [id, pending] of this.pending) {
      pending.resolve(
        id === this.latestFindId ? findInUnits(this.units, pending.query, pending.mode) : [],
      );
    }
    this.pending.clear();
  }

  private disableWorker(): void {
    this.stopIdleWorker();
    this.resolvePendingOnMainThread();
  }
}
