import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { toast } from 'solid-sonner';
import { Button } from '@/components/Button';
import { FeatureCard } from '@/components/FeatureCard';
import { downloadTaskFraction, isDownloadActive } from '@/features/downloads/download-queue';
import { getDownloadQueue } from '@/features/downloads/download-service';
import { E5_DOWNLOAD_ID, E5_MODEL_TOTAL_BYTES } from './e5-model';
import { isE5ModelInstalled, resolveE5ModelSource } from './e5-model-source';
import { installE5Model, removeE5Model, subscribeE5Model } from './e5-model-store';
import { resetE5QueryEmbedder } from './e5-query-embedder';
import { type SemanticSettingsState, semanticSettingsView } from './semantic-settings-view';

const SIZE_LABEL = `${Math.round(E5_MODEL_TOTAL_BYTES / 1024 / 1024)} МБ`;

export function SemanticSearchSettings(): JSX.Element {
  const queue = getDownloadQueue();
  const [source, setSource] = createSignal<SemanticSettingsState['source']>('checking');
  const [installed, setInstalled] = createSignal(false);
  const [task, setTask] = createSignal(queue.get(E5_DOWNLOAD_ID));
  const [removing, setRemoving] = createSignal(false);
  const [error, setError] = createSignal('');
  let disposed = false;
  const downloading = () => {
    const current = task();
    return Boolean(current && isDownloadActive(current));
  };
  const sync = (): void => {
    void Promise.all([resolveE5ModelSource(), isE5ModelInstalled()]).then(
      ([resolved, value]) => {
        if (disposed) return;
        setInstalled(value);
        setSource(resolved.kind);
      },
      () => {
        if (disposed) return;
        // Controls must not stay hidden behind «Проверяем…» when the state cannot be read.
        setSource('download');
        setError('Не удалось прочитать состояние модели.');
      },
    );
  };
  onMount(() => {
    sync();
    const subscriptions = [
      subscribeE5Model(() => {
        resetE5QueryEmbedder();
        sync();
      }),
      queue.subscribe(() => setTask(queue.get(E5_DOWNLOAD_ID))),
    ];
    onCleanup(() => {
      for (const unsubscribe of subscriptions) unsubscribe();
      disposed = true;
    });
  });

  const install = async (): Promise<void> => {
    if (downloading() || removing()) return;
    setError('');
    try {
      await installE5Model();
      toast.success('Поиск по смыслу готов.');
    } catch (cause) {
      if (!disposed && !(cause instanceof Error && cause.name === 'AbortError'))
        setError('Не удалось скачать или проверить модель поиска по смыслу.');
    }
  };
  const cancel = (): void => {
    void queue.cancel(E5_DOWNLOAD_ID).catch(() => {
      if (!disposed) setError('Не удалось подтвердить отмену загрузки.');
    });
  };
  const remove = async (): Promise<void> => {
    if (downloading() || removing()) return;
    setRemoving(true);
    setError('');
    try {
      await removeE5Model();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить модель.');
    } finally {
      if (!disposed) setRemoving(false);
    }
  };
  const progress = () => {
    const current = task();
    return current ? (downloadTaskFraction(current) ?? 0) : 0;
  };
  const view = () => {
    const current = task();
    return semanticSettingsView({
      source: source(),
      installed: installed(),
      removing: removing(),
      sizeLabel: SIZE_LABEL,
      ...(downloading() && current ? { task: { state: current.state, fraction: progress() } } : {}),
    });
  };

  return (
    <FeatureCard
      class="semantic-search-settings"
      headingId="settings-semantic-search-heading"
      icon="brain"
      title="Поиск по смыслу"
      summary="Находит клинические рекомендации по жалобам и симптомам своими словами, а препараты — по тому, от чего они («таблетки от головы»). Запрос обрабатывается на устройстве."
      status={view().status}
      tone={error() ? 'error' : view().tone}
      {...(downloading() ? { progress: progress() || null } : {})}
      {...(error() ? { error: error() } : {})}
      actions={
        <>
          <Show when={view().actions.install}>
            <Button
              type="button"
              variant="primary"
              disabled={removing()}
              onClick={() => void install()}
            >
              Скачать
            </Button>
          </Show>
          <Show when={view().actions.cancel}>
            <Button type="button" variant="danger" disabled={!task()?.canCancel} onClick={cancel}>
              Отменить
            </Button>
          </Show>
          <Show when={view().actions.remove}>
            <Button
              type="button"
              variant="danger"
              disabled={removing()}
              onClick={() => void remove()}
            >
              Удалить
            </Button>
          </Show>
        </>
      }
      detailsTitle="Как это работает"
      details={
        <p class="semantic-search-settings__notice">
          Фрагменты клинических рекомендаций и разделов «Показания» инструкций препаратов заранее
          переведены в векторы большой моделью Giga-Embeddings (ai-sage, MIT). На устройстве запрос
          переводит в вектор компактная модель на основе multilingual-e5-small (Microsoft, MIT),
          обученная повторять большую. Результаты — это исходный текст документов, модель ничего не
          пишет сама. Без модели работает обычный поиск по словам.
        </p>
      }
    />
  );
}
