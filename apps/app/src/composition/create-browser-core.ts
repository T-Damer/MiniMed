import { Capacitor } from '@capacitor/core';
import type { ContentModuleCatalogEntry, MedicalCore, MedicalDocument } from '@localmed/contracts';
import { createMedicalCore } from '@localmed/core';
import { toMedicalDocument } from '@localmed/core/mappers';
import { type MedicalStore, type MedicalStoreMount, MultiMedicalStore } from '@localmed/storage';
import { CapacitorMedicalStore, LocalMedDatabase } from '@localmed/storage-capacitor';
import {
  hasOpfsSahPoolApis,
  SQLITE_WASM_DESERIALIZE_MAX_BYTES,
  SqliteMedicalStore,
} from '@localmed/storage-sqlite';
import { routeAndroidModuleSearch } from '@/composition/android-module-search-router';
import { createAndroidWordCorrection } from '@/composition/android-word-correction';
import { readBoundedResponse } from '@/composition/bounded-response';
import { withCalmCoreErrors } from '@/composition/calm-core-errors';
import { ANDROID_CORE_DOWNLOAD } from '@/composition/core-download';
import { createRegisteredExternalMedicalCore } from '@/composition/external-medical-core';
import { CORE_OPFS_POOL } from '@/composition/opfs-pack-protocol';
import { loadPreparedDiscoveryNames } from '@/composition/prepared-name-index-loader';
import { withKeptListings } from '@/composition/store-listing-memo';
import { WorkerOpfsMedicalStore } from '@/composition/worker-opfs-medical-store';
import { getDownloadQueue } from '@/features/downloads/download-service';
import { comparisonDrugCodes } from '@/features/drug-comparison/comparison-atc-directory';
import {
  type InstalledMountProgress,
  loadInstalledModuleMount,
  loadInstalledModuleMounts,
} from '@/features/modules/browser-module-runtime';
import { timeInstallPhase } from '@/features/modules/install-timing';
import { downloadFileWithRetry, hasRetainedFileDownload } from '@/features/network/download-retry';
import { E5_QUERY_EMBEDDER } from '@/features/semantic/e5-query-embedder';

interface PackBuildReport {
  readonly outputChecksum: string;
}

interface CompanionStores {
  mkbStore?: MedicalStore;
  medicationsStore?: MedicalStore;
  ambulatoryStore?: MedicalStore;
  regulatoryStore?: MedicalStore;
  referenceStore?: MedicalStore;
}

// e5-small query vectors against the КР modules' passage vectors (ADR 0008); lexical without it.
const QUERY_EMBEDDER = E5_QUERY_EMBEDDER;
const ANDROID_WORD_CORRECTION =
  Capacitor.getPlatform() === 'android' ? createAndroidWordCorrection() : undefined;

const PACK_DATABASE_NAME = 'core.db';
const MKB_DATABASE_NAME = 'mkb.db';
const MEDICATIONS_DATABASE_NAME = 'medications.db';
const AMBULATORY_DATABASE_NAME = 'ambulatory.db';
const REGULATORY_DATABASE_NAME = 'regulatory.db';
const REFERENCE_DATABASE_NAME = 'reference.db';
const PACK_ASSET_PATH = `public/content/${PACK_DATABASE_NAME}`;
const ANDROID_PACK_ASSET_PATH = 'minimed-search/core.db.gzip';
const BUILT_IN_REGULATORY_MODULE_ID = 'minimed.regulatory.pediatrics.ru';
// Must match the catalog id of the downloadable module built from the same source content
// (minimed.reference.pediatrics.ru in catalog.preview.json) — otherwise this guard fails to skip the
// built-in reference.db companion once that module is installed, and both mounts report the same
// content-pack ID, tripping MultiMedicalStore's "Duplicate active content-pack ID" validation.
const BUILT_IN_REFERENCE_MODULE_ID = 'minimed.reference.pediatrics.ru';
const BUILT_IN_AMBULATORY_MODULE_ID = 'minimed.ambulatory.v1';
const BUILT_IN_MKB_MODULE_ID = 'minimed.mkb.ru';
const CONTENT_FETCH_TIMEOUT_MS = 15_000;
const CONTENT_OPEN_TIMEOUT_MS = 15_000;
const OPFS_PACK_FETCH_TIMEOUT_MS = 180_000;

export { ANDROID_CORE_DOWNLOAD };

const SQLITE_HEADER = new TextEncoder().encode('SQLite format 3\u0000');
// sqlite-wasm deserializes the whole file into the WASM heap. Local-dev companions such as
// mkb.db (~1.4 GB) and medications.db (~420 MB) cannot fit; opening them yields SQLITE_NOMEM.
const WASM_UNSAFE_COMPANION_DATABASES: ReadonlySet<string> = new Set([
  MKB_DATABASE_NAME,
  MEDICATIONS_DATABASE_NAME,
  AMBULATORY_DATABASE_NAME,
]);
const WASM_PACKAGED_COMPANION_MAX_BYTES = SQLITE_WASM_DESERIALIZE_MAX_BYTES;

function isFloatingWindowRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('minimed-floating')
  );
}

export function getPackagedContentBaseUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_CONTENT_BASE_URL?.trim();
  return new URL(configuredBaseUrl || import.meta.env.BASE_URL, window.location.href).href;
}

export function hasSqliteHeader(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= SQLITE_HEADER.byteLength &&
    SQLITE_HEADER.every((byte, index) => bytes[index] === byte)
  );
}

async function withTimeout<T>(task: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out.`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchContent(url: URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONTENT_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') {
      throw new Error(`Unable to load ${url.pathname}: request timed out.`);
    }
    throw cause;
  } finally {
    clearTimeout(timer);
  }
}

// The report names the bundled core and changes only with a new app build, so one read per page
// serves every core reconnect; a module install used to fetch it again on the critical path.
const packReports = new Map<string, Promise<PackBuildReport>>();

function readPackReport(contentBaseUrl = getPackagedContentBaseUrl()): Promise<PackBuildReport> {
  let report = packReports.get(contentBaseUrl);
  if (!report) {
    report = fetchPackReport(contentBaseUrl);
    packReports.set(contentBaseUrl, report);
    // Callers still receive the failure; only the cache entry is dropped so a retry refetches.
    report.catch(() => packReports.delete(contentBaseUrl));
  }
  return report;
}

async function fetchPackReport(contentBaseUrl: string): Promise<PackBuildReport> {
  const response = await fetchContent(new URL('content/core-report.json', contentBaseUrl));
  if (!response.ok) {
    throw new Error(`Unable to load content-pack report (${response.status}).`);
  }
  const value: unknown = await response.json();
  if (
    typeof value !== 'object' ||
    value === null ||
    !('outputChecksum' in value) ||
    typeof value.outputChecksum !== 'string' ||
    !/^sha256:[a-f0-9]{64}$/u.test(value.outputChecksum)
  ) {
    throw new Error('Content-pack report does not contain outputChecksum.');
  }
  return { outputChecksum: value.outputChecksum };
}

export interface CoreDownloadUi {
  readonly onModuleProgress?: (progress: InstalledMountProgress) => void;
  readonly requestDownload: (resuming?: boolean) => Promise<void>;
  readonly onProgress: (progress: {
    readonly loaded: number;
    readonly total: number;
    readonly phase?: 'downloading' | 'verifying' | 'installing';
  }) => void;
  readonly onWaitingForOtherTab?: (waiting: boolean) => void;
}

export async function createNativeStore(
  downloadUi?: CoreDownloadUi,
): Promise<CapacitorMedicalStore> {
  const checksum =
    Capacitor.getPlatform() === 'android'
      ? ANDROID_CORE_DOWNLOAD.checksum
      : (await readPackReport()).outputChecksum;
  if (Capacitor.getPlatform() === 'android' && downloadUi) {
    const options = { expectedSha256: checksum };
    const { installed, bundled } = await LocalMedDatabase.hasCorePack(options);
    if (!installed && !bundled) {
      // The retained partial download is keyed by the transfer's identity: raw and gzip bytes of
      // the same core must never resume each other's file.
      const transfer = {
        url: ANDROID_CORE_DOWNLOAD.url,
        cacheKey: ANDROID_CORE_DOWNLOAD.transferSha256,
        expectedBytes: ANDROID_CORE_DOWNLOAD.transferSizeBytes,
      };
      await downloadUi.requestDownload(await hasRetainedFileDownload(transfer));
      return getDownloadQueue().run(
        { id: `core:${checksum}`, kind: 'core', title: 'Основная база MiniMed' },
        async (context) => {
          const listener = await LocalMedDatabase.addListener('coreDownloadProgress', (event) => {
            context.progress(event.loaded, event.total > 0 ? event.total : null);
            if (event.phase) context.phase(event.phase, false);
            downloadUi.onProgress(event);
          });
          try {
            await downloadFileWithRetry(
              {
                ...transfer,
                jobId: context.id,
                signal: context.signal,
                onProgress: ({ downloadedBytes, totalBytes }) =>
                  downloadUi.onProgress({
                    loaded: downloadedBytes,
                    total: totalBytes ?? 0,
                    phase: 'downloading',
                  }),
              },
              async (file) => {
                context.phase('verifying', false);
                downloadUi.onProgress({
                  loaded: file.sizeBytes,
                  total: file.sizeBytes,
                  phase: 'verifying',
                });
                await LocalMedDatabase.installDownloadedCore({
                  ...options,
                  id: file.id,
                  compression: ANDROID_CORE_DOWNLOAD.compression,
                });
              },
            );
            context.phase('verifying', false);
            return await openNativeStore(checksum);
          } finally {
            await listener.remove();
          }
        },
        { retry: () => window.location.reload() },
      );
    }
  }
  return openNativeStore(checksum);
}

async function openNativeStore(checksum: string): Promise<CapacitorMedicalStore> {
  const store = new CapacitorMedicalStore({
    assetPath: Capacitor.getPlatform() === 'android' ? ANDROID_PACK_ASSET_PATH : PACK_ASSET_PATH,
    databaseName: PACK_DATABASE_NAME,
    expectedSha256: checksum,
  });
  try {
    // The native bridge has no cancellation API. A Promise.race timeout orphaned its open and
    // allowed the fallback to start while SQLite still owned the core. Await settlement instead.
    await store.initialize();
    const queue = getDownloadQueue();
    if (queue.get(`core:${checksum}`)?.state === 'interrupted') {
      queue.observe(
        { id: `core:${checksum}`, kind: 'core', title: 'Основная база MiniMed' },
        { state: 'completed', errorMessage: null },
        {},
      );
    }
    return store;
  } catch (cause) {
    await store.close();
    throw cause;
  }
}

export function parseUnsafeWasmCompanionAllowlist(
  raw = String(
    (import.meta.env as { readonly VITE_OPEN_UNSAFE_WASM_COMPANIONS?: string })
      .VITE_OPEN_UNSAFE_WASM_COMPANIONS ?? '',
  ),
): ReadonlySet<string> {
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
  );
}

export function shouldOpenPackagedWasmCompanion(
  databaseName: string,
  byteLength?: number,
  allowlist: ReadonlySet<string> = parseUnsafeWasmCompanionAllowlist(),
): boolean {
  if (allowlist.has(databaseName)) return true;
  if (WASM_UNSAFE_COMPANION_DATABASES.has(databaseName)) return false;
  if (byteLength !== undefined && byteLength > WASM_PACKAGED_COMPANION_MAX_BYTES) return false;
  return true;
}

async function createPackagedWasmStore(
  contentBaseUrl: string,
  databaseName = PACK_DATABASE_NAME,
): Promise<SqliteMedicalStore> {
  const response = await fetchContent(new URL(`content/${databaseName}`, contentBaseUrl));
  if (!response.ok) {
    throw new Error(`Unable to load compiled content pack (${response.status}).`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!hasSqliteHeader(bytes)) {
    throw new Error(`Unable to load compiled content pack (${databaseName} is not SQLite).`);
  }
  if (
    databaseName !== PACK_DATABASE_NAME &&
    !shouldOpenPackagedWasmCompanion(databaseName, bytes.byteLength)
  ) {
    throw new Error(
      `Skipping ${databaseName}: too large to deserialize into SQLite WASM (${bytes.byteLength} bytes).`,
    );
  }
  return withTimeout(
    SqliteMedicalStore.createFromBytes(bytes),
    CONTENT_OPEN_TIMEOUT_MS,
    `Opening ${databaseName}`,
  );
}

async function packagedContentLength(url: URL): Promise<number | undefined> {
  try {
    const response = await fetchContent(url, { method: 'HEAD' });
    if (!response.ok) return undefined;
    const header = response.headers.get('Content-Length');
    if (header === null) return undefined;
    const value = Number(header);
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

async function openRequiredCoreFromOpfs(
  url: string,
  databaseName = PACK_DATABASE_NAME,
  downloadUi?: CoreDownloadUi,
  onWaitingForOtherTab?: (waiting: boolean) => void,
): Promise<WorkerOpfsMedicalStore> {
  if (!downloadUi)
    return WorkerOpfsMedicalStore.open(
      {
        url,
        databaseName,
        fetchTimeoutMs: OPFS_PACK_FETCH_TIMEOUT_MS,
        poolName: CORE_OPFS_POOL,
      },
      undefined,
      onWaitingForOtherTab,
    );
  const descriptor = {
    id: `core:web:${databaseName}`,
    kind: 'core' as const,
    title: 'Основная база MiniMed',
  };
  let downloading = false;
  try {
    const store = await WorkerOpfsMedicalStore.open(
      {
        url,
        databaseName,
        fetchTimeoutMs: OPFS_PACK_FETCH_TIMEOUT_MS,
        poolName: CORE_OPFS_POOL,
      },
      downloadUi
        ? {
            requestDownload: async () => {
              await downloadUi.requestDownload();
              downloading = true;
              getDownloadQueue().observe(
                descriptor,
                { state: 'downloading', downloadedBytes: 0, totalBytes: null, errorMessage: null },
                {},
              );
            },
            onProgress: ({ loaded, total, phase }) => {
              downloadUi.onProgress({ loaded, total, phase: phase ?? 'downloading' });
              getDownloadQueue().observe(
                descriptor,
                {
                  state: phase === 'installing' ? 'installing' : 'downloading',
                  downloadedBytes: loaded,
                  totalBytes: total > 0 ? total : null,
                  errorMessage: null,
                },
                {},
              );
            },
          }
        : undefined,
      onWaitingForOtherTab,
    );
    if (downloading)
      getDownloadQueue().observe(descriptor, { state: 'completed', errorMessage: null }, {});
    return store;
  } catch (cause) {
    if (downloading)
      getDownloadQueue().observe(
        descriptor,
        { state: 'failed', errorMessage: 'Не удалось установить основную базу.' },
        {},
      );
    throw cause;
  }
}

export async function createRequiredWebCoreStore(
  contentBaseUrl: string,
  databaseUrl?: string,
  cacheName = PACK_DATABASE_NAME,
  downloadUi?: CoreDownloadUi,
  onWaitingForOtherTab?: (waiting: boolean) => void,
): Promise<MedicalStore> {
  const url = new URL(databaseUrl ?? `content/${PACK_DATABASE_NAME}`, contentBaseUrl);
  if (downloadUi)
    return openRequiredCoreFromOpfs(url.href, cacheName, downloadUi, onWaitingForOtherTab);
  const contentLength = await packagedContentLength(url);
  if (
    contentLength === undefined ||
    contentLength === 0 ||
    contentLength > SQLITE_WASM_DESERIALIZE_MAX_BYTES
  ) {
    return await openRequiredCoreFromOpfs(url.href, cacheName, undefined, onWaitingForOtherTab);
  }
  const response = await fetchContent(url);
  if (!response.ok) {
    throw new Error(`Unable to load compiled content pack (${response.status}).`);
  }
  const bytes = await readBoundedResponse(response, SQLITE_WASM_DESERIALIZE_MAX_BYTES);
  if (!bytes) {
    // A server may under-report HEAD. Cancel the bounded read and stream the original resource
    // in its worker instead of retaining a whole-core ArrayBuffer plus a copied Blob.
    return await openRequiredCoreFromOpfs(url.href, cacheName, undefined, onWaitingForOtherTab);
  }
  if (!hasSqliteHeader(bytes)) {
    throw new Error(`Unable to load compiled content pack (${PACK_DATABASE_NAME} is not SQLite).`);
  }
  return await withTimeout(
    SqliteMedicalStore.createFromBytes(bytes),
    CONTENT_OPEN_TIMEOUT_MS,
    `Opening ${PACK_DATABASE_NAME}`,
  );
}

export function builtInCompanionMounts(
  companions: CompanionStores,
  installedModuleIds: ReadonlySet<string>,
): readonly MedicalStoreMount[] {
  const mounts: MedicalStoreMount[] = [];
  if (companions.mkbStore && !installedModuleIds.has(BUILT_IN_MKB_MODULE_ID)) {
    mounts.push({
      moduleId: BUILT_IN_MKB_MODULE_ID,
      store: companions.mkbStore,
      required: true,
      enabled: true,
      searchWeight: 1.05,
    });
  }
  if (companions.medicationsStore) {
    mounts.push({
      moduleId: 'minimed.medications.ru',
      store: companions.medicationsStore,
      required: false,
      enabled: true,
      searchWeight: 1.15,
    });
  }
  if (companions.ambulatoryStore && !installedModuleIds.has(BUILT_IN_AMBULATORY_MODULE_ID)) {
    mounts.push({
      moduleId: BUILT_IN_AMBULATORY_MODULE_ID,
      store: companions.ambulatoryStore,
      required: true,
      enabled: true,
      searchWeight: 1.05,
    });
  }
  if (companions.regulatoryStore && !installedModuleIds.has(BUILT_IN_REGULATORY_MODULE_ID)) {
    mounts.push({
      moduleId: BUILT_IN_REGULATORY_MODULE_ID,
      store: companions.regulatoryStore,
      required: true,
      enabled: true,
      searchWeight: 1.12,
    });
  }
  if (companions.referenceStore && !installedModuleIds.has(BUILT_IN_REFERENCE_MODULE_ID)) {
    mounts.push({
      moduleId: BUILT_IN_REFERENCE_MODULE_ID,
      store: companions.referenceStore,
      required: true,
      enabled: true,
      searchWeight: 1.08,
    });
  }
  return mounts;
}

/**
 * Starts opening the installed modules. Called before the core database is opened, so the two run
 * side by side: with every module installed the modules are most of the start, and they waited
 * for the core and the companion packs first.
 */
function startInstalledModuleMounts(
  onProgress?: CoreDownloadUi['onModuleProgress'],
): Promise<readonly MedicalStoreMount[]> {
  return timeInstallPhase('core-mount-modules', () => loadInstalledModuleMounts(onProgress)).catch(
    (cause: unknown): readonly MedicalStoreMount[] => {
      console.warn(
        'Downloaded content modules could not be opened; using the built-in base.',
        cause,
      );
      return [];
    },
  );
}

/** A core that failed to open leaves its module stores behind: close them. */
function closeModuleMounts(mounts: Promise<readonly MedicalStoreMount[]>): void {
  void mounts.then((opened) => {
    for (const mount of opened) {
      mount.store.close().catch((cause: unknown) => {
        console.warn(`Unable to close content module ${mount.moduleId}.`, cause);
      });
    }
  });
}

async function withInstalledModules(
  coreStore: MedicalStore,
  companions: CompanionStores,
  mounts: Promise<readonly MedicalStoreMount[]>,
  acceptsSeed = false,
): Promise<MedicalStore> {
  const installedModules = await mounts;

  const installedModuleIds = new Set(installedModules.map((module) => module.moduleId));
  const builtInMounts: MedicalStoreMount[] = [
    {
      moduleId: 'minimed.core.ru',
      store: coreStore,
      required: true,
      enabled: true,
      searchWeight: 1.1,
      acceptsSeed,
    },
    ...builtInCompanionMounts(companions, installedModuleIds),
  ];
  return new MultiMedicalStore(
    [...builtInMounts, ...installedModules],
    Capacitor.getPlatform() === 'android' ? routeAndroidModuleSearch : undefined,
  );
}

export function shouldOpenPackagedMedicationsInSearchWorker(): boolean {
  return false;
}

async function createOptionalPackagedStore(
  contentBaseUrl: string,
  databaseName: string,
): Promise<MedicalStore | undefined> {
  try {
    return await createPackagedWasmStore(contentBaseUrl, databaseName);
  } catch (cause) {
    console.warn(`Optional packaged content ${databaseName} is unavailable.`, cause);
    return undefined;
  }
}

async function createOptionalOpfsStore(
  contentBaseUrl: string,
  databaseName: string,
): Promise<MedicalStore | undefined> {
  try {
    const url = new URL(`content/${databaseName}`, contentBaseUrl).href;
    const options = {
      url,
      databaseName,
      fetchTimeoutMs: OPFS_PACK_FETCH_TIMEOUT_MS,
      poolName: 'minimed-sah-pack',
    };
    // Keep the ~421 MB Allmed pack off the main-thread sqlite-wasm singleton. A dedicated
    // worker has its own WASM heap; SQLITE_NOMEM there skips this companion instead of
    // failing core boot.
    if (typeof Worker !== 'undefined') {
      return await WorkerOpfsMedicalStore.open(options);
    }
    if (hasOpfsSahPoolApis()) {
      const store = await SqliteMedicalStore.createFromOpfsUrl(url, databaseName, {
        fetchTimeoutMs: OPFS_PACK_FETCH_TIMEOUT_MS,
      });
      await withTimeout(store.initialize(), OPFS_PACK_FETCH_TIMEOUT_MS, `Opening ${databaseName}`);
      return store;
    }
    throw new Error('OPFS SAH APIs and Web Workers are unavailable.');
  } catch (cause) {
    console.warn(`Optional OPFS content ${databaseName} is unavailable.`, cause);
    return undefined;
  }
}

async function createPackagedCompanionStores(
  contentBaseUrl: string,
  options: { readonly includeMedications?: boolean } = {},
): Promise<CompanionStores> {
  const companions: CompanionStores = {};
  const allowlist = parseUnsafeWasmCompanionAllowlist();
  const includeMedications = options.includeMedications ?? true;
  // Small companions deserialize into the WASM heap. The Allmed medications pack (~420 MB) is opened
  // through OPFS so it is not copied into memory. mkb/ambulatory stay skipped unless allowlisted.
  const wasmCompanions = [
    ['regulatoryStore', REGULATORY_DATABASE_NAME],
    ['referenceStore', REFERENCE_DATABASE_NAME],
    ...(allowlist.has(MKB_DATABASE_NAME) ? ([['mkbStore', MKB_DATABASE_NAME]] as const) : []),
    ...(allowlist.has(AMBULATORY_DATABASE_NAME)
      ? ([['ambulatoryStore', AMBULATORY_DATABASE_NAME]] as const)
      : []),
    ...(allowlist.has(MEDICATIONS_DATABASE_NAME)
      ? ([['medicationsStore', MEDICATIONS_DATABASE_NAME]] as const)
      : []),
  ] as const;
  for (const [key, databaseName] of wasmCompanions) {
    if (!shouldOpenPackagedWasmCompanion(databaseName, undefined, allowlist)) continue;
    const store = await createOptionalPackagedStore(contentBaseUrl, databaseName);
    if (store) {
      companions[key] = store;
    }
  }
  if (includeMedications && !companions.medicationsStore) {
    const medicationsStore = await createOptionalOpfsStore(
      contentBaseUrl,
      MEDICATIONS_DATABASE_NAME,
    );
    if (medicationsStore) companions.medicationsStore = medicationsStore;
  }
  return companions;
}

/**
 * The search core of the page. Every failed result of a storage fault reads as one calm message
 * (`withCalmCoreErrors`), so no screen can show the storage engine's own words.
 */
export async function createBrowserCore(
  downloadUi?: CoreDownloadUi,
  onDiscoveryReady?: () => void,
) {
  return withCalmCoreErrors(await openBrowserCore(downloadUi, onDiscoveryReady));
}

/** Reads one indexed document before the installed-set core is ready. The lease can be shared. */
export async function readInstalledModuleDocument(
  module: ContentModuleCatalogEntry,
  documentId: string,
  headerOnly = false,
  projection?: 'medication-catalog',
): Promise<MedicalDocument | undefined> {
  return withInstalledReaderCore(module, async (core, store) => {
    let document: MedicalDocument;
    if (headerOnly) {
      const initialized = await core.initialize();
      if (!initialized.ok) return undefined;
      const record = await store.getDocument(documentId, projection);
      if (!record) return undefined;
      document = toMedicalDocument(record, []);
    } else {
      const result = await core.getDocument(documentId);
      if (!result.ok) return undefined;
      document = result.value;
    }
    return module.documents.some(
      (entry) =>
        entry.documentId === document.id &&
        entry.documentVersionId === document.versionId &&
        entry.sourceChecksum === document.sourceChecksum,
    )
      ? document
      : undefined;
  });
}

export async function withInstalledReaderCore<T>(
  module: ContentModuleCatalogEntry,
  read: (core: MedicalCore, store: MedicalStore) => Promise<T>,
): Promise<T | undefined> {
  const mount = await loadInstalledModuleMount(module);
  if (!mount) return undefined;
  const core = createMedicalCore({ store: mount.store });
  try {
    return await read(core, mount.store);
  } finally {
    void core.close().catch((error: unknown) => {
      console.warn('Unable to close an installed reader lease.', error);
    });
  }
}

async function openBrowserCore(downloadUi?: CoreDownloadUi, onDiscoveryReady?: () => void) {
  try {
    const externalCore = await createRegisteredExternalMedicalCore();
    if (externalCore) return externalCore;
  } catch (error) {
    console.warn('External MedicalCore unavailable; falling back to MiniMed storage.', error);
  }

  const nativePlatform = Capacitor.getPlatform();
  const platform =
    nativePlatform === 'android' || nativePlatform === 'ios' ? nativePlatform : 'web';

  const startWithBase = onDiscoveryReady !== undefined;
  let fallbackCoreUrl: string | undefined;
  if (platform === 'android' || platform === 'ios') {
    const contentBaseUrl = getPackagedContentBaseUrl();
    const prepared = startWithBase
      ? (platform === 'android'
          ? Promise.resolve(ANDROID_CORE_DOWNLOAD.checksum)
          : readPackReport(contentBaseUrl).then((report) => report.outputChecksum)
        )
          .then((checksum) =>
            loadPreparedDiscoveryNames(contentBaseUrl, checksum, platform === 'android'),
          )
          .catch((cause: unknown) => {
            console.warn('Unable to read the discovery name index edition.', cause);
            return undefined;
          })
      : undefined;
    let nativeStore: CapacitorMedicalStore | undefined;
    const mounts = startWithBase
      ? undefined
      : startInstalledModuleMounts(downloadUi?.onModuleProgress);
    try {
      // The same core database across rebuilds: its listings are read over the bridge once.
      nativeStore = withKeptListings(
        await createNativeStore(downloadUi),
        `native-core:${nativePlatform === 'android' ? ANDROID_CORE_DOWNLOAD.checksum : 'packaged'}`,
      );
      const store = mounts
        ? await withInstalledModules(
            nativeStore,
            await createPackagedCompanionStores(getPackagedContentBaseUrl(), {
              includeMedications: false,
            }),
            mounts,
          )
        : nativeStore;
      const core = createMedicalCore({
        store,
        platform,
        embedder: QUERY_EMBEDDER,
        drugCodes: comparisonDrugCodes,
        ...(ANDROID_WORD_CORRECTION ? { wordCorrectionAccelerator: ANDROID_WORD_CORRECTION } : {}),
        // Search must reuse the native bridge and its installed packs, not open a second WASM core.
        searchExecution: 'direct-only',
        discoveryOnly: startWithBase,
        ...(prepared ? { loadPreparedNameIndex: () => prepared } : {}),
      });
      onDiscoveryReady?.();
      return core;
    } catch (error) {
      if (mounts) closeModuleMounts(mounts);
      await nativeStore?.close();
      // A corrupt edition is not a backend capability failure. Never bypass native validation
      // by opening the same damaged bytes in WASM.
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'NATIVE_PACK_VALIDATION_FAILED'
      )
        throw error;
      if (platform === 'android') {
        const local = await LocalMedDatabase.hasCorePack({
          expectedSha256: ANDROID_CORE_DOWNLOAD.checksum,
        });
        if (!local.installed || !local.databasePath) throw error;
        // Keep the existing WASM fallback on Android builds whose system SQLite lacks FTS5.
        // Serve the verified app-private file locally, without another network download.
        fallbackCoreUrl = Capacitor.convertFileSrc(local.databasePath);
      }
      console.warn('Native SQLite unavailable; falling back to the packaged WASM database.', error);
    }
  }

  const mounts = startWithBase
    ? undefined
    : startInstalledModuleMounts(downloadUi?.onModuleProgress);
  try {
    const contentBaseUrl = getPackagedContentBaseUrl();
    const report = await readPackReport(contentBaseUrl);
    const coreStore = await createRequiredWebCoreStore(
      contentBaseUrl,
      fallbackCoreUrl,
      `core.${(fallbackCoreUrl ? ANDROID_CORE_DOWNLOAD.checksum : report.outputChecksum).slice(7)}.db`,
      fallbackCoreUrl || isFloatingWindowRuntime() ? undefined : downloadUi,
      downloadUi?.onWaitingForOtherTab,
    );
    // Download approval may never be given. Decode names only once the core can answer.
    const prepared = startWithBase
      ? loadPreparedDiscoveryNames(
          contentBaseUrl,
          fallbackCoreUrl ? ANDROID_CORE_DOWNLOAD.checksum : report.outputChecksum,
          platform === 'android',
        )
      : undefined;
    const companions = mounts
      ? await createPackagedCompanionStores(contentBaseUrl, { includeMedications: false })
      : undefined;
    const store =
      mounts && companions ? await withInstalledModules(coreStore, companions, mounts) : coreStore;
    const core = createMedicalCore({
      store,
      platform,
      embedder: QUERY_EMBEDDER,
      drugCodes: comparisonDrugCodes,
      ...(ANDROID_WORD_CORRECTION ? { wordCorrectionAccelerator: ANDROID_WORD_CORRECTION } : {}),
      // SQL already runs in the OPFS owner worker. A second search core would reopen its
      // exclusive pool and wait on the live owner's lock.
      discoveryOnly: startWithBase,
      ...(prepared ? { loadPreparedNameIndex: () => prepared } : {}),
      searchExecution:
        startWithBase || coreStore instanceof WorkerOpfsMedicalStore || companions?.medicationsStore
          ? 'direct-only'
          : undefined,
    });
    onDiscoveryReady?.();
    return core;
  } catch (error) {
    if (mounts) closeModuleMounts(mounts);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Не удалось открыть основную базу MiniMed: ${message}`, { cause: error });
  }
}

export async function createBrowserWorkerCore(contentBaseUrl: string) {
  const mounts = startInstalledModuleMounts();
  try {
    const report = await readPackReport(contentBaseUrl);
    const coreStore = await createRequiredWebCoreStore(
      contentBaseUrl,
      undefined,
      `core.${report.outputChecksum.slice(7)}.db`,
    );
    const companions = await createPackagedCompanionStores(contentBaseUrl, {
      includeMedications: shouldOpenPackagedMedicationsInSearchWorker(),
    });
    const store = await withInstalledModules(coreStore, companions, mounts);
    return createMedicalCore({
      store,
      platform: 'web',
      embedder: QUERY_EMBEDDER,
      drugCodes: comparisonDrugCodes,
    });
  } catch (error) {
    closeModuleMounts(mounts);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Не удалось открыть основную базу MiniMed: ${message}`, { cause: error });
  }
}
