import { type JSX, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { Button } from '@/components/Button';
import { OverlayDialog } from '@/components/OverlayDialog';
import { ContentDownloadStatus } from '@/features/modules/ContentDownloadStatus';
import { SETTINGS_DOWNLOADS_HASH } from '@/features/settings/settings-routing';
import { visitRoute } from '@/state/app-back';

import './DownloadsQueueModal.css';

/**
 * Live download queue modal opened from the bottom-tray download status pill so the user can
 * inspect progress, pause/resume, prioritize, retry, or cancel transfers without leaving their
 * current screen.
 */
export function DownloadsQueueModal(props: {
  readonly open: boolean;
  readonly onClose: () => void;
}): JSX.Element {
  return (
    <OverlayDialog
      open={props.open}
      title="Очередь загрузок"
      presentation="sheet"
      class="downloads-queue-modal"
      bodyClass="downloads-queue-modal__body"
      headerEnd={
        <Button
          class="downloads-queue-modal__settings"
          variant="icon"
          aria-label="Открыть разделы и настройки загрузок"
          title="Разделы и загрузки"
          data-testid="downloads-queue-modal-settings"
          icon={<AppGlyph name="gear" class="downloads-queue-modal__settings-icon" />}
          onClick={() => {
            visitRoute(SETTINGS_DOWNLOADS_HASH);
            props.onClose();
          }}
        />
      }
      onClose={props.onClose}
    >
      <Show when={props.open}>
        <ContentDownloadStatus />
      </Show>
    </OverlayDialog>
  );
}
