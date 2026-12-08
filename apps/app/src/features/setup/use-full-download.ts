import { type Accessor, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { getDownloadQueue } from '@/features/downloads/download-service';
import { useDownloadsPause } from '@/features/downloads/use-downloads-pause';
import { isModuleReleased } from '@/features/modules/local-packaged-modules';
import { useModuleInstaller } from '@/features/sections/use-module-installer';
import { E5_MODEL_TOTAL_BYTES } from '@/features/semantic/e5-model';
import { confirmBatchDownload } from '@/systems/download-system';
import { type FullDownloadPlan, fullDownloadPlan } from './full-download';

export interface FullDownload {
  /** Undefined until the release catalog is read (it loads lazily, never at start-up). */
  readonly plan: Accessor<FullDownloadPlan | undefined>;
  /** The catalog could not be loaded. */
  readonly failed: Accessor<boolean>;
  /** Modules are being queued or are downloading. */
  readonly active: Accessor<boolean>;
  /** The module queue is held by «Пауза»: {@link FullDownload.active} stays true, nothing moves. */
  readonly paused: Accessor<boolean>;
  /** Queues every pending module and the meaning-search model; resolves when queued. */
  readonly start: (options?: { readonly confirmed: boolean }) => Promise<void>;
}

/**
 * The «Скачать всё» choice of the first launch (and of Settings → Загрузки): the plan with its
 * size, and the action that queues it through the module runtime and the shared download queue.
 * Nothing runs until `start` is called.
 */
export function useFullDownload(
  onContentChanged: () => Promise<void>,
  coreInstalled: Accessor<boolean>,
  /** The ~10 MB release catalog is read once this is true (the greeting plays without it). */
  enabled: Accessor<boolean>,
): FullDownload {
  const installer = useModuleInstaller(onContentChanged, 'Не удалось скачать наборы.', enabled);
  // Unknown until read: a build that bundles the model (Android) must not flash its size in the plan.
  const [modelInstalled, setModelInstalled] = createSignal<boolean | undefined>();
  const pause = useDownloadsPause();
  const [failedTaskIds, setFailedTaskIds] = createSignal<ReadonlySet<string>>(new Set());

  onMount(() => {
    // Failed module downloads, read from the shared queue (throttled: it emits on every progress tick).
    const queue = getDownloadQueue();
    const sync = (): void => {
      const next = new Set(
        queue
          .list()
          .filter((task) => task.kind === 'module' && task.state === 'failed')
          .map((task) => task.id),
      );
      const current = failedTaskIds();
      if (next.size !== current.size || [...next].some((id) => !current.has(id)))
        setFailedTaskIds(next);
    };
    sync();
    onCleanup(queue.subscribeView(sync));
    void import('@/features/semantic/e5-model-source')
      .then(({ isE5ModelInstalled }) => isE5ModelInstalled())
      .then(setModelInstalled)
      .catch((cause: unknown) => {
        console.warn('Состояние модели поиска по смыслу не прочитано.', cause);
        setModelInstalled(false);
      });
  });

  const plan = createMemo<FullDownloadPlan | undefined>(() => {
    const snapshot = installer.snapshot();
    const modelReady = modelInstalled();
    if (!snapshot || modelReady === undefined) return undefined;
    return fullDownloadPlan({
      catalog: snapshot.catalog,
      released: isModuleReleased,
      installed: snapshot.isInstalled,
      failed: (module) => failedTaskIds().has(`module:${module.id}@${module.version}`),
      coreInstalled: coreInstalled(),
      modelInstalled: modelReady,
      modelBytes: E5_MODEL_TOTAL_BYTES,
    });
  });

  const start: FullDownload['start'] = async (options): Promise<void> => {
    const current = plan();
    if (!current) return;
    const toFetch = current.pending.length > 0 ? current.pending : current.failed;
    if (!options?.confirmed && !confirmBatchDownload(toFetch, undefined, current.modelBytes))
      return;
    if (current.modelBytes > 0) {
      void import('@/features/semantic/e5-model-store').then(({ installE5Model }) =>
        installE5Model().catch((cause: unknown) => {
          if (!(cause instanceof Error && cause.name === 'AbortError')) {
            console.warn('Модель поиска по смыслу не скачалась.', cause);
          }
        }),
      );
    }
    await installer.start(toFetch, { confirmed: true });
  };

  const active = (): boolean =>
    installer.starting() ||
    (installer
      .snapshot()
      ?.tasks.some((task) => !['completed', 'failed', 'cancelled'].includes(task.state)) ??
      false);

  return { plan, failed: installer.failed, active, paused: pause.paused, start };
}
