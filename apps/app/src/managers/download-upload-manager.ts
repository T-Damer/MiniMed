import type { ContentModuleCatalogEntry } from '@localmed/contracts';
import { prioritizeModuleDownloads } from '@/features/downloads/download-priority';
import type { BrowserContentModuleRuntime } from '@/features/modules/browser-module-runtime';
import {
  contentModuleNeedsInstall,
  mergePreinstalledModules,
} from '@/features/modules/local-packaged-modules';
import { estimateDownloadSize } from '@/features/modules/module-download-selection';
import {
  installPublishedCategoryModules,
  removeInstalledCategoryModules,
} from '@/features/modules/recommendation-category-operations';
import { confirmModal } from '@/managers/modal-manager';
import { ProgressBroadcaster, subscribeRouteView } from '@/managers/performance-manager';
import { uniqueBy } from '@/registry/helpers';

export type DownloadPriority = 'high' | 'normal';

export function confirmBatchDownload(
  modules: readonly ContentModuleCatalogEntry[],
  confirm: (message: string) => boolean = confirmModal,
  additionalBytes = 0,
): boolean {
  modules = uniqueBy(modules, (module) => module.id);
  if (modules.length < 2 && additionalBytes === 0) return true;
  const { bytes, incomplete } = estimateDownloadSize(modules);
  return confirm(
    `Скачать наборы (${modules.length})${additionalBytes ? ' и модель поиска' : ''}? ${incomplete ? 'От ' : ''}${((bytes + additionalBytes) / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ.`,
  );
}

export function prioritizeModule(moduleId: string): void {
  prioritizeModuleDownloads([moduleId]);
}

/** Per-runtime projection, shared by all route components and independent of byte progress. */
export class DownloadUploadManager {
  private readonly broadcaster = new ProgressBroadcaster();
  private currentTasks: ReturnType<BrowserContentModuleRuntime['listTasks']> | undefined;
  private installed: ReturnType<DownloadUploadManager['readInstalled']> | undefined;
  private readonly stop: (() => void)[] = [];
  private users = 0;

  public constructor(private readonly runtime: BrowserContentModuleRuntime) {}

  private readInstalled() {
    const catalog = this.runtime.getCatalog();
    const byId = new Map(
      mergePreinstalledModules(catalog, this.runtime.listInstalled()).map((module) => [
        module.moduleId,
        module,
      ]),
    );
    const isInstalled = (module: ContentModuleCatalogEntry): boolean =>
      !contentModuleNeedsInstall(module, byId.get(module.id));
    return {
      catalog,
      isInstalled,
      installedIds: new Set(catalog.modules.filter(isInstalled).map((module) => module.id)),
    };
  }

  public installedSnapshot() {
    this.installed ??= this.readInstalled();
    return this.installed;
  }

  public tasks() {
    this.currentTasks ??= this.runtime.listTasks();
    return this.currentTasks;
  }

  public subscribe(listener: () => void, owner?: string): () => void {
    if (this.users++ === 0) {
      this.installed = undefined;
      this.currentTasks = undefined;
      this.stop.push(
        this.runtime.subscribe(() => {
          this.currentTasks = undefined;
          this.broadcaster.request();
        }),
        this.runtime.subscribeInstalled(() => {
          this.installed = undefined;
          this.broadcaster.request();
        }),
        this.runtime.subscribeCatalog(() => {
          this.installed = undefined;
          this.broadcaster.request();
        }),
      );
    }
    const unsubscribe = subscribeRouteView(
      (sync) => this.broadcaster.subscribe(sync),
      listener,
      owner,
    );
    return () => {
      unsubscribe();
      if (--this.users === 0) {
        for (const stop of this.stop.splice(0)) stop();
        this.installed = undefined;
      }
    };
  }

  public installModule(
    module: ContentModuleCatalogEntry,
    options?: { priority?: DownloadPriority },
  ) {
    return this.runtime.install(module, options);
  }

  public resumePendingInstalls(): void {
    this.runtime.resumePendingInstalls();
  }

  public prioritizeModule(moduleId: string): void {
    this.runtime.prioritizeModule(moduleId);
  }

  public installModules(
    modules: readonly ContentModuleCatalogEntry[],
    installed: ReadonlySet<string>,
  ) {
    return installPublishedCategoryModules(this.runtime, modules, installed);
  }

  public removeModules(
    modules: readonly ContentModuleCatalogEntry[],
    installed: ReadonlySet<string>,
  ) {
    return removeInstalledCategoryModules(this.runtime, modules, installed);
  }
}

const managers = new WeakMap<BrowserContentModuleRuntime, DownloadUploadManager>();

export function getDownloadUploadManager(
  runtime: BrowserContentModuleRuntime,
): DownloadUploadManager {
  let manager = managers.get(runtime);
  if (!manager) {
    manager = new DownloadUploadManager(runtime);
    managers.set(runtime, manager);
  }
  return manager;
}
