import { Capacitor } from '@capacitor/core';
import bundledCoreReport from '@localmed/app/content/core-report';
import type { MedicalStore } from '@localmed/storage';
import { CapacitorMedicalStore, LocalMedDatabase } from '@localmed/storage-capacitor';
import { SQLITE_WASM_DESERIALIZE_MAX_BYTES, SqliteMedicalStore } from '@localmed/storage-sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANDROID_CORE_DOWNLOAD,
  builtInCompanionMounts,
  createNativeStore,
  createRequiredWebCoreStore,
  hasSqliteHeader,
  shouldOpenPackagedMedicationsInSearchWorker,
  shouldOpenPackagedWasmCompanion,
} from '@/composition/create-browser-core';
import { WorkerOpfsMedicalStore } from '@/composition/worker-opfs-medical-store';
import { downloadFileWithRetry, hasRetainedFileDownload } from '@/features/network/download-retry';

vi.mock('@localmed/storage-capacitor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@localmed/storage-capacitor')>()),
  LocalMedDatabase: {
    hasCorePack: vi.fn(),
    installDownloadedCore: vi.fn(),
    addListener: vi.fn(),
  },
}));

vi.mock('@/features/network/download-retry', () => ({
  hasRetainedFileDownload: vi.fn(async () => false),
  downloadFileWithRetry: vi.fn(async (_options, consume) =>
    consume({ id: 'a'.repeat(64), filePath: '/stage', sizeBytes: 512 }),
  ),
}));

function store(): MedicalStore {
  return {} as MedicalStore;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Android core first launch', () => {
  it('keeps the Android download URL paired with its exact qualified encoding', () => {
    expect(ANDROID_CORE_DOWNLOAD).toEqual({
      url: bundledCoreReport.distributions.android.url,
      compression: bundledCoreReport.distributions.android.compression,
      transferSha256: bundledCoreReport.distributions.android.transferSha256,
      transferSizeBytes: bundledCoreReport.distributions.android.transferSizeBytes,
      checksum: bundledCoreReport.distributions.android.checksum,
    });
    // The gzip transfer is the browser bundle's archive: one file, two checksums (archive/decoded).
    expect(bundledCoreReport.distributions.android.transferSha256).toBe(
      bundledCoreReport.distributions.browser.compressedChecksum,
    );
    expect(bundledCoreReport.distributions.android.transferSizeBytes).toBe(
      bundledCoreReport.distributions.browser.compressedSizeBytes,
    );
    expect(bundledCoreReport.distributions.android.pageSizeBytes).toBe(
      bundledCoreReport.distributions.browser.pageSizeBytes,
    );
  });
  it('waits for the download action, forwards progress, and reuses an installed core offline', async () => {
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    vi.stubGlobal('window', {
      location: { href: 'http://localhost/' },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ outputChecksum: `sha256:${'a'.repeat(64)}` })),
      ),
    );
    vi.spyOn(CapacitorMedicalStore.prototype, 'initialize').mockResolvedValue({
      schemaVersion: 1,
      sqliteVersion: '3',
      fts5Available: true,
      contentPackIds: [],
      documentCount: 1,
      backend: 'sqlite-native',
      persistent: true,
      installation: 'reused',
      sizeBytes: 512,
    });
    vi.mocked(LocalMedDatabase.hasCorePack).mockResolvedValue({ installed: false });
    const remove = vi.fn(async () => undefined);
    const onProgress = vi.fn();
    vi.mocked(LocalMedDatabase.addListener).mockImplementation(async (_event, listener) => {
      listener({ loaded: 128, total: 512 });
      return { remove };
    });
    vi.mocked(LocalMedDatabase.installDownloadedCore).mockResolvedValue();
    let start: (() => void) | undefined;
    const requestDownload = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          start = resolve;
        }),
    );
    const pending = createNativeStore({ requestDownload, onProgress });
    await vi.waitFor(() => expect(requestDownload).toHaveBeenCalledOnce());
    expect(LocalMedDatabase.installDownloadedCore).not.toHaveBeenCalled();
    start?.();
    await pending;
    expect(LocalMedDatabase.installDownloadedCore).toHaveBeenCalledOnce();
    expect(onProgress).toHaveBeenCalledWith({ loaded: 128, total: 512 });
    expect(LocalMedDatabase.installDownloadedCore).toHaveBeenCalledWith({
      expectedSha256: ANDROID_CORE_DOWNLOAD.checksum,
      id: 'a'.repeat(64),
      compression: 'gzip',
    });
    expect(downloadFileWithRetry).toHaveBeenCalledOnce();
    expect(downloadFileWithRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        url: ANDROID_CORE_DOWNLOAD.url,
        cacheKey: ANDROID_CORE_DOWNLOAD.transferSha256,
        expectedBytes: ANDROID_CORE_DOWNLOAD.transferSizeBytes,
      }),
      expect.any(Function),
    );
    expect(requestDownload).toHaveBeenCalledWith(false);
    expect(remove).toHaveBeenCalledOnce();
    vi.mocked(LocalMedDatabase.hasCorePack).mockResolvedValue({ installed: true });
    await createNativeStore({ requestDownload, onProgress });
    expect(requestDownload).toHaveBeenCalledOnce();
    expect(LocalMedDatabase.installDownloadedCore).toHaveBeenCalledOnce();
    vi.mocked(LocalMedDatabase.hasCorePack).mockResolvedValue({ installed: false, bundled: true });
    await createNativeStore({ requestDownload, onProgress });
    expect(requestDownload).toHaveBeenCalledOnce();
    expect(downloadFileWithRetry).toHaveBeenCalledOnce();
    vi.mocked(LocalMedDatabase.hasCorePack).mockResolvedValue({ installed: false });
    vi.mocked(hasRetainedFileDownload).mockResolvedValue(true);
    vi.mocked(LocalMedDatabase.installDownloadedCore).mockRejectedValue(
      new Error('checksum mismatch'),
    );
    const resume = vi.fn(async () => undefined);
    await expect(createNativeStore({ requestDownload: resume, onProgress })).rejects.toThrow(
      'checksum mismatch',
    );
    expect(resume).toHaveBeenCalledWith(true);
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe('createRequiredWebCoreStore', () => {
  it('opens a declared oversized core directly through the OPFS worker without GET', async () => {
    const opfsStore = store();
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(null, {
          headers: {
            'Content-Length': String(SQLITE_WASM_DESERIALIZE_MAX_BYTES + 1),
          },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const open = vi
      .spyOn(WorkerOpfsMedicalStore, 'open')
      .mockResolvedValue(opfsStore as WorkerOpfsMedicalStore);
    const createFromBytes = vi.spyOn(SqliteMedicalStore, 'createFromBytes');

    const result = await createRequiredWebCoreStore('https://example.test/app/');

    expect(result).toBe(opfsStore);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('HEAD');
    expect(createFromBytes).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(
      {
        url: 'https://example.test/app/content/core.db',
        databaseName: 'core.db',
        fetchTimeoutMs: 180_000,
        poolName: 'minimed-sah-core',
      },
      undefined,
      undefined,
    );
  });

  it('opens the verified native file through a checksum-specific OPFS identity for the fallback', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(null, {
          headers: { 'Content-Length': String(SQLITE_WASM_DESERIALIZE_MAX_BYTES + 1) },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const open = vi
      .spyOn(WorkerOpfsMedicalStore, 'open')
      .mockResolvedValue(store() as WorkerOpfsMedicalStore);
    const url = 'https://localhost/_capacitor_file_/data/localmed/content/core.db';
    const onWaitingForOtherTab = vi.fn();
    await createRequiredWebCoreStore(
      'https://localhost/',
      url,
      'core.verified-sha.db',
      undefined,
      onWaitingForOtherTab,
    );
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ url, databaseName: 'core.verified-sha.db' }),
      undefined,
      onWaitingForOtherTab,
    );
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(url);
  });

  it('keeps a small required core in SQLite WASM', async () => {
    const bytes = new TextEncoder().encode('SQLite format 3\u0000small');
    const wasmStore = store();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { headers: { 'Content-Length': String(bytes.byteLength) } }),
      )
      .mockResolvedValueOnce(new Response(bytes));
    vi.stubGlobal('fetch', fetchMock);
    const createFromBytes = vi
      .spyOn(SqliteMedicalStore, 'createFromBytes')
      .mockResolvedValue(wasmStore as SqliteMedicalStore);
    const open = vi.spyOn(WorkerOpfsMedicalStore, 'open');

    const result = await createRequiredWebCoreStore('https://example.test/app/');

    expect(result).toBe(wasmStore);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(createFromBytes).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it.each([null, '0', 'invalid'])(
    'streams a core of unknown size (%s) directly in its OPFS owner',
    async (length) => {
      const fetchMock = vi.fn(
        async () =>
          new Response(null, {
            headers: length === null ? {} : { 'Content-Length': length },
          }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const open = vi
        .spyOn(WorkerOpfsMedicalStore, 'open')
        .mockResolvedValue(store() as WorkerOpfsMedicalStore);
      const createFromBytes = vi.spyOn(SqliteMedicalStore, 'createFromBytes');
      await createRequiredWebCoreStore('https://example.test/app/');
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(open).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://example.test/app/content/core.db' }),
        undefined,
        undefined,
      );
      expect(createFromBytes).not.toHaveBeenCalled();
    },
  );

  it('cancels an oversized GET despite a small HEAD and gives the original URL to OPFS', async () => {
    const cancel = vi.fn();
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(SQLITE_WASM_DESERIALIZE_MAX_BYTES + 1));
        },
        cancel,
      }),
    );
    const arrayBuffer = vi.spyOn(response, 'arrayBuffer');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(null, {
            headers: { 'Content-Length': '32' },
          }),
        )
        .mockResolvedValueOnce(response),
    );
    const open = vi
      .spyOn(WorkerOpfsMedicalStore, 'open')
      .mockResolvedValue(store() as WorkerOpfsMedicalStore);
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL');
    await createRequiredWebCoreStore('https://example.test/app/');
    expect(cancel).toHaveBeenCalledOnce();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(createObjectUrl).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.test/app/content/core.db' }),
      undefined,
      undefined,
    );
  });

  it('rejects a required core whose GET response is not SQLite', async () => {
    const invalidBytes = new TextEncoder().encode('<!doctype html>');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { headers: { 'Content-Length': String(invalidBytes.byteLength) } }),
      )
      .mockResolvedValueOnce(new Response(invalidBytes));
    vi.stubGlobal('fetch', fetchMock);
    const createFromBytes = vi.spyOn(SqliteMedicalStore, 'createFromBytes');
    const open = vi.spyOn(WorkerOpfsMedicalStore, 'open');

    await expect(createRequiredWebCoreStore('https://example.test/app/')).rejects.toThrow(
      'core.db is not SQLite',
    );
    expect(createFromBytes).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('builtInCompanionMounts', () => {
  it('uses the packaged regulatory database when no downloaded replacement exists', () => {
    const mounts = builtInCompanionMounts(
      {
        mkbStore: store(),
        medicationsStore: store(),
        ambulatoryStore: store(),
        regulatoryStore: store(),
        referenceStore: store(),
      },
      new Set(),
    );

    expect(mounts.map((mount) => mount.moduleId)).toEqual([
      'minimed.mkb.ru',
      'minimed.medications.ru',
      'minimed.ambulatory.v1',
      'minimed.regulatory.pediatrics.ru',
      'minimed.reference.pediatrics.ru',
    ]);
  });

  it('does not mount the packaged regulatory copy beside an installed replacement', () => {
    const mounts = builtInCompanionMounts(
      {
        mkbStore: store(),
        medicationsStore: store(),
        ambulatoryStore: store(),
        regulatoryStore: store(),
        referenceStore: store(),
      },
      new Set(['minimed.regulatory.pediatrics.ru']),
    );

    expect(mounts.map((mount) => mount.moduleId)).toEqual([
      'minimed.mkb.ru',
      'minimed.medications.ru',
      'minimed.ambulatory.v1',
      'minimed.reference.pediatrics.ru',
    ]);
  });

  it('does not mount the packaged reference copy beside an installed replacement', () => {
    const mounts = builtInCompanionMounts(
      {
        mkbStore: store(),
        medicationsStore: store(),
        ambulatoryStore: store(),
        regulatoryStore: store(),
        referenceStore: store(),
      },
      new Set(['minimed.reference.pediatrics.ru']),
    );

    expect(mounts.map((mount) => mount.moduleId)).toEqual([
      'minimed.mkb.ru',
      'minimed.medications.ru',
      'minimed.ambulatory.v1',
      'minimed.regulatory.pediatrics.ru',
    ]);
  });
});

describe('hasSqliteHeader', () => {
  it('rejects an HTML fallback served for a missing database asset', () => {
    expect(hasSqliteHeader(new TextEncoder().encode('<!doctype html>'))).toBe(false);
  });

  it('accepts a SQLite database header', () => {
    expect(hasSqliteHeader(new TextEncoder().encode('SQLite format 3\u0000'))).toBe(true);
  });
});

describe('shouldOpenPackagedWasmCompanion', () => {
  it('refuses local-dev packs that cannot fit in sqlite-wasm memory', () => {
    expect(shouldOpenPackagedWasmCompanion('mkb.db', undefined, new Set())).toBe(false);
    expect(shouldOpenPackagedWasmCompanion('medications.db', undefined, new Set())).toBe(false);
    expect(shouldOpenPackagedWasmCompanion('ambulatory.db', undefined, new Set())).toBe(false);
  });

  it('allows an unsafe companion when it is explicitly allowlisted', () => {
    expect(
      shouldOpenPackagedWasmCompanion(
        'medications.db',
        421 * 1024 * 1024,
        new Set(['medications.db']),
      ),
    ).toBe(true);
  });

  it('allows small packaged companions below the WASM size cap', () => {
    expect(shouldOpenPackagedWasmCompanion('regulatory.db', 1_600_000)).toBe(true);
    expect(shouldOpenPackagedWasmCompanion('reference.db', 540_000)).toBe(true);
  });

  it('refuses an oversized companion even when it is not on the unsafe name list', () => {
    expect(shouldOpenPackagedWasmCompanion('regulatory.db', 40 * 1024 * 1024)).toBe(false);
  });

  it('does not reopen the Allmed pack inside the search worker', () => {
    expect(shouldOpenPackagedMedicationsInSearchWorker()).toBe(false);
  });
});
