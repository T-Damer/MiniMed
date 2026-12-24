import type { MedicalCore } from '@localmed/contracts';
import type { AtcSubstance } from '@/features/medications/atc-tree';
import type { MedicationProduct } from '@/features/medications/medication-record';
import { registerMemoryConsumer } from '@/state/memory-budget';

export interface MedicationCatalogData {
  readonly products: readonly MedicationProduct[];
  readonly substances: readonly AtcSubstance[];
}

export interface MedicationCatalogSnapshot extends MedicationCatalogData {
  readonly loading: boolean;
  readonly complete: boolean;
  readonly error?: string;
}

type Loader = (
  signal: AbortSignal,
  publish: (products: readonly MedicationProduct[], substances: readonly AtcSubstance[]) => void,
  waitForSubscriber: () => Promise<void>,
) => Promise<MedicationCatalogData>;

const EMPTY: MedicationCatalogSnapshot = {
  products: [],
  substances: [],
  loading: true,
  complete: false,
};

interface Entry {
  core: MedicalCore;
  readonly version: string | MedicalCore;
  readonly controller: AbortController;
  readonly listeners: Set<(snapshot: MedicationCatalogSnapshot) => void>;
  resume?: () => void;
  snapshot: MedicationCatalogSnapshot;
}

/** The session publishes a new core whenever its installed data version changes. Keep only that
 * core's index, strongly owned across navigation; a route leaving does not cancel its hydration. */
export class MedicationCatalogCache {
  private entry: Entry | undefined;

  peek(core: MedicalCore, version: string | MedicalCore = core): MedicationCatalogSnapshot {
    const entry = this.entry;
    if (!entry) return EMPTY;
    const populated = entry.snapshot.products.length > 0 || entry.snapshot.substances.length > 0;
    return entry.core === core ||
      (entry.version === version && entry.snapshot.complete && populated)
      ? entry.snapshot
      : EMPTY;
  }

  invalidate(core: MedicalCore, version: string | MedicalCore = core): void {
    if (!this.entry) return;
    if (
      this.entry.core !== core &&
      this.entry.version !== version &&
      (this.entry.snapshot.products.length > 0 || this.entry.snapshot.substances.length > 0)
    ) {
      return;
    }
    this.entry.controller.abort();
    this.entry = undefined;
  }

  subscribe(
    core: MedicalCore,
    load: Loader,
    listener: (snapshot: MedicationCatalogSnapshot) => void,
    version: string | MedicalCore = core,
  ): () => void {
    let entry = this.entry;
    const entryPopulated =
      entry !== undefined &&
      (entry.snapshot.products.length > 0 || entry.snapshot.substances.length > 0);
    if (
      !entry ||
      entry.snapshot.error ||
      (entry.core !== core &&
        !(entry.version === version && entry.snapshot.complete && entryPopulated))
    ) {
      entry?.controller.abort();
      entry = {
        core,
        version,
        controller: new AbortController(),
        listeners: new Set(),
        snapshot: EMPTY,
      };
      this.entry = entry;
      const current = entry;
      const publish = (snapshot: MedicationCatalogSnapshot): void => {
        if (current.controller.signal.aborted || this.entry !== current) return;
        current.snapshot = snapshot;
        for (const notify of current.listeners) notify(snapshot);
      };
      const waitForSubscriber = async (): Promise<void> => {
        const { signal } = current.controller;
        while (!signal.aborted && current.listeners.size === 0) {
          await new Promise<void>((resolve) => {
            const resume = () => {
              signal.removeEventListener('abort', resume);
              delete current.resume;
              resolve();
            };
            current.resume = resume;
            signal.addEventListener('abort', resume, { once: true });
          });
        }
      };
      void load(
        current.controller.signal,
        (products, substances) =>
          publish({ products, substances, loading: false, complete: false }),
        waitForSubscriber,
      )
        .then((data) => publish({ ...data, loading: false, complete: true }))
        .catch((cause: unknown) =>
          publish({
            ...current.snapshot,
            loading: false,
            complete: true,
            error: cause instanceof Error ? cause.message : 'Не удалось открыть базу препаратов.',
          }),
        );
    }
    entry.core = core;
    entry.listeners.add(listener);
    entry.resume?.();
    listener(entry.snapshot);
    return () => entry.listeners.delete(listener);
  }

  estimatedBytes(): number {
    const entry = this.entry;
    if (!entry || entry.listeners.size > 0) return 0;
    const count = entry.snapshot.products.length + entry.snapshot.substances.length;
    return count > 0 ? Math.max(4 * 1024 * 1024, count * 1_500) : 0;
  }

  evictIdle(): void {
    const entry = this.entry;
    if (!entry || entry.listeners.size > 0) return;
    entry.controller.abort();
    this.entry = undefined;
  }
}

export const medicationCatalogCache = new MedicationCatalogCache();

registerMemoryConsumer({
  id: 'medication-catalog-cache',
  priority: 'cache',
  estimatedBytes: () => medicationCatalogCache.estimatedBytes(),
  evict: () => {
    medicationCatalogCache.evictIdle();
  },
});
