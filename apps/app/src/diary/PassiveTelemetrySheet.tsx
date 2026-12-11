import type { PassiveDailySummary, PassiveIntradayDay } from '@localmed/contracts';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { Switch } from '@/components/Switch';
import { AppleHealthShortcut } from '@/diary/AppleHealthShortcut';
import {
  buildDoctorTelemetryPreview,
  formatShortPassiveDate,
  PASSIVE_INTRADAY_CONSENT,
  PASSIVE_TELEMETRY_CONSENT,
} from '@/features/diary/consent/passive-telemetry-consent';
import {
  androidApkDownloadUrl,
  isAndroidWebBrowser,
  privacyPolicyUrl,
} from '@/features/diary/diary-links';
import {
  type HealthTelemetryStatus,
  needsBackgroundHealthPermission,
} from '@/features/diary/telemetry/health-plugin';
import '@/diary/passive-telemetry.css';

export type PassiveTelemetryPlatformStatus =
  | 'available'
  | 'install_required'
  | 'permission_required'
  | 'pwa_fallback'
  | 'unsupported';

export interface PassiveTelemetrySheetProps {
  readonly enabled: boolean;
  readonly enabledAtMs?: number | undefined;
  readonly intradayEnabled?: boolean | undefined;
  readonly intradayEnabledAtMs?: number | undefined;
  readonly summaries: readonly PassiveDailySummary[];
  readonly intradayDays?: readonly PassiveIntradayDay[] | undefined;
  readonly platformStatus?: PassiveTelemetryPlatformStatus | undefined;
  readonly healthStatus?: HealthTelemetryStatus | undefined;
  readonly syncing?: boolean | undefined;
  readonly onToggle: (enabled: boolean) => void;
  readonly onToggleIntraday?: ((enabled: boolean) => void) | undefined;
  readonly onSyncNow?: (() => void) | undefined;
  readonly onRequestBackgroundPermission?: (() => void) | undefined;
  readonly onImportFile?: ((file: File) => Promise<string>) | undefined;
}

function formatSyncStamp(ms: number): string {
  const date = new Date(ms);
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function backgroundSyncNote(
  healthStatus: HealthTelemetryStatus | undefined,
  enabled: boolean,
): string | undefined {
  if (!enabled || !healthStatus || healthStatus.status !== 'available') return undefined;
  if (needsBackgroundHealthPermission(healthStatus)) {
    return 'Фоновый доступ Health Connect не выдан: сводки обновляются только при открытии Signum.';
  }
  if (healthStatus.lastBackgroundStatus === 'upload_failed') {
    return 'Фоновая отправка отложена до появления сети — данные сохранены на устройстве.';
  }
  if (healthStatus.lastBackgroundStatus === 'epoch_rotated') {
    return 'Ключ дневника обновился — нажмите «Обновить сейчас», чтобы возобновить фоновую отправку.';
  }
  if (healthStatus.backgroundReadGranted) {
    const latestMs = healthStatus.lastBackgroundUploadAtMs ?? healthStatus.lastBackgroundSyncAtMs;
    if (latestMs && Number.isFinite(latestMs)) {
      return `Фоновая доставка врачу активна · обновлено ${formatSyncStamp(latestMs)}.`;
    }
    return 'Фоновая доставка врачу активна (каждые 6 часов, даже когда Signum закрыт).';
  }
  return undefined;
}

function platformNote(status: PassiveTelemetryPlatformStatus): string {
  switch (status) {
    case 'available':
      return 'Датчики устройства и браслет готовы к синхронизации суточных сводок.';
    case 'install_required':
      return 'Установите Health Connect на телефоне, чтобы получать данные сна, шагов и пульса с браслета.';
    case 'permission_required':
      return 'Разрешите доступ к данным сна, шагов и пульса в настройках здоровья на этом устройстве.';
    case 'pwa_fallback':
      return 'Можно импортировать файл с данными браслета или шагомера.';
    case 'unsupported':
      return 'На этом устройстве датчики здоровья недоступны — дневник самочувствия и приёма лекарств работает в обычном режиме.';
  }
}

function syncButtonLabel(status: PassiveTelemetryPlatformStatus, syncing: boolean): string {
  if (syncing) return 'Обновляем…';
  if (status === 'permission_required') return 'Выдать доступ и обновить';
  if (status === 'install_required') return 'Проверить снова';
  return 'Обновить сейчас';
}

/**
 * Patient-facing passive telemetry consent controls, platform status, 7-day "Что именно видит
 * врач" preview, and wearable setup guide rendered inside `DiarySheet`.
 */
export function PassiveTelemetrySheet(props: PassiveTelemetrySheetProps): JSX.Element {
  const [guideOpen, setGuideOpen] = createSignal(false);
  const [importing, setImporting] = createSignal(false);
  const [importNote, setImportNote] = createSignal('');
  const [importError, setImportError] = createSignal('');
  let fileInput: HTMLInputElement | undefined;

  const handleFileChange = async (file: File | undefined): Promise<void> => {
    if (!file || !props.onImportFile) return;
    setImporting(true);
    setImportNote('');
    setImportError('');
    try {
      const message = await props.onImportFile(file);
      setImportNote(message);
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : 'Не удалось прочитать файл.');
    } finally {
      setImporting(false);
    }
  };

  const previewDays = createMemo(() => buildDoctorTelemetryPreview(props.summaries, Date.now()));

  const resolvedPlatformStatus = (): PassiveTelemetryPlatformStatus =>
    props.platformStatus ?? (props.onSyncNow ? 'available' : 'pwa_fallback');

  const enabledSinceLabel = (): string => {
    if (props.enabledAtMs === undefined || !Number.isFinite(props.enabledAtMs)) return '';
    return formatShortPassiveDate(props.enabledAtMs);
  };

  const canShowSyncButton = (): boolean => {
    const status = resolvedPlatformStatus();
    return Boolean(
      props.onSyncNow &&
        (status === 'available' ||
          status === 'permission_required' ||
          status === 'install_required'),
    );
  };

  const detectedAppsLabel = (): string => {
    const apps = props.healthStatus?.detectedWearableApps;
    if (!apps || apps.length === 0) return '';
    return apps.slice(0, 2).join(', ');
  };

  const bgNote = (): string | undefined => backgroundSyncNote(props.healthStatus, props.enabled);

  const needsBgPermission = (): boolean =>
    props.enabled && needsBackgroundHealthPermission(props.healthStatus);

  const showAndroidApkAction = (): boolean =>
    resolvedPlatformStatus() === 'pwa_fallback' && isAndroidWebBrowser();

  return (
    <div class="passive-telemetry">
      <Show
        when={
          resolvedPlatformStatus() === 'pwa_fallback' &&
          typeof navigator !== 'undefined' &&
          (/iPhone|iPad|iPod/iu.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
          props.onImportFile
        }
      >
        {(save) => (
          <AppleHealthShortcut save={save()} enabled={props.enabled} summaries={props.summaries} />
        )}
      </Show>
      <p class="passive-telemetry__summary">{PASSIVE_TELEMETRY_CONSENT.summary}</p>

      <div class="passive-telemetry__consent-card">
        <div class="passive-telemetry__toggle-row">
          <span class="passive-telemetry__toggle-label">Передавать суточные сводки врачу</span>
          <Switch
            class="passive-telemetry__switch"
            checked={props.enabled}
            aria-label="Передавать суточные сводки врачу"
            onChange={props.onToggle}
          />
        </div>
        <p class="passive-telemetry__status" role="status">
          <Show
            when={props.enabled}
            fallback="Передача остановлена. Новые сводки не отправляются врачу."
          >
            {enabledSinceLabel()
              ? `Передача включена (с ${enabledSinceLabel()}). Сводки шифруются на устройстве.`
              : 'Передача включена. Сводки шифруются на устройстве.'}
          </Show>
        </p>
      </div>

      <Show when={props.onToggleIntraday}>
        {(onToggleIntraday) => (
          <div class="passive-telemetry__consent-card">
            <div class="passive-telemetry__toggle-row">
              <span class="passive-telemetry__toggle-label">
                {PASSIVE_INTRADAY_CONSENT.title} (14 дней)
              </span>
              <Switch
                class="passive-telemetry__switch"
                checked={props.intradayEnabled === true}
                aria-label="Передавать подробный пульс и АД по 15 минут врачу"
                onChange={(next) => onToggleIntraday()(next)}
              />
            </div>
            <p class="passive-telemetry__status" role="status">
              <Show
                when={props.intradayEnabled === true}
                fallback="Без согласия подробный пульс остаётся только на вашем устройстве."
              >
                {(() => {
                  const daysCount = props.intradayDays?.length ?? 0;
                  const since =
                    props.intradayEnabledAtMs && Number.isFinite(props.intradayEnabledAtMs)
                      ? `с ${formatShortPassiveDate(props.intradayEnabledAtMs)}`
                      : 'включено';
                  return daysCount > 0
                    ? `Передача E2EE (${since}): ${daysCount} дн. по 15-мин интервалам (макс. 14 дн.).`
                    : `Передача E2EE (${since}): 15-минутные интервалы за последние 14 дней.`;
                })()}
              </Show>
            </p>
            <p class="passive-telemetry__platform-meta">{PASSIVE_INTRADAY_CONSENT.summary}</p>
          </div>
        )}
      </Show>

      <section class="passive-telemetry__platform" aria-label="Источник данных">
        <div class="passive-telemetry__platform-body">
          <AppGlyph name="device-mobile" class="passive-telemetry__platform-icon" />
          <div class="passive-telemetry__platform-copy">
            <p class="passive-telemetry__platform-text">{platformNote(resolvedPlatformStatus())}</p>
            <Show when={detectedAppsLabel()}>
              <p class="passive-telemetry__platform-meta">
                Обнаружено на телефоне: {detectedAppsLabel()}
              </p>
            </Show>
            <Show when={bgNote()}>
              {(note) => (
                <p
                  class="passive-telemetry__platform-meta"
                  classList={{ 'passive-telemetry__platform-meta--warn': needsBgPermission() }}
                >
                  {note()}
                </p>
              )}
            </Show>
          </div>
        </div>
        <Show
          when={
            canShowSyncButton() ||
            needsBgPermission() ||
            showAndroidApkAction() ||
            props.onImportFile
          }
        >
          <div class="passive-telemetry__actions">
            <Show when={showAndroidApkAction()}>
              <a
                href={androidApkDownloadUrl()}
                target="_blank"
                rel="noopener noreferrer"
                class="passive-telemetry__apk-link"
              >
                <AppGlyph name="device-mobile" class="passive-telemetry__sync-icon" />
                <span>Скачать приложение для Android (APK)</span>
              </a>
            </Show>
            <Show when={needsBgPermission() && props.onRequestBackgroundPermission}>
              <Button
                type="button"
                variant="primary"
                class="passive-telemetry__sync-button"
                disabled={Boolean(props.syncing)}
                onClick={() => props.onRequestBackgroundPermission?.()}
              >
                Разрешить фоновый сбор
              </Button>
            </Show>
            <Show when={canShowSyncButton()}>
              <Button
                type="button"
                variant="secondary"
                class="passive-telemetry__sync-button"
                disabled={Boolean(props.syncing)}
                icon={<AppGlyph name="refresh" class="passive-telemetry__sync-icon" />}
                onClick={() => props.onSyncNow?.()}
              >
                {syncButtonLabel(resolvedPlatformStatus(), Boolean(props.syncing))}
              </Button>
            </Show>
            <Show when={props.onImportFile}>
              <>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  class="passive-telemetry__file-input"
                  onChange={(event) => {
                    const selected = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    void handleFileChange(selected);
                  }}
                />
                <Button
                  type="button"
                  variant="secondary"
                  class="passive-telemetry__import-button"
                  disabled={importing()}
                  icon={<AppGlyph name="file-arrow-down" class="passive-telemetry__sync-icon" />}
                  onClick={() => fileInput?.click()}
                >
                  {importing() ? 'Читаем файл…' : 'Импорт файла (Gadgetbridge / JSON)'}
                </Button>
              </>
            </Show>
          </div>
        </Show>
        <Show when={importNote()}>
          <p class="passive-telemetry__import-note" role="status">
            {importNote()}
          </p>
        </Show>
        <Show when={importError()}>
          <p class="passive-telemetry__import-error" role="alert">
            {importError()}
          </p>
        </Show>
      </section>

      <section class="passive-telemetry__preview" aria-label="Что именно видит врач">
        <h3 class="passive-telemetry__section-title">Что именно видит врач (7 дней)</h3>
        <ul class="passive-telemetry__days">
          <For each={previewDays()}>
            {(day) => (
              <li
                class="passive-telemetry__day"
                classList={{ 'passive-telemetry__day--empty': !day.hasData }}
              >
                <div class="passive-telemetry__day-head">
                  <span class="passive-telemetry__day-date">{day.dateLabel}</span>
                  <span
                    class="passive-telemetry__source-chip"
                    classList={{
                      'passive-telemetry__source-chip--wearable': day.wearableConnected,
                      'passive-telemetry__source-chip--empty': !day.hasData,
                    }}
                  >
                    {day.sourceLabel}
                  </span>
                  <Show when={day.completenessPct !== null}>
                    <span
                      class="passive-telemetry__completeness"
                      title={`Полнота данных за день: ${day.completenessPct}%`}
                    >
                      {day.completenessPct}%
                    </span>
                  </Show>
                </div>

                <dl class="passive-telemetry__metrics">
                  <div class="passive-telemetry__metric">
                    <dt class="passive-telemetry__metric-label">
                      <AppGlyph name="moon" class="passive-telemetry__metric-icon" />
                      <span class="passive-telemetry__metric-name">Сон</span>
                    </dt>
                    <dd class="passive-telemetry__metric-value">{day.sleepText}</dd>
                  </div>
                  <div class="passive-telemetry__metric">
                    <dt class="passive-telemetry__metric-label">
                      <AppGlyph name="sneaker-move" class="passive-telemetry__metric-icon" />
                      <span class="passive-telemetry__metric-name">Шаги</span>
                    </dt>
                    <dd class="passive-telemetry__metric-value">{day.stepsText}</dd>
                  </div>
                  <div class="passive-telemetry__metric">
                    <dt class="passive-telemetry__metric-label">
                      <AppGlyph name="heartbeat" class="passive-telemetry__metric-icon" />
                      <span class="passive-telemetry__metric-name">Ночной пульс</span>
                    </dt>
                    <dd class="passive-telemetry__metric-value">{day.hrText}</dd>
                  </div>
                </dl>
              </li>
            )}
          </For>
        </ul>
      </section>

      <section class="passive-telemetry__guide" aria-label="Инструкция по подключению">
        <button
          type="button"
          class="passive-telemetry__guide-toggle"
          aria-expanded={guideOpen()}
          onClick={() => setGuideOpen((open) => !open)}
        >
          <span class="passive-telemetry__guide-title">
            Как подключить Xiaomi Band / Amazfit / Apple Watch
          </span>
          <AppGlyph
            name="caret-down"
            class={
              guideOpen()
                ? 'passive-telemetry__guide-caret passive-telemetry__guide-caret--open'
                : 'passive-telemetry__guide-caret'
            }
          />
        </button>

        <div
          class="passive-telemetry__guide-panel"
          classList={{ 'passive-telemetry__guide-panel--open': guideOpen() }}
          aria-hidden={!guideOpen()}
        >
          <div class="passive-telemetry__guide-inner">
            <ul class="passive-telemetry__guide-list">
              <For each={PASSIVE_TELEMETRY_CONSENT.setupSteps}>
                {(guide) => (
                  <li class="passive-telemetry__guide-group">
                    <h4 class="passive-telemetry__guide-heading">{guide.title}</h4>
                    <ol class="passive-telemetry__guide-steps">
                      <For each={guide.steps}>
                        {(step) => <li class="passive-telemetry__guide-step">{step}</li>}
                      </For>
                    </ol>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </div>
      </section>

      <p class="passive-telemetry__privacy-row">
        <a
          href={privacyPolicyUrl()}
          target="_blank"
          rel="noopener noreferrer"
          class="passive-telemetry__privacy-link"
        >
          Политика конфиденциальности и обработка данных Health Connect
        </a>
      </p>
    </div>
  );
}

/**
 * Dismissible invitation card shown on the patient's diary home when a wearable companion app
 * (Mi Fitness, Zepp, Garmin, Galaxy Wearable, etc.) is detected locally on the device and passive
 * telemetry has not yet been connected.
 */
export function WearableDetectedCard(props: {
  readonly detectedApps?: readonly string[] | undefined;
  readonly onConnect: () => void;
  readonly onDismiss: () => void;
}): JSX.Element {
  const appsText = (): string => {
    const apps = props.detectedApps?.filter((name) => name.trim().length > 0) ?? [];
    return apps.length > 0 ? ` (${apps.slice(0, 2).join(', ')})` : '';
  };

  return (
    <section
      class="wearable-nudge"
      aria-label="Подключение носимого устройства"
      data-testid="wearable-detected-card"
    >
      <span class="wearable-nudge__badge" aria-hidden="true">
        <AppGlyph name="heartbeat" class="wearable-nudge__glyph" />
      </span>
      <div class="wearable-nudge__body">
        <p class="wearable-nudge__title">Кажется, у вас есть носимый девайс{appsText()}</p>
        <p class="wearable-nudge__lead">
          Носите его каждый день и подключите к Signum для более точного анализа вашего состояния!
        </p>
        <div class="wearable-nudge__actions">
          <Button
            type="button"
            variant="primary"
            class="wearable-nudge__connect"
            onClick={props.onConnect}
          >
            Подключить
          </Button>
          <Button
            type="button"
            variant="quiet"
            class="wearable-nudge__later"
            onClick={props.onDismiss}
          >
            Не сейчас
          </Button>
        </div>
      </div>
      <button
        type="button"
        class="wearable-nudge__dismiss"
        aria-label="Скрыть подсказку"
        onClick={props.onDismiss}
      >
        <AppGlyph name="close" class="wearable-nudge__dismiss-icon" />
      </button>
    </section>
  );
}
