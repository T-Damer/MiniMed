import { createEffect, createSignal, type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import {
  MEDICATION_DOWNLOAD_EXPLANATION,
  medicationDownloadDisabled,
  medicationDownloadIsLarge,
  medicationDownloadLabel,
} from '@/features/medications/medication-download-state';
import { useDrugDownload } from '@/features/medications/use-drug-download';

const KNOWLEDGE_BASE_HASH = '#/modules/documents';

/**
 * Shown instead of the empty list while no medication package is installed: the core holds only
 * pointers, so the catalog stays empty until the packages are downloaded. If packages are already
 * installed locally, reconnects the core instead of telling the user they are missing.
 */
export function MedicationDownloadState(props: {
  readonly onContentChanged: () => Promise<void>;
}): JSX.Element {
  const { state, failed, problem, active, start } = useDrugDownload(props.onContentChanged);
  const [reconnecting, setReconnecting] = createSignal(false);
  let autoReconnectAttempted = false;

  const hasInstalledMedications = (): boolean => {
    const current = state();
    return Boolean(current && (current.plan.complete || current.installedIds.size > 0));
  };

  const reconnectInstalled = async (): Promise<void> => {
    if (reconnecting()) return;
    setReconnecting(true);
    try {
      await props.onContentChanged();
    } catch (cause) {
      console.warn('Unable to reconnect installed medication packages.', cause);
    } finally {
      setReconnecting(false);
    }
  };

  createEffect(() => {
    if (autoReconnectAttempted || active() || !hasInstalledMedications()) return;
    autoReconnectAttempted = true;
    void reconnectInstalled();
  });

  const label = () => {
    if (hasInstalledMedications()) {
      return reconnecting() ? 'Подключаем препараты…' : 'Подключить скачанные препараты';
    }
    return medicationDownloadLabel({
      state: state(),
      failed: failed(),
      problem: problem(),
      active: active(),
    });
  };

  const disabled = () =>
    hasInstalledMedications()
      ? reconnecting()
      : medicationDownloadDisabled({ state: state(), active: active() });

  return (
    <section class="medication-download paper-card" aria-labelledby="medication-download-title">
      <AppGlyph name="pill" class="medication-download__icon" />
      <h3 class="medication-download__title" id="medication-download-title">
        {hasInstalledMedications()
          ? reconnecting()
            ? 'Подключаем скачанные препараты…'
            : 'Пакеты препаратов уже на устройстве'
          : 'Справочника препаратов пока нет на устройстве'}
      </h3>
      <p class="medication-download__text">
        {hasInstalledMedications()
          ? 'Локальные пакеты препаратов скачаны, но ещё не подключены к каталогу.'
          : MEDICATION_DOWNLOAD_EXPLANATION}
      </p>
      <div class="medication-download__actions">
        <Button
          class="medication-download__action"
          variant="primary"
          disabled={disabled()}
          icon={
            <Show
              when={active() || reconnecting()}
              fallback={<AppGlyph name={hasInstalledMedications() ? 'refresh' : 'download'} />}
            >
              <DownloadProgressMark
                state="running"
                progress={reconnecting() ? null : (state()?.progress.byteProgress ?? null)}
              />
            </Show>
          }
          onClick={() => void (hasInstalledMedications() ? reconnectInstalled() : start())}
        >
          {label()}
        </Button>
        <Button
          class="medication-download__link"
          variant="quiet"
          onClick={() => {
            window.location.hash = KNOWLEDGE_BASE_HASH;
          }}
        >
          Выбрать группы в базе знаний
        </Button>
      </div>
      <Show when={active()}>
        <p class="medication-download__hint" role="status" aria-live="polite">
          Загрузка идёт в фоне: список появится сам, когда пакеты подключатся.
        </p>
      </Show>
      <Show
        when={
          !hasInstalledMedications() && !failed() && !active() && medicationDownloadIsLarge(state())
        }
      >
        <p class="medication-download__hint">Файл большой — лучше по Wi‑Fi.</p>
      </Show>
    </section>
  );
}
