import { type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import type { SkinPackController } from '@/features/skin/use-skin-pack';
import { formatByteSize } from '@/i18n/format-number';

import '@/styles/skin-pack.css';
import './skin-pack-gate.css';

export type SkinPackOfferState =
  | 'idle'
  | 'queued'
  | 'downloading'
  | 'checking'
  | 'installing'
  | 'failed';

export function skinPackOfferState(pack: SkinPackController): SkinPackOfferState {
  const task = pack.task();
  if (pack.busy() === 'download') {
    if (task?.state === 'queued') return 'queued';
    if (task?.state === 'verifying') return 'checking';
    if (task?.state === 'installing') return 'installing';
    return 'downloading';
  }
  return pack.error() || task?.state === 'failed' ? 'failed' : 'idle';
}

/**
 * The download of the skin pack in place: one compact control with the size, progress inside it,
 * nothing blocked. Tapping it is the person's consent to the download; while it runs the same tap
 * cancels. Hidden when the pack is installed or no pack is published.
 */
export function SkinPackOffer(props: {
  readonly pack: SkinPackController;
  readonly primary?: boolean;
}): JSX.Element {
  const state = (): SkinPackOfferState => skinPackOfferState(props.pack);
  const percent = (): number => Math.floor(props.pack.fraction() * 100);
  const label = (): string => {
    switch (state()) {
      case 'queued':
        return 'В очереди';
      case 'downloading':
        return `Скачивается · ${percent()}%`;
      case 'checking':
        return 'Проверяем…';
      case 'installing':
        return 'Устанавливаем…';
      case 'failed':
        return 'Повторить загрузку';
      default:
        return `Скачать модель · ${formatByteSize(props.pack.offer()?.downloadBytes ?? 0)}`;
    }
  };
  const running = (): boolean => state() !== 'idle' && state() !== 'failed';
  const cancellable = (): boolean => running() && (props.pack.task()?.canCancel ?? false);
  return (
    <Show when={props.pack.offer() && !props.pack.installed()}>
      <button
        type="button"
        class="skin-pack-offer"
        classList={{
          'skin-pack-offer--busy': running(),
          'skin-pack-offer--primary': Boolean(props.primary),
        }}
        data-testid="skin-pack-offer"
        data-state={state()}
        aria-label={cancellable() ? 'Отменить загрузку' : undefined}
        disabled={running() && !cancellable()}
        style={{ '--skin-pack-fill': String(props.pack.fraction()) }}
        onClick={() => {
          if (running()) props.pack.cancel();
          else void props.pack.install();
        }}
      >
        <span
          class="skin-pack-offer__bar"
          classList={{ 'skin-pack-offer__bar--primary': Boolean(props.primary) }}
          aria-hidden="true"
        />
        <AppGlyph
          name={cancellable() ? 'close' : state() === 'failed' ? 'refresh' : 'download'}
          class="skin-pack-offer__icon"
        />
        <span class="skin-pack-offer__text">{label()}</span>
      </button>
    </Show>
  );
}

/**
 * Step-1 model download gate (owner 2026-12-03): before exposing camera/photo capture and analysis,
 * require downloading the offline skin analysis model pack so the user never shoots a photo into an
 * empty workflow.
 */
export function SkinModelStepGate(props: {
  readonly pack: SkinPackController;
  readonly onOpenAtlas?: () => void;
}): JSX.Element {
  const state = (): SkinPackOfferState => skinPackOfferState(props.pack);
  const running = (): boolean => state() !== 'idle' && state() !== 'failed';
  const percent = (): number => Math.floor(props.pack.fraction() * 100);
  const indeterminate = (): boolean =>
    state() === 'queued' || state() === 'checking' || state() === 'installing';
  const progressLabel = (): string => {
    switch (state()) {
      case 'queued':
        return 'В очереди на загрузку…';
      case 'checking':
        return 'Проверяем целостность модели…';
      case 'installing':
        return 'Устанавливаем модель…';
      default:
        return 'Скачиваем модель…';
    }
  };
  const failureMessage = (): string => {
    if (props.pack.error()) return props.pack.error();
    return props.pack.task()?.state === 'failed'
      ? 'Не удалось скачать модель. Проверьте сеть и попробуйте снова.'
      : '';
  };

  return (
    <div class="skin-pack-gate" data-testid="skin-model-missing">
      <div class="skin-pack-gate__head">
        <span class="skin-pack-gate__badge" aria-hidden="true">
          <AppGlyph name="download" class="skin-pack-gate__badge-icon" />
        </span>
        <div class="skin-pack-gate__titles">
          <p class="skin-pack-gate__step">Шаг 1 · Подготовка</p>
          <h2 class="skin-pack-gate__title">Скачайте модель анализа кожи</h2>
        </div>
      </div>

      <p class="skin-pack-gate__text">
        <Show
          when={props.pack.offer()}
          fallback="Пакет модели для этой сборки сейчас недоступен. Атлас кожи работает без модели."
        >
          {(offer) => (
            <>
              Для анализа снимка нужна офлайн-модель ({formatByteSize(offer().downloadBytes)}). Она
              сохранится на устройстве и будет работать без сети.
            </>
          )}
        </Show>
      </p>

      <Show when={running()}>
        <div class="skin-pack-gate__progress" role="status" aria-live="polite">
          <div class="skin-pack-gate__progress-row">
            <span>{progressLabel()}</span>
            <Show when={!indeterminate()}>
              <span>{percent()}%</span>
            </Show>
          </div>
          <div class="skin-pack-gate__progress-track" aria-hidden="true">
            <span
              class="skin-pack-gate__progress-fill"
              classList={{ 'skin-pack-gate__progress-fill--indeterminate': indeterminate() }}
              style={
                indeterminate() ? undefined : { '--skin-gate-fill': String(props.pack.fraction()) }
              }
            />
          </div>
        </div>
      </Show>

      <Show when={failureMessage()}>
        {(message) => (
          <p class="skin-pack-gate__error" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <div class="skin-pack-gate__actions">
        <SkinPackOffer pack={props.pack} primary />
        <Show when={props.onOpenAtlas}>
          {(openAtlas) => (
            <button type="button" class="skin-pack-gate__atlas" onClick={() => openAtlas()()}>
              <AppGlyph name="book-open" class="skin-pack-gate__atlas-icon" />
              Атлас кожи
            </button>
          )}
        </Show>
      </div>
    </div>
  );
}
