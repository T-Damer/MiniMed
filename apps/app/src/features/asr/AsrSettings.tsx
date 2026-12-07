import { createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { Button } from '@/components/Button';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { FeatureCard } from '@/components/FeatureCard';
import { StepSlider } from '@/components/StepSlider';
import { Switch } from '@/components/Switch';
import { asrDownloadId } from '@/features/asr/asr-download-protocol';
import {
  ASR_MODELS,
  AsrCancelledError,
  type AsrModelDescriptor,
  activateAsrModel,
  deactivateAsrModel,
  isAsrModelCached,
  isModelReady,
  onAsrProgress,
  pauseAsrDownloads,
  removeAsrModel,
  selectedAsrModelId,
  subscribeAsr,
} from '@/features/asr/asr-models';
import {
  installSpeechDenoiser,
  isSpeechDenoiserInstalled,
  onSpeechDenoiserProgress,
  removeSpeechDenoiser,
  subscribeSpeechDenoiser,
} from '@/features/asr/speech-denoiser';
import {
  SPEECH_DENOISER_DOWNLOAD_ID,
  SPEECH_DENOISER_MODEL,
} from '@/features/asr/speech-denoiser-model';
import { isDownloadActive } from '@/features/downloads/download-queue';
import { getDownloadQueue } from '@/features/downloads/download-service';
import {
  getDictationDenoiseEnabled,
  setDictationDenoiseEnabled,
  subscribeAppPreferences,
} from '@/state/app-preferences';

/**
 * Settings card for on-device speech recognition: checking a model downloads
 * and activates it; checking another pauses the previous download.
 */
export function AsrSettings(): JSX.Element {
  const [ready, setReady] = createSignal<ReadonlySet<string>>(new Set());
  const [cached, setCached] = createSignal<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = createSignal<string | null>(null);
  const [progress, setProgress] = createSignal<Record<string, number | null>>({});
  const [busy, setBusy] = createSignal<string | null>(null);
  const [removing, setRemoving] = createSignal<string | null>(null);
  const [removeTarget, setRemoveTarget] = createSignal<AsrModelDescriptor | null>(null);
  const [removeDenoiserOpen, setRemoveDenoiserOpen] = createSignal(false);
  const [denoiseEnabled, setDenoiseEnabled] = createSignal(getDictationDenoiseEnabled());
  const [denoiserCached, setDenoiserCached] = createSignal(false);
  const [denoiserBusy, setDenoiserBusy] = createSignal(false);
  const [denoiserProgress, setDenoiserProgress] = createSignal<number | null>(null);
  const [error, setError] = createSignal('');

  const sync = (): void => {
    setReady(
      new Set(ASR_MODELS.filter((model) => isModelReady(model.id)).map((model) => model.id)),
    );
    setSelected(selectedAsrModelId());
    setDenoiseEnabled(getDictationDenoiseEnabled());
  };

  const refreshCached = async (): Promise<void> => {
    const [states, hasDenoiser] = await Promise.all([
      Promise.all(
        ASR_MODELS.filter((model) => model.runtimeReady).map(async (model) => ({
          id: model.id,
          cached: await isAsrModelCached(model.id),
        })),
      ),
      isSpeechDenoiserInstalled(),
    ]);
    setCached(new Set(states.filter((state) => state.cached).map((state) => state.id)));
    setDenoiserCached(hasDenoiser);
  };

  onMount(() => {
    sync();
    void refreshCached();
    const unsubscribe = subscribeAsr(() => {
      sync();
      void refreshCached();
    });
    const unsubscribeDenoiser = subscribeSpeechDenoiser(() => {
      sync();
      void refreshCached();
    });
    const unsubscribePrefs = subscribeAppPreferences((prefs) => {
      setDenoiseEnabled(prefs.dictationDenoiseEnabled);
    });
    const queue = getDownloadQueue();
    const updateQueue = (): void => {
      const active = ASR_MODELS.find((model) => {
        const task = queue.get(asrDownloadId(model.id));
        return task && isDownloadActive(task);
      });
      setBusy(active?.id ?? null);
      const denoiserTask = queue.get(SPEECH_DENOISER_DOWNLOAD_ID);
      setDenoiserBusy(Boolean(denoiserTask && isDownloadActive(denoiserTask)));
      sync();
    };
    updateQueue();
    onCleanup(queue.subscribe(updateQueue));
    const offs = ASR_MODELS.map((model) =>
      onAsrProgress(model.id, (fraction) => {
        setProgress((current) => ({ ...current, [model.id]: fraction }));
      }),
    );
    const offDenoiserProgress = onSpeechDenoiserProgress((fraction) => {
      setDenoiserProgress(fraction);
    });
    onCleanup(() => {
      unsubscribe();
      unsubscribeDenoiser();
      unsubscribePrefs();
      offDenoiserProgress();
      for (const off of offs) off();
    });
  });

  const toggleDenoise = async (checked: boolean): Promise<void> => {
    if (denoiserBusy() || removing() !== null) return;
    setError('');
    if (!checked) {
      setDictationDenoiseEnabled(false);
      return;
    }
    if (denoiserCached()) {
      setDictationDenoiseEnabled(true);
      return;
    }
    setDenoiserBusy(true);
    try {
      await installSpeechDenoiser();
      setDenoiserCached(true);
      setDictationDenoiseEnabled(true);
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === 'AbortError')) {
        setError(
          cause instanceof Error ? cause.message : 'Не удалось загрузить модель шумоподавления.',
        );
      }
    } finally {
      setDenoiserBusy(false);
      await refreshCached();
    }
  };

  const removeCachedDenoiser = async (): Promise<void> => {
    setError('');
    setRemoving(SPEECH_DENOISER_MODEL.id);
    try {
      await removeSpeechDenoiser();
      await refreshCached();
      sync();
      setRemoveDenoiserOpen(false);
    } catch (cause) {
      setRemoveDenoiserOpen(false);
      setError(
        cause instanceof Error ? cause.message : 'Не удалось удалить модель шумоподавления.',
      );
    } finally {
      setRemoving(null);
    }
  };

  const toggleModel = async (model: AsrModelDescriptor, checked: boolean): Promise<void> => {
    setError('');
    if (!checked) {
      deactivateAsrModel();
      return;
    }
    setBusy(model.id);
    pauseAsrDownloads();
    try {
      await activateAsrModel(model.id);
    } catch (cause) {
      if (!(cause instanceof AsrCancelledError)) {
        setError(cause instanceof Error ? cause.message : 'Не удалось загрузить модель.');
      }
    } finally {
      // keep the flag if another model already took over after a pause
      setBusy((current) => (current === model.id ? null : current));
      await refreshCached();
    }
  };

  const removeCachedModel = async (): Promise<void> => {
    const model = removeTarget();
    if (!model) return;
    setError('');
    setRemoving(model.id);
    try {
      await removeAsrModel(model.id);
      await refreshCached();
      sync();
      setRemoveTarget(null);
    } catch (cause) {
      setRemoveTarget(null);
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить модель.');
    } finally {
      setRemoving(null);
    }
  };

  const available = ASR_MODELS.filter((model) => model.runtimeReady);
  const nativeOnly = ASR_MODELS.filter((model) => !model.runtimeReady);
  const activeModel = () => available.find((model) => model.id === (busy() ?? selected()));
  const statusLabel = (): string => {
    const loading = busy();
    if (removing()) return 'Удаляем…';
    if (loading) {
      const fraction = progress()[loading];
      return typeof fraction === 'number'
        ? `Скачивается · ${Math.round(fraction * 100)}%`
        : 'Скачивается…';
    }
    const model = activeModel();
    if (!model) return 'Выключено';
    return ready().has(model.id)
      ? `Включено · ${model.choiceLabel}`
      : `Выбрано · ${model.choiceLabel}`;
  };
  const loadingProgress = (): number | null | undefined => {
    const loading = busy();
    if (!loading) return undefined;
    return progress()[loading] ?? null;
  };

  return (
    <FeatureCard
      class="asr-settings"
      headingId="settings-asr-heading"
      icon="microphone"
      title="Расшифровка голосовых заметок"
      summary="Голосовые заметки превращаются в текст прямо на устройстве, запись никуда не отправляется. Модель скачивается один раз."
      status={statusLabel()}
      tone={error() ? 'error' : busy() || removing() ? 'working' : activeModel() ? 'ready' : 'idle'}
      {...(loadingProgress() !== undefined ? { progress: loadingProgress() } : {})}
      {...(error() ? { error: error() } : {})}
      detailsTitle="Модели и место на устройстве"
      details={
        <>
          <p class="asr-settings__note">
            Используются открытые модели Whisper. Если браузер очистит хранилище сайта, модель
            придётся скачать заново; готовые расшифровки при этом сохранятся.
          </p>
          <For each={available}>
            {(model) => (
              <div class="asr-settings__model">
                <span class="asr-settings__model-copy">
                  <span class="asr-settings__model-name">
                    {model.choiceLabel} — {model.name}
                  </span>
                  <span class="asr-settings__model-state">
                    {cached().has(model.id) ? 'Скачана на устройство' : 'Не скачана'}
                  </span>
                </span>
                <Show when={cached().has(model.id) && busy() !== model.id}>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={removing() === model.id}
                    aria-label={`Удалить модель «${model.choiceLabel}» с устройства`}
                    onClick={() => setRemoveTarget(model)}
                  >
                    {removing() === model.id ? 'Удаляем…' : 'Удалить'}
                  </Button>
                </Show>
              </div>
            )}
          </For>
          <div class="asr-settings__model">
            <span class="asr-settings__model-copy">
              <span class="asr-settings__model-name">
                Шумоподавление — {SPEECH_DENOISER_MODEL.name}
              </span>
              <span class="asr-settings__model-state">
                {denoiserCached() ? 'Скачана на устройство · 2,8 МБ' : 'Не скачана · 2,8 МБ'}
              </span>
            </span>
            <Show when={denoiserCached() && !denoiserBusy()}>
              <Button
                type="button"
                variant="danger"
                disabled={removing() === SPEECH_DENOISER_MODEL.id}
                aria-label="Удалить модель шумоподавления с устройства"
                onClick={() => setRemoveDenoiserOpen(true)}
              >
                {removing() === SPEECH_DENOISER_MODEL.id ? 'Удаляем…' : 'Удалить'}
              </Button>
            </Show>
          </div>
          <For each={nativeOnly}>
            {(model) => (
              <div class="asr-settings__model">
                <span class="asr-settings__model-copy">
                  <span class="asr-settings__model-name">
                    {model.choiceLabel} — {model.name}
                  </span>
                  <span class="asr-settings__model-state">{model.choiceHint}</span>
                </span>
              </div>
            )}
          </For>
        </>
      }
    >
      <StepSlider
        class="asr-settings__choice"
        label="Режим расшифровки"
        ariaLabel="Режим расшифровки голосовых заметок"
        showHint
        value={busy() ?? selected() ?? 'off'}
        disabled={removing() !== null}
        options={[
          { value: 'off', label: 'Выключено', hint: 'Голосовые заметки сохраняются без текста.' },
          ...available.map((model) => ({
            value: model.id,
            label: model.choiceLabel,
            hint: model.choiceHint,
          })),
        ]}
        onChange={(value) => {
          if (value === 'off') {
            const current = selected();
            const model = available.find((item) => item.id === current);
            if (model) void toggleModel(model, false);
            return;
          }
          const model = available.find((item) => item.id === value);
          if (model) void toggleModel(model, true);
        }}
      />
      <div class="asr-settings__denoise">
        <div class="asr-settings__denoise-copy">
          <span class="asr-settings__denoise-label">Шумоподавление при диктовке</span>
          <span class="asr-settings__denoise-hint">
            {denoiserBusy()
              ? typeof denoiserProgress() === 'number'
                ? `Скачивается Fast-DPDFNet · ${Math.round((denoiserProgress() ?? 0) * 100)}%`
                : 'Скачивается Fast-DPDFNet…'
              : denoiseEnabled() && denoiserCached()
                ? 'Очищает один голос от фонового шума в личных заметках · Fast-DPDFNet'
                : 'Очищает один голос от фона в личных заметках · 2,8 МБ, запись приёма не меняется'}
          </span>
        </div>
        <Switch
          class="asr-settings__denoise-switch"
          checked={denoiseEnabled() && denoiserCached()}
          disabled={denoiserBusy() || removing() !== null}
          aria-label="Шумоподавление при диктовке"
          onChange={(checked) => void toggleDenoise(checked)}
        />
      </div>
      <ConfirmationDialog
        open={removeTarget() !== null}
        title="Удалить модель с устройства?"
        description={
          <>
            Модель перестанет занимать место. Готовые расшифровки останутся в заметках. Чтобы снова
            расшифровывать, модель нужно будет скачать заново.
          </>
        }
        confirmLabel="Удалить модель"
        danger
        onConfirm={() => void removeCachedModel()}
        onOpenChange={(open) => {
          if (!open && !removing()) setRemoveTarget(null);
        }}
      />
      <ConfirmationDialog
        open={removeDenoiserOpen()}
        title="Удалить модель шумоподавления?"
        description={
          <>
            Файл Fast-DPDFNet (2,8 МБ) будет удалён с устройства, а шумоподавление при диктовке
            выключится. Диктовка продолжит работать без него.
          </>
        }
        confirmLabel="Удалить модель"
        danger
        onConfirm={() => void removeCachedDenoiser()}
        onOpenChange={(open) => {
          if (!open && !removing()) setRemoveDenoiserOpen(false);
        }}
      />
    </FeatureCard>
  );
}
