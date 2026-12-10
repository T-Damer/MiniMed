import {
  type Accessor,
  createMemo,
  createSignal,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { formatRecordingDuration } from '@/features/asr/visit-recording';
import { conversationSession } from '@/features/conversations/conversation-session';

/** Portal target inside the left wing of Bottom Bar 2 for opt-in satellite controls (e.g. ClinicalTabsBar). */
export const BOTTOM_TRAY_SLOTS_ID = 'app-bottom-tray-slots';

const [bottomTraySlots, setBottomTraySlots] = createSignal<HTMLElement>();

export { bottomTraySlots };

export function AppBottomTray(props: {
  readonly recorderEnabled: Accessor<boolean>;
  readonly showFloatingWindowToggle?: Accessor<boolean>;
  readonly floatingWindowActive?: Accessor<boolean>;
  readonly onToggleFloatingWindow?: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const [slotCount, setSlotCount] = createSignal(0);
  let slotsEl: HTMLDivElement | undefined;

  onMount(() => {
    if (slotsEl) {
      setBottomTraySlots(slotsEl);
      onCleanup(() => {
        if (bottomTraySlots() === slotsEl) setBottomTraySlots(undefined);
      });
      const updateSlots = (): void => {
        setSlotCount(slotsEl?.querySelectorAll('button').length ?? 0);
      };
      updateSlots();
      const observer = new MutationObserver(updateSlots);
      observer.observe(slotsEl, { childList: true, subtree: true });
      onCleanup(() => observer.disconnect());
    }
  });

  const recordingActive = (): boolean =>
    props.recorderEnabled() && Boolean(conversationSession.recorder());
  const recordingPaused = (): boolean => conversationSession.paused();
  const recordingTime = (): string => formatRecordingDuration(conversationSession.elapsedMs());
  const showFloatingToggle = (): boolean => Boolean(props.showFloatingWindowToggle?.());
  const floatingActive = (): boolean => Boolean(props.floatingWindowActive?.());

  const hasLeftWing = createMemo(
    () => showFloatingToggle() || recordingActive() || slotCount() > 0,
  );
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
        <Show when={showFloatingToggle()}>
          <button
            type="button"
            class="app-bottom-tray__btn app-bottom-tray__btn--icon"
            classList={{ 'app-bottom-tray__btn--active': floatingActive() }}
            data-testid="tray-floating-window-button"
            aria-label={
              floatingActive()
                ? 'Вернуть страницу в обычный режим'
                : 'Открыть страницу в маленьком окне'
            }
            title={floatingActive() ? 'Вернуть в обычный режим' : 'Маленькое окно'}
            onClick={() => props.onToggleFloatingWindow?.()}
          >
            <AppGlyph
              name={floatingActive() ? 'browsers' : 'frame-corners'}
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

      <div class="app-bottom-dock__bar">{props.children}</div>
    </>
  );
}
