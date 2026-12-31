import type { ContentPackSeed, CoreIdentityHit } from '@localmed/contracts';
import type { StorageHealth } from '@localmed/storage';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkerOpfsMedicalStore } from '@/composition/worker-opfs-medical-store';

const HEALTH: StorageHealth = {
  schemaVersion: 1,
  sqliteVersion: 'test',
  fts5Available: true,
  contentPackIds: ['pack'],
  documentCount: 1,
  backend: 'sqlite-wasm',
  persistent: true,
  installation: 'copied',
  sizeBytes: 421_000_000,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WorkerOpfsMedicalStore', () => {
  it('opens the pack in a dedicated worker with an isolated SAH pool name', async () => {
    const postMessage = vi.fn();
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: {
        postMessage: typeof postMessage;
        terminate: typeof terminate;
        onmessage: unknown;
        onerror: unknown;
      }) {
        this.postMessage = postMessage;
        this.terminate = terminate;
        this.onmessage = undefined;
        this.onerror = undefined;
      }),
    );

    const openPromise = WorkerOpfsMedicalStore.open({
      url: 'https://example.test/content/medications.db',
      databaseName: 'medications.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-pack',
    });

    expect(postMessage).toHaveBeenCalledWith({
      id: 1,
      type: 'open',
      url: 'https://example.test/content/medications.db',
      databaseName: 'medications.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-pack',
    });

    const worker = vi.mocked(Worker).mock.instances[0] as unknown as {
      onmessage?: (event: MessageEvent) => void;
    };
    worker.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);

    const store = await openPromise;
    const documents = [{ id: 'doc-1' }];
    const listPromise = store.listDocuments();
    expect(postMessage).toHaveBeenCalledWith({
      id: 2,
      type: 'call',
      method: 'listDocuments',
      args: [],
    });
    worker.onmessage?.({ data: { id: 2, result: documents } } as MessageEvent);
    await expect(listPromise).resolves.toEqual(documents);

    const integrityPromise = store.inspectIntegrity();
    expect(postMessage).toHaveBeenCalledWith({
      id: 3,
      type: 'call',
      method: 'inspectIntegrity',
      args: [],
    });
    worker.onmessage?.({
      data: {
        id: 3,
        result: { integrity: 'ok', foreignKeyViolations: 0, chunkCount: 1, ftsRowCount: 1 },
      },
    } as MessageEvent);
    await expect(integrityPromise).resolves.toMatchObject({ integrity: 'ok' });

    const projections = [
      { method: 'listDocumentIdentities', rows: [{ id: 'doc-1', versionId: 'version-1' }] },
      {
        method: 'listSearchDocuments',
        rows: [
          {
            id: 'doc-1',
            title: 'Document one',
            shortTitle: null,
            sourceType: 'medical_reference',
            metadata: {},
          },
        ],
      },
    ] as const;
    for (const [index, projection] of projections.entries()) {
      const id = 4 + index;
      const pending = store[projection.method]();
      expect(postMessage).toHaveBeenCalledWith({
        id,
        type: 'call',
        method: projection.method,
        args: [],
      });
      worker.onmessage?.({ data: { id, result: projection.rows } } as MessageEvent);
      await expect(pending).resolves.toEqual(projection.rows);
    }
    const identities: CoreIdentityHit[] = ['meaning-one', 'meaning-two'].map((entityId) => ({
      name: 'НА',
      title: 'НА',
      kind: 'abbreviation',
      coverage: 'source-backed',
      target: {
        type: 'definition',
        moduleId: 'definition-reference',
        moduleVersion: '2026.9.30',
        editionId: 'source-edition',
        entityId,
      },
    }));
    const identityPromise = store.lookupCoreIdentities('НА');
    expect(postMessage).toHaveBeenCalledWith({
      id: 6,
      type: 'call',
      method: 'lookupCoreIdentities',
      args: ['НА'],
    });
    worker.onmessage?.({ data: { id: 6, result: identities } } as MessageEvent);
    await expect(identityPromise).resolves.toEqual(identities);
    expect(Worker).toHaveBeenCalledOnce();

    const closePromise = store.close();
    expect(postMessage).toHaveBeenCalledWith({
      id: 7,
      type: 'call',
      method: 'close',
      args: [],
    });
    worker.onmessage?.({ data: { id: 7, result: undefined } } as MessageEvent);
    await closePromise;
    expect(terminate).toHaveBeenCalledOnce();
  });

  it('gathers a long listing sent in pages and resolves once with every row', async () => {
    const postMessage = vi.fn();
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: {
        postMessage: typeof postMessage;
        terminate: () => void;
        onmessage: unknown;
        onerror: unknown;
      }) {
        this.postMessage = postMessage;
        this.terminate = () => undefined;
        this.onmessage = undefined;
        this.onerror = undefined;
      }),
    );
    const openPromise = WorkerOpfsMedicalStore.open({
      url: 'https://example.test/content/paged.db',
      databaseName: 'paged.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-paged',
    });
    const worker = vi.mocked(Worker).mock.instances[0] as unknown as {
      onmessage?: (event: MessageEvent) => void;
    };
    worker.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
    const store = await openPromise;

    let settled = false;
    const listPromise = store.listDocuments().then((rows) => {
      settled = true;
      return rows;
    });
    worker.onmessage?.({
      data: { id: 2, part: [{ id: 'doc-1' }, { id: 'doc-2' }] },
    } as MessageEvent);
    worker.onmessage?.({ data: { id: 2, part: [{ id: 'doc-3' }] } } as MessageEvent);
    await Promise.resolve();
    expect(settled).toBe(false);
    worker.onmessage?.({ data: { id: 2, result: [] } } as MessageEvent);
    await expect(listPromise).resolves.toEqual([{ id: 'doc-1' }, { id: 'doc-2' }, { id: 'doc-3' }]);
  });

  it('reports another tab holding the pool and starts the open timeout only after the lock', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'Worker',
        vi.fn(function FakeWorker(this: {
          postMessage: () => void;
          terminate: () => void;
          onmessage: unknown;
          onerror: unknown;
        }) {
          this.postMessage = () => undefined;
          this.terminate = () => undefined;
          this.onmessage = undefined;
          this.onerror = undefined;
        }),
      );
      const waiting = vi.fn();
      let settled = false;
      const openPromise = WorkerOpfsMedicalStore.open(
        {
          url: 'https://example.test/content/core.db',
          databaseName: 'core.db',
          fetchTimeoutMs: 1_000,
          poolName: 'minimed-sah-lock-test',
        },
        undefined,
        waiting,
      );
      void openPromise.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      const worker = vi.mocked(Worker).mock.instances[0] as unknown as {
        onmessage?: (event: MessageEvent) => void;
      };
      worker.onmessage?.({ data: { id: 1, status: 'lock-wait' } } as MessageEvent);
      expect(waiting).toHaveBeenLastCalledWith(true);

      await vi.advanceTimersByTimeAsync(5_000);
      expect(settled).toBe(false);

      worker.onmessage?.({ data: { id: 1, status: 'lock-acquired' } } as MessageEvent);
      expect(waiting).toHaveBeenLastCalledWith(false);
      worker.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
      await expect(openPromise).resolves.toBeInstanceOf(WorkerOpfsMedicalStore);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares one worker while the same SAH pool has multiple active stores', async () => {
    const workers: Array<{
      postMessage: ReturnType<typeof vi.fn>;
      terminate: ReturnType<typeof vi.fn>;
      onmessage?: (event: MessageEvent) => void;
      onerror?: () => void;
    }> = [];
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: (typeof workers)[number]) {
        this.postMessage = vi.fn();
        this.terminate = vi.fn();
        workers.push(this);
      }),
    );
    const options = {
      url: 'https://example.test/content/medications.db',
      databaseName: 'medications.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-pack',
    };

    const firstPromise = WorkerOpfsMedicalStore.open(options);
    workers[0]?.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
    const first = await firstPromise;
    const secondPromise = WorkerOpfsMedicalStore.open({ ...options, url: 'blob:second' });
    const second = await secondPromise;

    const firstClose = first.close();
    const earlyCloseRequest = workers[0]?.postMessage.mock.calls.findLast(
      ([message]) => message.type === 'call' && message.method === 'close',
    )?.[0];
    if (earlyCloseRequest) {
      workers[0]?.onmessage?.({
        data: { id: earlyCloseRequest.id, result: undefined },
      } as MessageEvent);
    }
    await firstClose;
    const terminatedAfterFirstClose = workers[0]?.terminate.mock.calls.length ?? 0;

    const finalClose = second.close();
    const owner = workers.at(-1);
    const closeRequest = owner?.postMessage.mock.calls.findLast(
      ([message]) => message.type === 'call' && message.method === 'close',
    )?.[0];
    owner?.onmessage?.({ data: { id: closeRequest?.id, result: undefined } } as MessageEvent);
    await finalClose;

    expect(Worker).toHaveBeenCalledOnce();
    expect(terminatedAfterFirstClose).toBe(0);
    expect(workers[0]?.terminate).toHaveBeenCalledOnce();
  });

  it('reads each whole-pack listing once per pool owner, across the leases of a core rebuild', async () => {
    const workers: Array<{
      postMessage: ReturnType<typeof vi.fn>;
      terminate: ReturnType<typeof vi.fn>;
      onmessage?: (event: MessageEvent) => void;
    }> = [];
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: (typeof workers)[number]) {
        this.postMessage = vi.fn();
        this.terminate = vi.fn();
        workers.push(this);
      }),
    );
    const options = {
      url: 'https://example.test/content/core.db',
      databaseName: 'core.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-core',
    };
    const firstPromise = WorkerOpfsMedicalStore.open(options);
    const worker = workers[0];
    worker?.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
    const first = await firstPromise;
    const calls = (method: string) =>
      worker?.postMessage.mock.calls.filter(([message]) => message.method === method) ?? [];
    const answerLast = (method: string, result: unknown, error?: string): void => {
      const request = calls(method).at(-1)?.[0];
      worker?.onmessage?.({
        data: error ? { id: request?.id, error } : { id: request?.id, result },
      } as MessageEvent);
    };

    const navigation = [{ id: 'doc-1' }];
    const firstList = first.listSearchDocuments();
    // The rebuilt core leases the same owner even while the listing is still in flight.
    const second = await WorkerOpfsMedicalStore.open(options);
    const secondList = second.listNavigationDocuments('lookup');
    const searchList = second.listSearchDocuments();
    expect(calls('listNavigationDocuments')).toHaveLength(1);
    expect(calls('listSearchDocuments')).toHaveLength(0);
    answerLast('listNavigationDocuments', navigation);
    await expect(firstList).resolves.toEqual(navigation);
    await expect(secondList).resolves.toBe(await firstList);
    await expect(searchList).resolves.toBe(await firstList);
    expect(calls('listNavigationDocuments')[0]?.[0].args).toEqual(['lookup']);
    const reader = second.listNavigationDocuments();
    expect(calls('listNavigationDetails')).toHaveLength(1);
    const metadata = { canonicalDefinition: { text: 'definition' } };
    answerLast('listNavigationDetails', [{ id: 'doc-1', metadata }]);
    await expect(reader).resolves.toEqual([{ id: 'doc-1', metadata }]);
    await expect(firstList).resolves.toEqual(navigation);
    await expect(second.listSearchDocuments()).resolves.toBe(await reader);
    await expect(first.listNavigationDocuments()).resolves.toBe(await reader);

    const full = [{ id: 'doc-1', metadata: { extra: 'full' } }];
    const fullFirst = first.listDocuments();
    const fullSecond = second.listDocuments();
    expect(calls('listDocuments')).toHaveLength(1);
    answerLast('listDocuments', full);
    await expect(fullFirst).resolves.toEqual(full);
    await expect(fullSecond).resolves.toBe(await fullFirst);
    await expect(second.listDocuments()).resolves.toBe(await fullFirst);
    expect(calls('listDocuments')).toHaveLength(1);

    // A failed read reaches its caller and is not kept.
    const failed = second.listAliases();
    answerLast('listAliases', undefined, 'busy');
    await expect(failed).rejects.toThrow('busy');
    const retried = second.listAliases();
    answerLast('listAliases', [{ id: 'alias-1' }]);
    await expect(retried).resolves.toEqual([{ id: 'alias-1' }]);
    expect(calls('listAliases')).toHaveLength(2);

    const vocabulary = first.lookupAliases?.spellingAliases(['name']);
    expect(second.lookupAliases?.spellingAliases(['name'])).toBe(vocabulary);
    answerLast('spellingAliases', [{ id: 'drug' }]);
    await expect(vocabulary).resolves.toEqual([{ id: 'drug' }]);
    expect(calls('spellingAliases')).toHaveLength(1);

    // Seeding writes into the pack, so the listings are read again afterwards.
    const seeded = second.initialize({ id: 'seed' } as unknown as ContentPackSeed);
    answerLast('initialize', HEALTH);
    await seeded;
    const refreshed = second.lookupAliases?.spellingAliases(['name']);
    answerLast('spellingAliases', []);
    await expect(refreshed).resolves.toEqual([]);
    expect(calls('spellingAliases')).toHaveLength(2);
    const reread = second.listNavigationDocuments();
    answerLast('listNavigationDocuments', navigation);
    await reread;
    expect(calls('listNavigationDocuments')).toHaveLength(2);
    const fullReread = second.listDocuments();
    answerLast('listDocuments', full);
    await expect(fullReread).resolves.toEqual(full);
    expect(calls('listDocuments')).toHaveLength(2);

    // Invalidation must not allow a late failed listing to evict its replacement.
    const oldAliases = second.listAliases();
    const oldRequest = calls('listAliases').at(-1)?.[0];
    const oldFailure = expect(oldAliases).rejects.toThrow('stale');
    const reseeded = second.initialize({ id: 'new-seed' } as unknown as ContentPackSeed);
    answerLast('initialize', HEALTH);
    await reseeded;
    const newAliases = second.listAliases();
    worker?.onmessage?.({ data: { id: oldRequest?.id, error: 'stale' } } as MessageEvent);
    await oldFailure;
    const sharedNewAliases = first.listAliases();
    expect(calls('listAliases')).toHaveLength(4);
    answerLast('listAliases', [{ id: 'new-alias' }]);
    await expect(newAliases).resolves.toEqual([{ id: 'new-alias' }]);
    await expect(sharedNewAliases).resolves.toBe(await newAliases);
  });

  it('rejects pending calls when the worker fails', async () => {
    const postMessage = vi.fn();
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: {
        postMessage: typeof postMessage;
        terminate: typeof terminate;
        onmessage: unknown;
        onerror: unknown;
      }) {
        this.postMessage = postMessage;
        this.terminate = terminate;
        this.onmessage = undefined;
        this.onerror = undefined;
      }),
    );

    const openPromise = WorkerOpfsMedicalStore.open({
      url: 'https://example.test/content/medications.db',
      databaseName: 'medications.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-pack',
    });
    const worker = vi.mocked(Worker).mock.instances[0] as unknown as {
      onmessage?: (event: MessageEvent) => void;
      onerror?: () => void;
    };
    worker.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
    const store = await openPromise;

    const listPromise = store.listDocuments();
    worker.onerror?.();
    await expect(listPromise).rejects.toThrow('OPFS pack worker failed.');
    expect(terminate).toHaveBeenCalledOnce();

    await store.close();
    expect(terminate).toHaveBeenCalledOnce();
    expect(postMessage).toHaveBeenCalledTimes(2);
  });

  it('terminates the worker when open fails', async () => {
    const postMessage = vi.fn();
    const terminate = vi.fn();
    vi.stubGlobal(
      'Worker',
      vi.fn(function FakeWorker(this: {
        postMessage: typeof postMessage;
        terminate: typeof terminate;
        onmessage: unknown;
        onerror: unknown;
      }) {
        this.postMessage = postMessage;
        this.terminate = terminate;
        this.onmessage = undefined;
        this.onerror = undefined;
      }),
    );

    const openPromise = WorkerOpfsMedicalStore.open({
      url: 'https://example.test/content/medications.db',
      databaseName: 'medications.db',
      fetchTimeoutMs: 180_000,
      poolName: 'minimed-sah-pack',
    });
    const worker = vi.mocked(Worker).mock.instances[0] as unknown as {
      onmessage?: (event: MessageEvent) => void;
    };
    worker.onmessage?.({
      data: { id: 1, error: 'Missing required OPFS APIs.' },
    } as MessageEvent);

    await expect(openPromise).rejects.toThrow('Missing required OPFS APIs.');
    expect(terminate).toHaveBeenCalledOnce();
  });
});

it('waits for the last lease to close before opening the same pool again', async () => {
  const workers: Array<{
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
    onmessage?: (event: MessageEvent) => void;
  }> = [];
  vi.stubGlobal(
    'Worker',
    vi.fn(function FakeWorker(this: (typeof workers)[number]) {
      this.postMessage = vi.fn();
      this.terminate = vi.fn();
      workers.push(this);
    }),
  );
  const options = {
    url: 'https://example.test/core.db',
    databaseName: 'core.db',
    poolName: 'reload-test',
    fetchTimeoutMs: 5000,
  };
  const firstOpen = WorkerOpfsMedicalStore.open(options);
  workers[0]?.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
  const first = await firstOpen;
  const closing = first.close();
  const reopening = WorkerOpfsMedicalStore.open(options);
  await Promise.resolve();
  expect(workers).toHaveLength(1);
  workers[0]?.onmessage?.({ data: { id: 2, result: undefined } } as MessageEvent);
  await closing;
  await vi.waitFor(() => expect(workers).toHaveLength(2));
  workers[1]?.onmessage?.({ data: { id: 1, result: HEALTH } } as MessageEvent);
  const second = await reopening;
  const closed = second.close();
  workers[1]?.onmessage?.({ data: { id: 2, result: undefined } } as MessageEvent);
  await closed;
  expect(workers[0]?.terminate).toHaveBeenCalledOnce();
});
