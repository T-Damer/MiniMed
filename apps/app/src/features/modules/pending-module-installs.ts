import {
  type ContentModuleCatalog,
  type ContentModuleCatalogEntry,
  type ContentModuleDownloadTask,
  hasDownloadableModuleIndex,
} from '@localmed/contracts';
import type { DownloadQueue } from '@/features/downloads/download-queue';
import type { BrowserContentModuleRuntime } from '@/features/modules/browser-module-runtime';
import { isModuleReleased } from '@/features/modules/local-packaged-modules';

const STORAGE_KEY = 'minimed.pending-module-installs.v1';
const INSTALLED_MODULES_STORAGE_KEY = 'localmed.installed-modules.v1';

export function retireSupersededModuleDownloads(
  queue: Pick<DownloadQueue, 'list' | 'observe'>,
  moduleId: string,
  installedVersion: string,
): void {
  for (const task of queue.list()) {
    if (
      task.kind === 'module' &&
      task.id.startsWith(`module:${moduleId}@`) &&
      task.id !== `module:${moduleId}@${installedVersion}` &&
      ['failed', 'interrupted'].includes(task.state)
    ) {
      queue.observe(task, { state: 'cancelled', errorMessage: null }, {});
    }
  }
}

export interface PendingModuleInstall {
  readonly moduleId: string;
  readonly version: string;
  readonly includeSourceAssets: boolean;
  readonly queuedAt: string;
}

function installKey(moduleId: string, version: string): string {
  return `${moduleId}@${version}`;
}

let batchDepth = 0;
let batchBuffer: PendingModuleInstall[] | null = null;
let batchDirty = false;

/** Coalesces rapid localStorage reads/writes when queueing or cancelling hundreds of modules at once. */
export function batchPendingModuleInstalls<T>(fn: () => T): T {
  batchDepth += 1;
  try {
    return fn();
  } finally {
    batchDepth -= 1;
    if (batchDepth === 0) {
      const toWrite = batchDirty ? batchBuffer : null;
      batchBuffer = null;
      batchDirty = false;
      if (toWrite) writeQueue(toWrite);
    }
  }
}

function readQueue(): PendingModuleInstall[] {
  if (batchDepth > 0 && batchBuffer) return batchBuffer;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const parsed = value.filter((item): item is PendingModuleInstall => {
      return (
        typeof item === 'object' &&
        item !== null &&
        typeof item.moduleId === 'string' &&
        typeof item.version === 'string' &&
        typeof item.includeSourceAssets === 'boolean' &&
        typeof item.queuedAt === 'string'
      );
    });
    if (batchDepth > 0) batchBuffer = parsed;
    return parsed;
  } catch {
    return [];
  }
}

function writeQueue(queue: readonly PendingModuleInstall[]): void {
  if (batchDepth > 0) {
    batchBuffer = [...queue];
    batchDirty = true;
    return;
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
}

function isInstalledVersionActive(moduleId: string, version: string): boolean {
  try {
    const raw = window.localStorage.getItem(INSTALLED_MODULES_STORAGE_KEY);
    if (!raw) return false;
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || !('entries' in value)) return false;
    const entries = (value as { readonly entries?: unknown }).entries;
    if (!Array.isArray(entries)) return false;
    return entries.some((entry) => {
      if (typeof entry !== 'object' || entry === null) return false;
      const candidate = entry as {
        readonly moduleId?: unknown;
        readonly active?: { readonly version?: unknown };
      };
      return candidate.moduleId === moduleId && candidate.active?.version === version;
    });
  } catch {
    return false;
  }
}

export function enqueuePendingModuleInstall(
  moduleId: string,
  version: string,
  includeSourceAssets: boolean,
): void {
  const key = installKey(moduleId, version);
  const queue = readQueue().filter((item) => installKey(item.moduleId, item.version) !== key);
  queue.push({
    moduleId,
    version,
    includeSourceAssets,
    queuedAt: new Date().toISOString(),
  });
  writeQueue(queue);
}

export function dequeuePendingModuleInstall(moduleId: string, version: string): void {
  // The installer reports terminal states for success, failure and cancellation through the same
  // callback. Remove the durable queue entry only after the registry proves that this exact version
  // was activated. Failed/interrupted work then survives a reload and resumes from cached bytes.
  if (!isInstalledVersionActive(moduleId, version)) return;
  const key = installKey(moduleId, version);
  writeQueue(readQueue().filter((item) => installKey(item.moduleId, item.version) !== key));
}

export function discardPendingModuleInstall(moduleId: string, version: string): void {
  const key = installKey(moduleId, version);
  const current = readQueue();
  const next = current.filter((item) => installKey(item.moduleId, item.version) !== key);
  if (next.length !== current.length) writeQueue(next);
}

export function listPendingModuleInstalls(): readonly PendingModuleInstall[] {
  return readQueue();
}

function findCatalogModule(
  catalog: ContentModuleCatalog,
  pending: PendingModuleInstall,
): ContentModuleCatalogEntry | undefined {
  return catalog.modules.find(
    (module) => module.id === pending.moduleId && module.version === pending.version,
  );
}

export function recoverPendingModuleInstalls(
  runtime: Pick<BrowserContentModuleRuntime, 'listTasks' | 'install'>,
  catalog: ContentModuleCatalog,
  installedModuleIds: ReadonlySet<string>,
  /** Called with each install this recovery starts, so its result is not left unobserved. */
  onStarted?: (task: ContentModuleDownloadTask) => void,
  queue?: Pick<DownloadQueue, 'batch'>,
): void {
  const active = new Set(
    runtime
      .listTasks()
      .filter((task) => !['completed', 'failed', 'cancelled'].includes(task.state))
      .map((task) => installKey(task.moduleId, task.version)),
  );
  const recover = () =>
    batchPendingModuleInstalls(() => {
      for (const pending of listPendingModuleInstalls()) {
        if (
          installedModuleIds.has(pending.moduleId) &&
          isInstalledVersionActive(pending.moduleId, pending.version)
        ) {
          dequeuePendingModuleInstall(pending.moduleId, pending.version);
          continue;
        }
        const module = findCatalogModule(catalog, pending);
        if (!module) continue; // A later remote catalog can still supply this exact version.
        if (
          !hasDownloadableModuleIndex(module) ||
          (module.releaseState !== 'published' && module.releaseState !== 'preview')
        ) {
          discardPendingModuleInstall(pending.moduleId, pending.version);
          continue;
        }
        if (!isModuleReleased(module)) continue; // Keep an explicitly paused experimental download.
        if (active.has(installKey(pending.moduleId, pending.version))) continue;
        try {
          const task = runtime.install(module);
          onStarted?.(task);
        } catch (cause) {
          // One stale/unsupported job must not abort runtime construction or block the next job.
          discardPendingModuleInstall(pending.moduleId, pending.version);
          console.warn(
            'Pending module install was rejected by the current catalog/runtime.',
            cause,
          );
        }
      }
    });
  if (queue) queue.batch(recover);
  else recover();
}
