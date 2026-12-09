import type { MedicalCore } from '@localmed/contracts';
import type { AtcSubstance } from '@/features/medications/atc-tree';
import type { MedicationProduct } from '@/features/medications/medication-record';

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
  snapshot: MedicationCatalogSnapshot;
}

/** The session publishes a new core whenever its installed data version changes. Keep only that
 * core's index, strongly owned across navigation; a route leaving does not cancel its hydration. */
export class MedicationCatalogCache {
  private entry: Entry | undefined;

  peek(core: MedicalCore, version: string | MedicalCore = core): MedicationCatalogSnapshot {
    const entry = this.entry;
    return entry && (entry.core === core || (entry.version === version && entry.snapshot.complete))
      ? entry.snapshot
      : EMPTY;
  }

  invalidate(core: MedicalCore, version: string | MedicalCore = core): void {
    if (!this.entry || (this.entry.core !== core && this.entry.version !== version)) return;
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
    if (
      !entry ||
      entry.snapshot.error ||
      (entry.core !== core && !(entry.version === version && entry.snapshot.complete))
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
      void load(current.controller.signal, (products, substances) =>
        publish({ products, substances, loading: false, complete: false }),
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
    listener(entry.snapshot);
    return () => entry.listeners.delete(listener);
  }
}

export const medicationCatalogCache = new MedicationCatalogCache();
