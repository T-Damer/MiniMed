import type { MedicalStore, StorageHealth } from '@localmed/storage';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createDeferredModuleStore,
  resetDeferredModuleStoresForTests,
  warmDeferredModuleStores,
} from '@/composition/deferred-module-store';
import type { ShelfFacts, ShelfFactsStore } from '@/composition/module-shelf-facts';

const HEALTH = { ok: true } as unknown as StorageHealth;
const METHODS = new Set([
  'initialize',
  'getHealth',
  'close',
  'listAliases',
  'listCoreIdentityNames',
  'lookupCoreIdentities',
  'listDocumentIdentities',
  'listNavigationDocuments',
  'listDocuments',
  'getDocument',
  'getSectionsByDocument',
  'getChunksByDocument',
  'search',
]);

function realStore() {
  const store = {
    initialize: vi.fn(async () => HEALTH),
    getHealth: vi.fn(async () => HEALTH),
    close: vi.fn(async () => undefined),
    listAliases: vi.fn(async () => [{ id: 'a' }]),
    listCoreIdentityNames: vi.fn(async (): Promise<readonly string[]> => []),
    lookupCoreIdentities: vi.fn(async (_query: string) => []),
    listDocumentIdentities: vi.fn(async () => [{ id: 'd', versionId: 'v1' }]),
    listNavigationDocuments: vi.fn(async () => [{ id: 'd' }]),
    listDocuments: vi.fn(async () => [{ id: 'd', metadata: { big: true } }]),
    getDocument: vi.fn(async (id: string) => (id === 'd' ? { id } : null)),
    getSectionsByDocument: vi.fn(async () => []),
    getChunksByDocument: vi.fn(async () => []),
    search: vi.fn(async () => [{ chunk: { id: 'c' } }]),
  };
  return store as typeof store & MedicalStore;
}

function factsStore(saved = new Map<string, ShelfFacts>()): ShelfFactsStore & {
  readonly saved: Map<string, ShelfFacts>;
} {
  return {
    saved,
    load: async (file) => saved.get(file),
    save: (file, facts) => void saved.set(file, facts),
  };
}

afterEach(resetDeferredModuleStoresForTests);

describe('a large module mounted from kept facts', () => {
  it('the first start opens the file and keeps what it answered', async () => {
    const real = realStore();
    const facts = factsStore();
    const open = vi.fn(async () => real);
    const store = createDeferredModuleStore({
      key: 'k',
      facts,
      kept: undefined,
      open,
      methods: METHODS,
    });

    expect(await store.initialize()).toBe(HEALTH);
    expect(await store.listAliases()).toEqual([{ id: 'a' }]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(facts.saved.get('k')).toEqual({
      health: HEALTH,
      listings: { listAliases: [{ id: 'a' }] },
    });
  });

  it('a later start answers health and listings without opening the file', async () => {
    const real = realStore();
    const open = vi.fn(async () => real);
    const kept = { health: HEALTH, listings: { listAliases: [{ id: 'kept' }] } };
    const store = createDeferredModuleStore({
      key: 'k',
      facts: factsStore(),
      kept,
      open,
      methods: METHODS,
    });

    expect(await store.initialize()).toBe(HEALTH);
    expect(await store.getHealth()).toBe(HEALTH);
    expect(await store.listAliases()).toEqual([{ id: 'kept' }]);
    expect(open).not.toHaveBeenCalled();

    // The first call the facts cannot answer opens and initialises the file, once.
    expect(await store.search({} as never)).toEqual([{ chunk: { id: 'c' } }]);
    expect(await store.listNavigationDocuments?.()).toEqual([{ id: 'd' }]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(real.initialize).toHaveBeenCalledTimes(1);
  });

  it('never keeps the full document listing', async () => {
    const facts = factsStore();
    const store = createDeferredModuleStore({
      key: 'k',
      facts,
      kept: undefined,
      open: async () => realStore(),
      methods: METHODS,
    });
    await store.listDocuments();
    expect(Object.keys(facts.saved.get('k')?.listings ?? {})).not.toContain('listDocuments');
  });

  it('remembers an empty name listing so later identity lookups leave the module closed', async () => {
    const facts = factsStore();
    const real = realStore();
    const open = vi.fn(async () => real);
    const store = createDeferredModuleStore({
      key: 'k',
      facts,
      kept: undefined,
      open,
      methods: METHODS,
    });
    expect(await store.lookupCoreIdentities?.('БАР')).toEqual([]);
    expect(real.listCoreIdentityNames).toHaveBeenCalledTimes(1);
    expect(real.lookupCoreIdentities).not.toHaveBeenCalled();
    await store.close();

    const nextOpen = vi.fn(async () => real);
    const next = createDeferredModuleStore({
      key: 'k',
      facts,
      kept: facts.saved.get('k'),
      open: nextOpen,
      methods: METHODS,
    });
    expect(await next.lookupCoreIdentities?.('БАР')).toEqual([]);
    expect(nextOpen).not.toHaveBeenCalled();
  });

  it('leaves matching to SQLite when the module has identity names', async () => {
    const real = realStore();
    const store = createDeferredModuleStore({
      key: 'k',
      facts: factsStore(),
      kept: { health: HEALTH, listings: { listCoreIdentityNames: ['БАР'] } },
      open: async () => real,
      methods: METHODS,
    });
    expect(await store.lookupCoreIdentities?.('бар')).toEqual([]);
    expect(real.listCoreIdentityNames).not.toHaveBeenCalled();
    expect(real.lookupCoreIdentities).toHaveBeenCalledWith('бар');
    await store.close();
  });

  it('opens a cold module for the reader only when it may hold the requested document', async () => {
    const real = realStore();
    const open = vi.fn(async () => real);
    const store = createDeferredModuleStore({
      key: 'drug-module',
      facts: factsStore(),
      kept: {
        health: HEALTH,
        listings: { listDocumentIdentities: [{ id: 'd', versionId: 'v1' }] },
      },
      open,
      methods: METHODS,
    });

    expect(await store.getDocument('another-pack')).toBeNull();
    expect(await store.getSectionsByDocument('another-pack')).toEqual([]);
    expect(await store.getChunksByDocument('another-pack')).toEqual([]);
    expect(open).not.toHaveBeenCalled();
    expect(await store.getDocument('d')).toEqual({ id: 'd' });
    expect(open).toHaveBeenCalledOnce();
    await store.close();
  });

  it('offers only the methods the real store has', () => {
    const store = createDeferredModuleStore({
      key: 'k',
      facts: factsStore(),
      kept: { health: HEALTH },
      open: async () => realStore(),
      methods: METHODS,
    });
    expect(store.scoreVectors).toBeUndefined();
    expect(store.reference).toBeUndefined();
    expect(typeof store.search).toBe('function');
  });

  it('warming opens the files mounted from facts; closing an unopened store opens nothing', async () => {
    const open = vi.fn(async () => realStore());
    const kept = { health: HEALTH };
    const first = createDeferredModuleStore({
      key: 'a',
      facts: factsStore(),
      kept,
      open,
      methods: METHODS,
    });
    const second = createDeferredModuleStore({
      key: 'b',
      facts: factsStore(),
      kept,
      open,
      methods: METHODS,
    });
    await second.close();
    await warmDeferredModuleStores();
    expect(open).toHaveBeenCalledTimes(1);
    await first.close();
  });

  it('a file that does not open forgets its kept facts', async () => {
    const facts = factsStore();
    const store = createDeferredModuleStore({
      key: 'k',
      facts,
      kept: { health: HEALTH },
      open: async () => {
        throw new Error('gone');
      },
      methods: METHODS,
    });
    await expect(store.search({} as never)).rejects.toThrow('gone');
    expect(facts.saved.get('k')).toEqual({});
  });

  it('caps simultaneously open budgeted stores via LRU eviction and transparently reopens on demand', async () => {
    let liveWorkers = 0;
    let peakLiveWorkers = 0;
    const opens = new Map<string, number>();

    const make = (key: string) =>
      createDeferredModuleStore({
        key,
        facts: factsStore(),
        kept: { health: HEALTH },
        maxOpenStores: 2,
        methods: METHODS,
        open: async () => {
          opens.set(key, (opens.get(key) ?? 0) + 1);
          liveWorkers += 1;
          peakLiveWorkers = Math.max(peakLiveWorkers, liveWorkers);
          const backing = realStore();
          backing.search = vi.fn(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return [{ chunk: { id: key } }] as never;
          });
          backing.close = vi.fn(async () => {
            liveWorkers -= 1;
          });
          return backing;
        },
      });

    const stores = ['m1', 'm2', 'm3', 'm4'].map(make);
    // Budgeted stores are never eagerly opened by background warming.
    await warmDeferredModuleStores();
    expect(peakLiveWorkers).toBe(0);

    // Run 4 concurrent searches across all 4 large modules: peak live workers must stay <= 2.
    const results = await Promise.all(stores.map((store) => store.search({} as never)));
    expect(results).toEqual([
      [{ chunk: { id: 'm1' } }],
      [{ chunk: { id: 'm2' } }],
      [{ chunk: { id: 'm3' } }],
      [{ chunk: { id: 'm4' } }],
    ]);
    expect(peakLiveWorkers).toBeLessThanOrEqual(2);
    expect(liveWorkers).toBeLessThanOrEqual(2);

    // Re-querying an evicted store transparently reopens it while still respecting the cap.
    expect(await stores[0]?.search({} as never)).toEqual([{ chunk: { id: 'm1' } }]);
    expect(opens.get('m1')).toBe(2);
    expect(peakLiveWorkers).toBeLessThanOrEqual(2);

    await Promise.all(stores.map((store) => store.close()));
    expect(liveWorkers).toBe(0);
  });

  it('closes an idle budgeted store after idleCloseMs and reopens on next call', async () => {
    vi.useFakeTimers();
    try {
      let liveWorkers = 0;
      const store = createDeferredModuleStore({
        key: 'idle-mod',
        facts: factsStore(),
        kept: { health: HEALTH },
        maxOpenStores: 2,
        idleCloseMs: 500,
        methods: METHODS,
        open: async () => {
          liveWorkers += 1;
          const backing = realStore();
          backing.close = vi.fn(async () => {
            liveWorkers -= 1;
          });
          return backing;
        },
      });

      await store.search({} as never);
      expect(liveWorkers).toBe(1);

      await vi.advanceTimersByTimeAsync(500);
      expect(liveWorkers).toBe(0);

      // Next call transparently reopens it.
      await store.search({} as never);
      expect(liveWorkers).toBe(1);

      await store.close();
      expect(liveWorkers).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never deadlocks when multiple callers hit the same cold budgeted stores concurrently', async () => {
    let liveWorkers = 0;
    let peakLiveWorkers = 0;

    const make = (key: string) =>
      createDeferredModuleStore({
        key,
        facts: factsStore(),
        kept: { health: HEALTH },
        maxOpenStores: 2,
        methods: new Set([...METHODS, 'listSearchDocuments']),
        open: async () => {
          liveWorkers += 1;
          peakLiveWorkers = Math.max(peakLiveWorkers, liveWorkers);
          await new Promise((resolve) => setTimeout(resolve, 5));
          const backing = realStore();
          backing.listNavigationDocuments = vi.fn(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return [{ id: `${key}-nav` }] as never;
          });
          backing.search = vi.fn(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
            return [{ chunk: { id: `${key}-hit` } }] as never;
          });
          backing.close = vi.fn(async () => {
            liveWorkers -= 1;
          });
          return backing;
        },
      });

    const stores = ['m1', 'm2', 'm3', 'm4', 'm5'].map(make);
    // Simulate concurrent catalog listing + navigation + search across all 5 stores with cap=2.
    const results = await Promise.all(
      stores.flatMap((store) => [
        store.listNavigationDocuments?.(),
        store.listSearchDocuments?.(),
        store.search({} as never),
      ]),
    );
    expect(results).toHaveLength(15);
    expect(peakLiveWorkers).toBeLessThanOrEqual(2);
    expect(liveWorkers).toBeLessThanOrEqual(2);

    await Promise.all(stores.map((store) => store.close()));
    expect(liveWorkers).toBe(0);
  });

  it('prunes search and vector calls by kept documentIds, specialties, and embedding profiles without opening the worker', async () => {
    const open = vi.fn(async () => realStore());
    const store = createDeferredModuleStore({
      key: 'pruned',
      facts: factsStore(),
      kept: {
        health: HEALTH,
        listings: {
          listDocumentIdentities: [{ id: 'doc-1', versionId: 'v1' }],
          listNavigationDocuments: [{ id: 'doc-1', metadata: { specialties: ['cardiology'] } }],
          listEmbeddingProfiles: [{ id: 'e5-v1' }],
        },
      },
      methods: new Set([...METHODS, 'rankLexicalMatches', 'scoreVectors']),
      open,
    });

    expect(store.isWarm?.()).toBe(false);
    expect(
      await store.search({
        ftsQuery: 'test',
        terms: ['test'],
        filters: { documentIds: ['other'] },
        limit: 10,
      }),
    ).toEqual([]);
    expect(
      await store.rankLexicalMatches?.({
        ftsQuery: 'test',
        terms: ['test'],
        filters: { specialties: ['psychiatry'] },
        limit: 10,
      }),
    ).toEqual([]);
    expect(
      await store.scoreVectors?.({
        profileId: 'different-profile',
        vector: [1],
        norm: 1,
        filters: {},
        limit: 10,
      }),
    ).toEqual([]);
    expect(open).not.toHaveBeenCalled();

    // Matching filter opens the worker and reports warm until closed.
    await store.search({
      ftsQuery: 'test',
      terms: ['test'],
      filters: { documentIds: ['doc-1'], specialties: ['cardiology'] },
      limit: 10,
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(store.isWarm?.()).toBe(true);
    await store.close();
    expect(store.isWarm?.()).toBe(false);
  });
});
