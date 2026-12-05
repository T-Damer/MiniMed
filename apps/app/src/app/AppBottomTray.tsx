import {
  type Accessor,
  createMemo,
  createSignal,
  type JSX,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';

import { Portal } from 'solid-js/web';
import {
  type BottomTrayDownloadSnapshot,
  type BottomTrayStatusPill,
  type InstalledPackProgress,
  resolveBottomTrayStatus,
  summarizeDownloadQueueTasks,
} from '@/app/bottom-tray-state';
import { AppGlyph } from '@/components/AppGlyph';
import { DownloadProgressMark } from '@/components/DownloadProgressMark';
import { formatRecordingDuration } from '@/features/asr/visit-recording';
import { conversationSession } from '@/features/conversations/conversation-session';
import { DownloadsQueueModal } from '@/features/downloads/DownloadsQueueModal';
import { getDownloadQueue } from '@/features/downloads/download-service';
import type { SearchCoreStatus } from '@/features/search/search-core-status';
import { visitRoute } from '@/state/app-back';

/** Portal target inside the left wing of Bottom Bar 2 for opt-in satellite controls (e.g. ClinicalTabsBar). */
export const BOTTOM_TRAY_SLOTS_ID = 'app-bottom-tray-slots';

const DOWNLOAD_REFRESH_MS = 250;

export function AppBottomTray(props: {
  readonly coreStatus: Accessor<SearchCoreStatus | undefined>;
  readonly installedProgress: Accessor<InstalledPackProgress | undefined>;
  readonly recorderEnabled: Accessor<boolean>;
  readonly showFloatingWindowToggle: Accessor<boolean>;
  readonly floatingWindowActive: Accessor<boolean>;
  readonly onToggleFloatingWindow: () => void;
  readonly onRetryCore: () => void;
  readonly onDownloadCore: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const queue = getDownloadQueue();
  const [downloads, setDownloads] = createSignal<BottomTrayDownloadSnapshot>(
    summarizeDownloadQueueTasks(queue.list(), queue.isOnline()),
  );
  const [slotCount, setSlotCount] = createSignal(0);
  const [queueModalOpen, setQueueModalOpen] = createSignal(false);
  let slotsEl: HTMLDivElement | undefined;

  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastRefresh = 0;
    const refresh = (): void => {
      setDownloads(summarizeDownloadQueueTasks(queue.list(), queue.isOnline()));
    };
    const schedule = (): void => {
      if (timer !== undefined) return;
      const wait = Math.max(0, DOWNLOAD_REFRESH_MS - (Date.now() - lastRefresh));
      timer = setTimeout(() => {
        timer = undefined;
        lastRefresh = Date.now();
        refresh();
      }, wait);
    };
    refresh();
    lastRefresh = Date.now();
    onCleanup(queue.subscribe(schedule));
    onCleanup(() => clearTimeout(timer));

    if (slotsEl) {
      const updateSlots = (): void => {
        setSlotCount(slotsEl?.querySelectorAll('button').length ?? 0);
      };
      updateSlots();
      const observer = new MutationObserver(updateSlots);
      observer.observe(slotsEl, { childList: true, subtree: true });
      onCleanup(() => observer.disconnect());
    }
  });

  const statusPill = createMemo<BottomTrayStatusPill | null>(() =>
    resolveBottomTrayStatus({
      coreStatus: props.coreStatus(),
      installedProgress: props.installedProgress(),
      downloads: downloads(),
    }),
  );

  const recordingActive = (): boolean =>
    props.recorderEnabled() && Boolean(conversationSession.recorder());
  const recordingPaused = (): boolean => conversationSession.paused();
  const recordingTime = (): string => formatRecordingDuration(conversationSession.elapsedMs());

  const hasLeftWing = createMemo(
    () => props.showFloatingWindowToggle() || recordingActive() || slotCount() > 0,
  );
  const hasRightWing = createMemo(() => Boolean(statusPill() && statusPill()?.action !== 'none'));

  const handleStatusClick = (pill: BottomTrayStatusPill): void => {
    switch (pill.action) {
      case 'downloads':
        setQueueModalOpen(true);
        break;
      case 'modules':
        visitRoute('#/modules');
        break;
      case 'retry-core':
        props.onRetryCore();
        break;
      case 'download-core':
        props.onDownloadCore();
        break;
      case 'none':
        break;
    }
  };

  return (
    <>
      <div
        class="app-bottom-wing app-bottom-wing--left"
        classList={{ 'app-bottom-wing--empty': !hasLeftWing() }}
        role="toolbar"
        aria-label="Дополнительные действия"
        aria-hidden={!hasLeftWing()}
        data-testid="app-bottom-wing-left"
      >
        <Show when={props.showFloatingWindowToggle()}>
          <button
            type="button"
            class="app-bottom-tray__btn app-bottom-tray__btn--icon"
            data-testid="tray-floating-window-button"
            aria-label={
              props.floatingWindowActive()
                ? 'Вернуть страницу в обычный режим'
                : 'Открыть страницу в маленьком окне'
            }
            title={props.floatingWindowActive() ? 'Вернуть в обычный режим' : 'Маленькое окно'}
            onClick={props.onToggleFloatingWindow}
          >
            <AppGlyph
              name={props.floatingWindowActive() ? 'browsers' : 'frame-corners'}
              class="app-bottom-tray__icon"
            />
          </button>
        </Show>
        <Show when={recordingActive()}>
          <button
            type="button"
            class="app-bottom-tray__btn app-bottom-tray__btn--recorder"
            classList={{
              'app-bottom-tray__btn--recording': !recordingPaused(),
              'app-bottom-tray__btn--paused': recordingPaused(),
            }}
            data-testid="tray-recorder-button"
            aria-label={`${recordingPaused() ? 'Запись на паузе' : 'Идёт запись беседы'}, ${recordingTime()}. Открыть диктофон`}
            title="Открыть запись"
            onClick={() => conversationSession.openWindow()}
          >
            <Show
              when={recordingPaused()}
              fallback={<span class="app-bottom-tray__rec-dot" aria-hidden="true" />}
            >
              <AppGlyph name="pause-fill" class="app-bottom-tray__icon" />
            </Show>
            <span class="app-bottom-tray__time">{recordingTime()}</span>
          </button>
        </Show>

        <div
          id={BOTTOM_TRAY_SLOTS_ID}
          ref={(element) => {
            slotsEl = element;
          }}
          class="app-bottom-tray__slots"
          classList={{ 'app-bottom-tray__slots--empty': slotCount() === 0 }}
        />
      </div>

      <div
        class="app-bottom-dock__bar"
        classList={{ 'app-bottom-dock__bar--status': hasRightWing() }}
      >
        {props.children}
        <div
          class="app-bottom-wing--right"
          classList={{ 'app-bottom-wing--empty': !hasRightWing() }}
          role="toolbar"
          aria-label="Статус загрузки и дополнительные действия"
          aria-hidden={!hasRightWing()}
          data-testid="app-bottom-wing-right"
        >
          <Show when={hasRightWing() && statusPill()}>
            {(pill) => (
              <button
                type="button"
                class="app-bottom-tray__btn app-bottom-tray__btn--status app-bottom-tray__btn--icon"
                classList={{
                  'app-bottom-tray__btn--attention': pill().tone === 'attention',
                  'app-bottom-tray__btn--passive': pill().action === 'none',
                }}
                data-testid="tray-status-button"
                disabled={pill().action === 'none'}
                aria-label={pill().ariaLabel}
                aria-haspopup={pill().action === 'downloads' ? 'dialog' : undefined}
                aria-expanded={pill().action === 'downloads' ? queueModalOpen() : undefined}
                title={pill().ariaLabel}
                onClick={() => handleStatusClick(pill())}
              >
                <Switch>
                  <Match when={pill().markState === 'paused'}>
                    <AppGlyph name="pause-fill" class="app-bottom-tray__icon" />
                  </Match>
                  <Match when={pill().markState === 'download'}>
                    <AppGlyph name="download" class="app-bottom-tray__icon" />
                  </Match>
                  <Match
                    when={
                      pill().markState === 'running' ||
                      pill().markState === 'queued' ||
                      pill().markState === 'failed'
                    }
                  >
                    <DownloadProgressMark
                      class="app-bottom-tray__progress"
                      state={pill().markState as 'running' | 'queued' | 'failed'}
                      progress={pill().progress}
                    />
                  </Match>
                </Switch>
              </button>
            )}
          </Show>
        </div>
      </div>

      <Show when={downloads().running > 0 && downloads().fraction !== null}>
        <Portal>
          <progress
            class="app-download-edge"
            aria-label="Загрузка файлов"
            max={1}
            value={downloads().fraction ?? 0}
          />
        </Portal>
      </Show>
      <DownloadsQueueModal open={queueModalOpen()} onClose={() => setQueueModalOpen(false)} />
    </>
  );
}
