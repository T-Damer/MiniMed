import type {
  ContentModuleCatalog,
  ContentModuleCatalogEntry,
  ContentModuleDownloadTask,
} from '@localmed/contracts';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
} from 'solid-js';
import { toast } from 'solid-sonner';
import { useDownloadsPause } from '@/features/downloads/use-downloads-pause';
import type { BrowserContentModuleRuntime } from '@/features/modules/browser-module-runtime';
import { loadModuleCatalog } from '@/features/modules/module-catalog-state';
import { getContentModuleRuntime } from '@/features/modules/module-runtime-service';
import { confirmBatchDownload, getDownloadUploadManager } from '@/systems/download-system';
import { currentViewRoute } from '@/systems/performance-system';

const FINISHED_TASK_STATES = new Set<ContentModuleDownloadTask['state']>([
  'completed',
  'failed',
  'cancelled',
]);

/** The module runtime as a view: what is installed and what the download queue is doing. */
export interface ModuleInstallerSnapshot {
  readonly catalog: ContentModuleCatalog;
  /** Installed at the catalog's version and source set. */
  readonly isInstalled: (module: ContentModuleCatalogEntry) => boolean;
  /** Ids of the catalog modules that are installed. */
  readonly installedIds: ReadonlySet<string>;
  /** Download tasks of the module runtime, finished ones included. */
  readonly tasks: readonly ContentModuleDownloadTask[];
  /** The module downloads are held by «Пауза»: queued and running tasks wait for «Продолжить». */
  readonly paused: boolean;
}

export interface ModuleInstaller {
  /** Undefined until the release catalog and the module runtime are loaded. */
  readonly snapshot: Accessor<ModuleInstallerSnapshot | undefined>;
  /** The catalog could not be loaded. */
  readonly failed: Accessor<boolean>;
  /** The last start ended with an error. */
  readonly problem: Accessor<boolean>;
  /** Packages are being queued by {@link ModuleInstaller.start}. */
  readonly starting: Accessor<boolean>;
  /** Queues the packages not yet installed or queued; resolves when they are all done. */
  readonly start: (
    modules: readonly ContentModuleCatalogEntry[],
    options?: { readonly confirmed?: boolean },
  ) => Promise<void>;
  /** Packages are being removed by {@link ModuleInstaller.remove}. */
  readonly removing: Accessor<boolean>;
  /**
   * Removes the installed packages from the device and reconnects the search core (it may hold a
   * removed module's OPFS pool open). Resolves true when they are gone.
   */
  readonly remove: (modules: readonly ContentModuleCatalogEntry[]) => Promise<boolean>;
}

/**
 * Queues packages through the module runtime the knowledge base uses, so every download shows in
 * the shared queue. The full catalog (~10 MB) loads here on mount, never at start-up. Shared by the
 * drug download and the section download.
 */
export function useModuleInstaller(
  onContentChanged: () => Promise<void>,
  failureMessage = 'Не удалось скачать пакеты.',
  /** The catalog loads once this becomes true (default: on mount). */
  enabled: Accessor<boolean> = () => true,
): ModuleInstaller {
  const [runtime, setRuntime] = createSignal<BrowserContentModuleRuntime>();
  const [failed, setFailed] = createSignal(false);
  const [revision, setRevision] = createSignal(0);
  const [tasks, setTasks] = createSignal<readonly ContentModuleDownloadTask[]>([]);
  const [starting, setStarting] = createSignal(0);
  const [problem, setProblem] = createSignal(false);
  const [removing, setRemoving] = createSignal(0);
  const pause = useDownloadsPause();

  const owner = currentViewRoute();
  let loading = false;
  let disposed = false;
  let unsubscribe: (() => void) | undefined;
  onCleanup(() => {
    disposed = true;
    unsubscribe?.();
  });
  onMount(() => {
    createEffect(() => {
      if (!enabled() || loading) return;
      loading = true;
      loadModuleCatalog()
        .then((catalog) => {
          if (disposed) return;
          const current = getContentModuleRuntime(catalog);
          const manager = getDownloadUploadManager(current);
          const sync = () => {
            setRuntime(current);
            setTasks(manager.tasks());
            setRevision((value) => value + 1);
          };
          unsubscribe = manager.subscribe(sync, owner);
          if (currentViewRoute() === owner) sync();
        })
        .catch((cause: unknown) => {
          console.warn('Каталог пакетов не загрузился.', cause);
          if (!disposed) setFailed(true);
        });
    });
  });

  const manager = createMemo(() => {
    const active = runtime();
    return active ? getDownloadUploadManager(active) : undefined;
  });
  const installed = createMemo(() => {
    revision();
    return manager()?.installedSnapshot();
  });
  const catalog = createMemo(() => installed()?.catalog);
  // Getters track individual fields: a catalog-only consumer never reacts to task or registry
  // updates. The projection itself stays stable until its runtime changes.
  const snapshot = createMemo<ModuleInstallerSnapshot | undefined>(() => {
    const active = manager();
    if (!active) return undefined;
    return {
      get catalog() {
        // The manager and its installed snapshot are initialized together.
        return catalog() ?? active.installedSnapshot().catalog;
      },
      get isInstalled() {
        return installed()?.isInstalled ?? (() => false);
      },
      get installedIds() {
        return installed()?.installedIds ?? new Set<string>();
      },
      get tasks() {
        return tasks();
      },
      get paused() {
        return pause.paused();
      },
    };
  });

  const start = async (
    modules: readonly ContentModuleCatalogEntry[],
    options?: { readonly confirmed?: boolean },
  ): Promise<void> => {
    const value = snapshot();
    const active = manager();
    if (!value || !active) return;
    const queued = new Set(
      active
        .tasks()
        .filter((task) => !FINISHED_TASK_STATES.has(task.state))
        .map((task) => task.moduleId),
    );
    const wanted = modules.filter((module) => !queued.has(module.id) && !value.isInstalled(module));
    if (wanted.length === 0 || (!options?.confirmed && !confirmBatchDownload(wanted))) return;
    setProblem(false);
    setStarting((count) => count + 1);
    try {
      const result = await active.installModules(wanted, value.installedIds);
      if (result.errorMessage) {
        setProblem(true);
        toast.error(result.errorMessage);
      }
      if (result.changed) await onContentChanged();
    } catch (cause) {
      setProblem(true);
      toast.error(cause instanceof Error ? cause.message : failureMessage);
    } finally {
      setStarting((count) => count - 1);
    }
  };

  const remove = async (modules: readonly ContentModuleCatalogEntry[]): Promise<boolean> => {
    const value = snapshot();
    const active = manager();
    if (!value || !active) return false;
    setRemoving((count) => count + 1);
    try {
      await active.removeModules(modules, value.installedIds);
      // Reflect the registry mutation before the core reconnects.
      setRevision((count) => count + 1);
      await onContentChanged();
      return true;
    } catch (cause) {
      setRevision((count) => count + 1);
      toast.error(cause instanceof Error ? cause.message : 'Не удалось удалить с устройства.');
      return false;
    } finally {
      setRemoving((count) => count - 1);
    }
  };

  return {
    snapshot,
    failed,
    problem,
    starting: () => starting() > 0,
    start,
    removing: () => removing() > 0,
    remove,
  };
}
