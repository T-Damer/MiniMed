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

/**
 * Horizontal flanking wings around the primary bottom navigation bar ("Bottom Bar 2"):
 * - Left wing appears ONLY when an active recording or multi-tab switcher is present.
 * - Right wing appears ONLY when a download/indexing/core status indicator or floating-window
 *   toggle is needed.
 * - In the idle state, neither wing renders so the primary capsule stays uncluttered.
 */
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
  const [rightWingAboveNav, setRightWingAboveNav] = createSignal(false);
  let slotsEl: HTMLDivElement | undefined;
  let rightWingEl: HTMLDivElement | undefined;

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
        setSlotCount(slotsEl?.childElementCount ?? 0);
      };
      updateSlots();
      const observer = new MutationObserver(updateSlots);
      observer.observe(slotsEl, { childList: true });
      onCleanup(() => observer.disconnect());
    }

    const wing = rightWingEl;
    const dock = wing?.parentElement;
    const nav = dock?.querySelector<HTMLElement>('.app-bottom-dock__nav');
    if (wing && dock && nav) {
      // Keep the circular wing intact even when a six-tab bar leaves too little room beside it.
      const widths = new Map<Element, number>();
      let frame: number | undefined;
      const observer = new ResizeObserver((entries) => {
        for (const entry of entries) {
          widths.set(entry.target, entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width);
        }
        const dockWidth = widths.get(dock);
        const navWidth = widths.get(nav);
        const wingWidth = widths.get(wing);
        if (dockWidth === undefined || navWidth === undefined || wingWidth === undefined) return;
        const gap = Number.parseFloat(getComputedStyle(dock).columnGap) || 0;
        const available = (dockWidth - navWidth) / 2 - gap;
        if (frame !== undefined) cancelAnimationFrame(frame);
        // ResizeObserver already has the measurements; publish the layout change in the next frame.
        frame = requestAnimationFrame(() => {
          frame = undefined;
          setRightWingAboveNav(wingWidth > 0 && wingWidth > available);
        });
      });
      observer.observe(dock, { box: 'border-box' });
      observer.observe(nav, { box: 'border-box' });
      observer.observe(wing, { box: 'border-box' });
      onCleanup(() => {
        observer.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
      });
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

  const hasLeftWing = createMemo(() => recordingActive() || slotCount() > 0);
  const hasRightWing = createMemo(() => Boolean(statusPill()) || props.showFloatingWindowToggle());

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
        aria-label="Активная запись и вкладки"
        aria-hidden={!hasLeftWing()}
        data-testid="app-bottom-wing-left"
      >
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

      {props.children}

      <div
        ref={(element) => {
          rightWingEl = element;
        }}
        class="app-bottom-wing app-bottom-wing--right"
        classList={{
          'app-bottom-wing--empty': !hasRightWing(),
          'app-bottom-wing--above-nav': rightWingAboveNav(),
        }}
        role="toolbar"
        aria-label="Статус загрузки и дополнительные действия"
        aria-hidden={!hasRightWing()}
        data-testid="app-bottom-wing-right"
      >
        <Show when={statusPill()}>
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
              <Show when={(pill().badgeCount ?? 0) > 1}>
                <span class="app-bottom-tray__badge" aria-hidden="true">
                  {pill().badgeCount}
                </span>
              </Show>
            </button>
          )}
        </Show>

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
      </div>

      <DownloadsQueueModal open={queueModalOpen()} onClose={() => setQueueModalOpen(false)} />
    </>
  );
}
