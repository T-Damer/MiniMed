import { type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import { fullDownloadLabel } from './full-download';
import { useFullDownload } from './use-full-download';

import './full-download-offer.css';

/**
 * «Скачать всё» in Settings → Загрузки: every content module plus the meaning-search model, the
 * image packs left out. The same choice the first launch offers; nothing runs until it is tapped.
 */
export function FullDownloadOffer(props: {
  readonly onContentChanged: () => Promise<void>;
}): JSX.Element {
  const download = useFullDownload(
    props.onContentChanged,
    () => true,
    () => true,
  );
  const label = () => {
    const plan = download.plan();
    if (plan && plan.pending.length === 0 && plan.failed.length > 0 && !download.active()) {
      return `Повторить · Скачать всё (${plan.failed.length})`;
    }
    return fullDownloadLabel(plan, download.active(), download.paused());
  };
  const complete = () => {
    const plan = download.plan();
    return (
      plan !== undefined &&
      plan.pending.length === 0 &&
      plan.failed.length === 0 &&
      plan.modelBytes === 0
    );
  };
  return (
    <Show when={!download.failed()}>
      <section class="full-download-offer paper-card" data-testid="full-download-offer">
        <Show
          when={!complete()}
          fallback={
            <p class="full-download-offer__note">
              Все разделы справочников и поиск по смыслу уже скачаны на устройство.
            </p>
          }
        >
          <Button
            class="full-download-offer__button"
            variant="primary"
            disabled={download.plan() === undefined || download.active()}
            icon={
              <Show when={download.active()} fallback={<AppGlyph name="download" />}>
                <Show
                  when={download.paused()}
                  fallback={<DownloadProgressMark state="running" progress={null} />}
                >
                  <AppGlyph name="pause" />
                </Show>
              </Show>
            }
            onClick={() => void download.start()}
          >
            {label()}
          </Button>
          <p class="full-download-offer__note">Рекомендуем: справочники и поиск по жалобам</p>
        </Show>
      </section>
    </Show>
  );
}
