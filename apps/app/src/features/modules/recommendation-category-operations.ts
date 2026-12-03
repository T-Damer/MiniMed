import type { ContentModuleCatalogEntry } from '@localmed/contracts';

import { getDownloadQueue } from '@/features/downloads/download-service';
import type { BrowserContentModuleRuntime } from '@/features/modules/browser-module-runtime';
import { isModuleReleased } from '@/features/modules/local-packaged-modules';
import { batchPendingModuleInstalls } from '@/features/modules/pending-module-installs';
import { uniqueBy } from '@/registry/helpers';

export interface CategoryInstallResult {
  readonly changed: boolean;
  readonly errorMessage: string | null;
}

export async function installPublishedCategoryModules(
  runtime: BrowserContentModuleRuntime,
  modules: readonly ContentModuleCatalogEntry[],
  installedModuleIds: ReadonlySet<string>,
): Promise<CategoryInstallResult> {
  const pending = uniqueBy(modules, (module) => module.id).filter(
    (module) => isModuleReleased(module) && !installedModuleIds.has(module.id),
  );
  if (pending.length === 0) {
    return { changed: false, errorMessage: null };
  }

  const tasks: ReturnType<BrowserContentModuleRuntime['install']>[] = [];
  let schedulingError: string | null = null;
  const queue = getDownloadQueue();
  queue.batch(() =>
    batchPendingModuleInstalls(() => {
      for (const module of pending) {
        try {
          tasks.push(runtime.install(module));
        } catch (cause) {
          schedulingError ??=
            cause instanceof Error ? cause.message : 'Не удалось начать скачивание набора.';
        }
      }
    }),
  );
  const completions = tasks.map((task) => runtime.wait(task.id));
  const results = await Promise.all(completions);
  const changed = results.some((task) => task.state === 'completed');
  const failed = results.find((task) => task.state === 'failed');
  return {
    changed,
    errorMessage: schedulingError ?? failed?.errorMessage ?? null,
  };
}

export async function removeInstalledCategoryModules(
  runtime: BrowserContentModuleRuntime,
  modules: readonly ContentModuleCatalogEntry[],
  installedModuleIds: ReadonlySet<string>,
): Promise<void> {
  const installed = modules.filter((module) => installedModuleIds.has(module.id));
  await Promise.all(installed.map((module) => runtime.remove(module.id)));
}
