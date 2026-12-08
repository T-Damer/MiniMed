import type { DocumentIdentity, MedicalStore, StorageHealth } from '@localmed/storage';

import type { ShelfFacts, ShelfFactsStore } from '@/composition/module-shelf-facts';
import { enforceMemoryBudget, registerMemoryConsumer } from '@/state/memory-budget';

/**
 * A large module (a drug set: its own OPFS pool and worker) mounted without being opened. The 13
 * large sets were opened and initialised at every start — 5–7 s of opening and as much again of
 * initialising on a phone (performance log 0.6.109) — although a module file never changes: its
 * pool name carries the version and the checksum. What the search core asks of every mounted store
 * while it starts (health, whole-pack listings) is kept per file and per app build, the same way
 * the module shelf keeps it for the small sets; the file itself is opened by the first call that
 * needs it, or in the background a little after the start ({@link warmDeferredModuleStores}).
 */
const KEPT_LISTINGS = [
  'listDocumentIdentities',
  'listAliases',
  'listNavigationDocuments',
  'listSearchDocuments',
  'listCoreIdentityNames',
  'listEmbeddingProfiles',
] as const;
type KeptListing = (typeof KEPT_LISTINGS)[number];

function isKeptListing(property: string | symbol): property is KeptListing {
  return typeof property === 'string' && (KEPT_LISTINGS as readonly string[]).includes(property);
}

export interface DeferredModuleStoreOptions {
  /** The file's name in the facts store: unique per module version and checksum. */
  readonly key: string;
  readonly facts: ShelfFactsStore;
  /** What an earlier start kept about this file, if anything. */
  readonly kept: ShelfFacts | undefined;
  /** Opens the real store; called once per live worker lifecycle (re-called after eviction). */
  readonly open: () => Promise<MedicalStore>;
  /**
   * The methods the real store has. Callers probe optional store methods by truthiness
   * (`store.scoreVectors && …`), so only these are offered.
   */
  readonly methods: ReadonlySet<string>;
  /**
   * Optional cap on simultaneously open deferred large-module workers across the process (used in
   * iOS standalone PWAs so searching across many >32 MiB modules never spawns 10+ WASM workers at
   * once). Idle workers beyond the cap are evicted LRU and reopened transparently on demand.
   */
  readonly maxOpenStores?: number | undefined;
  /** Optional idle timeout (ms) after which an open worker closes itself to release WASM RAM. */
  readonly idleCloseMs?: number | undefined;
}

interface ActiveDeferredEntry {
  inFlight: number;
  lastUsedAt: number;
  evicting: boolean;
  evict(): Promise<void>;
}

/** Estimated RAM footprint of one live large OPFS worker (16 MiB WASM init + ~20 MiB worker VM). */
const ESTIMATED_DEFERRED_WORKER_BYTES = 36 * 1024 * 1024;
/** Stores mounted from kept facts whose file is not open yet, in mount order. */
const waiting = new Set<() => Promise<unknown>>();
/** Live deferred stores managed by a bounded concurrency budget. */
const activeBudgetedEntries = new Set<ActiveDeferredEntry>();
/** Callers waiting for an active budgeted worker to finish so it can be evicted. */
const budgetWaiters: (() => void)[] = [];
let budgetConsumerRegistered = false;

/** Evicts every currently idle large-module OPFS worker to return its WASM heap to the OS. */
export async function evictIdleDeferredModuleStores(): Promise<number> {
  const idle = [...activeBudgetedEntries].filter(
    (entry) => entry.inFlight === 0 && !entry.evicting,
  );
  await Promise.all(idle.map((entry) => entry.evict()));
  return idle.length;
}

export function estimatedDeferredModuleMemoryBytes(): number {
  return activeBudgetedEntries.size * ESTIMATED_DEFERRED_WORKER_BYTES;
}

function ensureBudgetConsumerRegistered(): void {
  if (budgetConsumerRegistered) return;
  budgetConsumerRegistered = true;
  registerMemoryConsumer({
    id: 'deferred-opfs-modules',
    priority: 'worker',
    estimatedBytes: estimatedDeferredModuleMemoryBytes,
    evict: async () => {
      await evictIdleDeferredModuleStores();
    },
  });
}

function wakeAllBudgetWaiters(): void {
  if (budgetWaiters.length === 0) return;
  const waiters = budgetWaiters.splice(0, budgetWaiters.length);
  for (const wake of waiters) wake();
}

function findIdleBudgetVictim(except: ActiveDeferredEntry): ActiveDeferredEntry | undefined {
  let oldest: ActiveDeferredEntry | undefined;
  for (const candidate of activeBudgetedEntries) {
    if (candidate === except || candidate.inFlight > 0 || candidate.evicting) continue;
    if (!oldest || candidate.lastUsedAt < oldest.lastUsedAt) oldest = candidate;
  }
  return oldest;
}

function waitForBudgetSlot(): Promise<void> {
  return new Promise((resolve) => {
    budgetWaiters.push(resolve);
  });
}

/**
 * Opens the files mounted from kept facts, a few at a time, so the first search or document does
 * not wait for a cold file. Called once the start has settled.
 */
export async function warmDeferredModuleStores(concurrency = 2): Promise<void> {
  const queue = [...waiting];
  const next = async (): Promise<void> => {
    for (let open = queue.shift(); open; open = queue.shift()) {
      // A file that does not open is reported by the call that needs it; warming goes on.
      await open().catch(() => undefined);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, next));
}

export function createDeferredModuleStore(options: DeferredModuleStoreOptions): MedicalStore {
  const kept: { health?: StorageHealth | undefined; listings: Record<string, unknown> } = {
    ...(options.kept?.health ? { health: options.kept.health } : {}),
    listings: { ...options.kept?.listings },
  };
  const maxOpenStores =
    options.maxOpenStores !== undefined && options.maxOpenStores > 0
      ? Math.floor(options.maxOpenStores)
      : undefined;
  const idleCloseMs =
    options.idleCloseMs !== undefined && options.idleCloseMs > 0 ? options.idleCloseMs : undefined;

  let opened: Promise<MedicalStore> | undefined;
  let opening: Promise<MedicalStore> | undefined;
  const pendingListings = new Map<KeptListing, Promise<unknown>>();
  let documentIds: ReadonlySet<string> | undefined;
  let closed = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const clearIdleTimer = (): void => {
    if (idleTimer !== undefined) {
      clearTimeout(idleTimer);
      idleTimer = undefined;
    }
  };

  const remember = (): void => {
    options.facts.save(options.key, {
      ...(kept.health ? { health: kept.health } : {}),
      listings: kept.listings,
    });
  };

  const budgetEntry: ActiveDeferredEntry = {
    inFlight: 0,
    lastUsedAt: 0,
    evicting: false,
    async evict(): Promise<void> {
      if (this.evicting || this.inFlight > 0) return;
      clearIdleTimer();
      const pending = opened;
      if (!pending) {
        activeBudgetedEntries.delete(this);
        wakeAllBudgetWaiters();
        return;
      }
      this.evicting = true;
      opened = undefined;
      opening = undefined;
      try {
        const store = await pending;
        await store.close();
      } catch {
        // An open failure is already handled by the caller that triggered it.
      } finally {
        this.evicting = false;
        activeBudgetedEntries.delete(this);
        wakeAllBudgetWaiters();
      }
    },
  };

  const scheduleIdleClose = (): void => {
    clearIdleTimer();
    if (idleCloseMs === undefined || closed || !opened || budgetEntry.inFlight > 0) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      if (!closed && budgetEntry.inFlight === 0 && opened) {
        void budgetEntry.evict();
      }
    }, idleCloseMs);
  };

  const acquireBudgetSlot = async (): Promise<void> => {
    if (maxOpenStores === undefined) return;
    ensureBudgetConsumerRegistered();
    while (!closed && !opened && !activeBudgetedEntries.has(budgetEntry)) {
      if (activeBudgetedEntries.size < maxOpenStores) {
        activeBudgetedEntries.add(budgetEntry);
        void enforceMemoryBudget(ESTIMATED_DEFERRED_WORKER_BYTES);
        return;
      }
      const victim = findIdleBudgetVictim(budgetEntry);
      if (victim) {
        await victim.evict();
      } else {
        await waitForBudgetSlot();
      }
    }
  };

  /** The real store, opened and initialised once per live worker lifecycle. */
  const real = (): Promise<MedicalStore> => {
    if (closed) return Promise.reject(new Error('The module store is closed.'));
    clearIdleTimer();
    if (opened) return opened;
    if (opening) return opening;
    // Only one caller per cold store acquires a budget slot and opens the worker; concurrent
    // callers for the same store await `opening` instead of entering `budgetWaiters` (where a
    // second waiter holding `inFlight > 0` could prevent eviction and deadlock the entire budget).
    const start = (async (): Promise<MedicalStore> => {
      await acquireBudgetSlot();
      if (closed) {
        activeBudgetedEntries.delete(budgetEntry);
        wakeAllBudgetWaiters();
        throw new Error('The module store is closed.');
      }
      if (opened) return opened;
      waiting.delete(real);
      const pending = options.open().then(async (store) => {
        try {
          const health = await store.initialize();
          if (!kept.health) {
            kept.health = health;
            remember();
          }
          return store;
        } catch (cause) {
          await store.close();
          throw cause;
        }
      });
      opened = pending;
      try {
        return await pending;
      } catch (cause) {
        // The file did not open: what was kept about it is not trusted at the next start.
        options.facts.save(options.key, {});
        if (opened === pending) opened = undefined;
        if (maxOpenStores !== undefined) {
          activeBudgetedEntries.delete(budgetEntry);
          wakeAllBudgetWaiters();
        }
        throw cause;
      }
    })();
    opening = start;
    const clearOpening = (): void => {
      if (opening === start) opening = undefined;
    };
    void start.then(clearOpening, clearOpening);
    return start;
  };

  const withRealStore = async <T>(run: (store: MedicalStore) => Promise<T>): Promise<T> => {
    budgetEntry.inFlight += 1;
    clearIdleTimer();
    try {
      const store = await real();
      return await run(store);
    } finally {
      budgetEntry.inFlight = Math.max(0, budgetEntry.inFlight - 1);
      budgetEntry.lastUsedAt = Date.now();
      if (budgetEntry.inFlight === 0) {
        if (budgetWaiters.length > 0) wakeAllBudgetWaiters();
        else scheduleIdleClose();
      }
    }
  };

  if (kept.health && maxOpenStores === undefined) waiting.add(real);

  const target = {} as MedicalStore;
  return new Proxy(target, {
    get(_target, property) {
      if (typeof property !== 'string' || !options.methods.has(property)) return undefined;
      if (property === 'initialize') {
        return async (seed?: unknown): Promise<StorageHealth> => {
          if (seed !== undefined) {
            kept.health = undefined;
            kept.listings = {};
            documentIds = undefined;
            return withRealStore(async (store) => {
              const health = await store.initialize(seed as never);
              kept.health = health;
              remember();
              return health;
            });
          }
          if (kept.health && !closed) return kept.health;
          await withRealStore(async () => undefined);
          if (!kept.health) throw new Error('The module store reported no health.');
          return kept.health;
        };
      }
      if (property === 'getHealth') {
        return async (): Promise<StorageHealth> => {
          if (kept.health && !closed) return kept.health;
          return withRealStore(async (store) => {
            const health = await store.getHealth();
            kept.health = health;
            remember();
            return health;
          });
        };
      }
      if (property === 'close') {
        return async (): Promise<void> => {
          if (closed) return;
          closed = true;
          clearIdleTimer();
          waiting.delete(real);
          const pending = opened;
          opened = undefined;
          opening = undefined;
          pendingListings.clear();
          try {
            if (pending) await (await pending).close();
          } finally {
            activeBudgetedEntries.delete(budgetEntry);
            wakeAllBudgetWaiters();
          }
        };
      }
      if (isKeptListing(property)) {
        return async (): Promise<unknown> => {
          if (property in kept.listings && !closed) return kept.listings[property];
          if (
            property === 'listSearchDocuments' &&
            'listNavigationDocuments' in kept.listings &&
            !closed
          ) {
            return kept.listings['listNavigationDocuments'];
          }
          const existing =
            pendingListings.get(property) ??
            (property === 'listSearchDocuments'
              ? pendingListings.get('listNavigationDocuments')
              : undefined);
          if (existing) return existing;
          const run = withRealStore(async (store) => {
            const method = store[property] as (() => Promise<unknown>) | undefined;
            // An optional listing the store does not have: the caller's own fallback applies.
            if (typeof method !== 'function') throw new Error(`The store has no ${property}.`);
            const answer = await method.call(store);
            kept.listings[property] = answer;
            remember();
            return answer;
          });
          pendingListings.set(property, run);
          const clearPending = (): void => {
            if (pendingListings.get(property) === run) pendingListings.delete(property);
          };
          void run.then(clearPending, clearPending);
          return run;
        };
      }
      return async (...args: unknown[]): Promise<unknown> => {
        if (
          !closed &&
          typeof args[0] === 'string' &&
          (property === 'getDocument' ||
            property === 'getSectionsByDocument' ||
            property === 'getChunksByDocument')
        ) {
          const identities = kept.listings['listDocumentIdentities'];
          if (!documentIds && Array.isArray(identities)) {
            documentIds = new Set((identities as DocumentIdentity[]).map(({ id }) => id));
          }
          if (documentIds && !documentIds.has(args[0]))
            return property === 'getDocument' ? null : [];
        }
        return withRealStore(async (store) => {
          const method = (store as unknown as Record<string, unknown>)[property];
          if (typeof method !== 'function') {
            throw new Error(`The module store has no method ${property}.`);
          }
          return (method as (...values: unknown[]) => Promise<unknown>).apply(store, args);
        });
      };
    },
    has(_target, property) {
      return typeof property === 'string' && options.methods.has(property);
    },
  });
}

export function resetDeferredModuleStoresForTests(): void {
  waiting.clear();
  activeBudgetedEntries.clear();
  budgetWaiters.length = 0;
  budgetConsumerRegistered = false;
}
