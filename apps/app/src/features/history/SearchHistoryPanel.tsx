import {
  batch,
  createEffect,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { AppGlyph } from '@/components/AppGlyph';
import { ScrollIndicator } from '@/components/ScrollIndicator';
import { searchGroupLabel } from '@/features/search/searchCatalog';
import { hapticFeedback } from '@/state/haptics';
import { setHistoryRevealVisible } from '@/state/history-reveal';
import {
  createHorizontalGestureManager,
  isHorizontalSwipeBlockedTarget,
} from '@/state/horizontal-gesture';
import { motionMs } from '@/state/motion';
import {
  loadSearchHistory,
  SEARCH_HISTORY_EVENT,
  type SearchHistoryEntry,
} from '@/state/search-history';
import { useHistoryLayer } from '@/state/use-history-layer';
import { RELEASE_VERSION } from '../../../../../release';
import '@/features/history/search-history-reveal.css';

const HISTORY_LIMIT = 12;
const CLOSE_DURATION_MS = 240;
const HISTORY_EDGE_WIDTH_PX = 52;
/** Full-screen swipes outside the left edge need clearer horizontal intent so vertical scroll never stalls. */
const FULLSCREEN_AXIS_LOCK_PX = 14;
const FULLSCREEN_HORIZONTAL_RATIO = 1.45;

interface SearchHistoryPanelProps {
  readonly onReplay: (entry: SearchHistoryEntry) => void;
  /** While set, the button in the history position is a back arrow that runs this instead. */
  readonly back?: { readonly label: string; readonly onBack: () => void } | undefined;
}

const SCOPE_LABELS: Readonly<Record<SearchHistoryEntry['scope'], string>> = {
  diagnosis: 'Клинический разбор',
  guidelines: 'Клинические рекомендации',
  medications: 'Препараты',
  legal: 'Нормативные документы',
  all: 'Все источники',
  personal: 'Ваши данные',
  conditions: 'МКБ и состояния',
  icd11: 'МКБ-11',
  calculators: 'Калькуляторы',
  assessments: 'Опросники',
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Date, result count and scope in plain words; the retrieval mode is an internal detail. */
function entryMeta(entry: SearchHistoryEntry): string {
  const scope = entry.specialty
    ? `${SCOPE_LABELS[entry.scope]} / ${searchGroupLabel(entry.scope, entry.specialty)}`
    : SCOPE_LABELS[entry.scope];
  return `${formatDate(entry.createdAt)} · Результаты: ${entry.resultCount} · ${scope}`;
}

export function SearchHistoryPanel(props: SearchHistoryPanelProps): JSX.Element {
  const [entries, setEntries] = createSignal<readonly SearchHistoryEntry[]>([]);
  const [open, setOpen] = createSignal(false);
  const [closing, setClosing] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const visible = () => open() || dragging() || closing();
  const swipe = createHorizontalGestureManager({
    thresholdPx: 5,
    axisLockPx: 5,
    velocityThresholdPxPerMs: 0.5,
  });
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let trigger: HTMLButtonElement | undefined;
  let scrollBody: HTMLDivElement | undefined;
  /** The press began on the backdrop (not a swipe out of the panel that ended there). */
  let pressedBackdrop = false;
  let swipeMode: 'open' | 'close' | undefined;
  let startX = 0;
  let startY = 0;
  let startedAt = 0;
  let dragWidth = 1;
  let fraction = 0;
  let dragStartFraction = 0;
  let pointerId: number | undefined;
  let frame = 0;
  let dragTargets: HTMLElement[] = [];
  const clearDragStyles = (): void => {
    for (const element of dragTargets) element.style.removeProperty('--history-reveal-fraction');
    dragTargets = [];
  };

  const refresh = (): void => {
    setEntries(loadSearchHistory().slice(0, HISTORY_LIMIT));
  };
  const settleClosed = (): void => {
    if (closing()) return;
    setClosing(true);
    closeTimer = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, motionMs(CLOSE_DURATION_MS) + 32);
  };
  const close = (): void => {
    if (open()) settleClosed();
  };
  useHistoryLayer(() => open() && !closing(), close);
  // Scale the live screen rather than a screenshot; keep its scroll position and controls intact.
  createEffect(() => {
    const root = document.documentElement;
    setHistoryRevealVisible(visible());
    const expanded = open() && !closing();
    if (visible() && !root.classList.contains('search-history-reveal-surface')) {
      root.style.setProperty('--history-reveal-origin', `${window.scrollY}px`);
    }

    root.classList.toggle('search-history-reveal', expanded);
    root.classList.toggle('search-history-reveal-surface', visible());
    root.classList.toggle('search-history-reveal-dragging', dragging());
    document.body.classList.toggle('search-history-reveal-surface', visible());
  });
  createEffect(() => {
    // Inert only after the opening gesture ends: changing its touch target mid-gesture cancels it.
    if (!open() && !closing()) return;
    const targets = [
      document.querySelector<HTMLElement>('.app-shell'),
      document.querySelector<HTMLElement>('.app-bottom-dock'),
    ].filter((element): element is HTMLElement => element !== null);
    const changed = targets.filter((element) => !element.inert);
    for (const element of changed) element.inert = true;
    queueMicrotask(() =>
      document
        .querySelector<HTMLElement>('.search-history-panel--reveal')
        ?.focus({ preventScroll: true }),
    );
    onCleanup(() => {
      for (const element of changed) element.inert = false;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });
  });
  const handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  const handleTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 1 || closing() || !(event.target instanceof Element)) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    if (open()) {
      if (!event.target.closest('.search-history-drawer-backdrop--reveal')) return;
      swipeMode = 'close';
    } else {
      if (props.back || !event.target.closest('.search-home')) return;
      if (isHorizontalSwipeBlockedTarget(event.target)) return;
      swipeMode = 'open';
    }
    pointerId = touch.identifier;
    startX = touch.clientX;
    startY = touch.clientY;
    startedAt = event.timeStamp;
    dragWidth = Math.min(
      22 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      window.innerWidth * 0.8,
    );
    swipe.start(touch.identifier, touch.clientX, touch.clientY, event.timeStamp);
    // Only an edge/menu gesture needs a non-passive move listener; ordinary scrolling stays native.
    window.addEventListener('touchmove', handleTouchMove, { passive: false, capture: true });
  };
  const paintDrag = (): void => {
    frame = 0;
    // A portal mounted by the first opening move may join one task later.
    if (!dragTargets.some((element) => element.matches('.search-history-panel--reveal'))) {
      const panel = document.querySelector<HTMLElement>('.search-history-panel--reveal');
      if (panel) dragTargets.push(panel);
    }
    // The value is non-inherited and scoped to the moving layers. Updating the root variable
    // invalidated style across the entire live page on every touch frame.
    for (const element of dragTargets) {
      element.style.setProperty('--history-reveal-fraction', String(fraction));
    }
  };
  const stopTracking = (): void => {
    swipe.end(pointerId);
    pointerId = undefined;
    swipeMode = undefined;
    window.removeEventListener('touchmove', handleTouchMove, true);
  };
  const handleTouchMove = (event: TouchEvent): void => {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === pointerId);
    if (!swipeMode || !touch) return;
    if (!dragging()) {
      if (swipeMode === 'open' && startX > HISTORY_EDGE_WIDTH_PX) {
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (Math.hypot(dx, dy) < FULLSCREEN_AXIS_LOCK_PX) return;
        if (dx <= 0 || absX <= absY * FULLSCREEN_HORIZONTAL_RATIO) {
          stopTracking();
          return;
        }
      }
      const direction = swipe.move(touch.identifier, touch.clientX, touch.clientY, event.timeStamp);
      if (!direction) {
        if (!swipe.active()) stopTracking();
        return;
      }
      if (
        (swipeMode === 'open' && direction !== 'right') ||
        (swipeMode === 'close' && direction !== 'left')
      ) {
        stopTracking();
        return;
      }
      // Opening competes with the home's native carousel. Closing is already over an inert page:
      // touch-action permits vertical list scroll only, so an axis-locked horizontal swipe can
      // close even if Chromium marked the event non-cancelable after a previous vertical fling.
      if (!event.cancelable && swipeMode === 'open') {
        stopTracking();
        return;
      }
      // Interrupt an opening animation at its displayed position, not its eventual endpoint.
      const shell = document.querySelector('.app-shell');
      dragStartFraction =
        swipeMode === 'close' && shell
          ? window.matchMedia('(min-width: 60rem)').matches
            ? 1
            : Math.max(0, Math.min(1, shell.getBoundingClientRect().left / dragWidth))
          : 0;
      fraction = dragStartFraction;
      setDragging(true);
      dragTargets = Array.from(
        document.querySelectorAll<HTMLElement>(
          '.app-shell, .app-bottom-dock, .search-history-panel--reveal',
        ),
      );
      paintDrag();
    }
    if (event.cancelable) event.preventDefault();
    const offset = (touch.clientX - startX) / dragWidth;
    fraction = Math.max(0, Math.min(1, dragStartFraction + offset));
    if (!frame) frame = requestAnimationFrame(paintDrag);
  };
  const clearSwipe = (event: TouchEvent): void => {
    const touch = Array.from(event.changedTouches).find((item) => item.identifier === pointerId);
    if (!touch) return;
    if (dragging()) {
      if (event.cancelable) event.preventDefault();
      cancelAnimationFrame(frame);
      paintDrag();
      const delta = touch.clientX - startX;
      const fast =
        Math.abs(delta) >= 24 && Math.abs(delta) / Math.max(1, event.timeStamp - startedAt) >= 0.5;
      const commit =
        event.type !== 'touchcancel' &&
        (swipeMode === 'open'
          ? fraction >= 0.35 || (fast && delta > 0)
          : fraction <= 0.65 || (fast && delta < 0));
      batch(() => {
        if (swipeMode === 'open' && commit) setOpen(true);
        else if ((swipeMode === 'open' && !commit) || (swipeMode === 'close' && commit))
          settleClosed();
        setDragging(false);
        clearDragStyles();
      });
      if (commit) hapticFeedback(swipeMode === 'open' ? 'medium' : 'light');
    }
    stopTracking();
  };

  onMount(() => {
    refresh();
    window.addEventListener(SEARCH_HISTORY_EVENT, refresh);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('touchstart', handleTouchStart, { passive: true, capture: true });
    window.addEventListener('touchend', clearSwipe, { passive: false, capture: true });
    window.addEventListener('touchcancel', clearSwipe, { passive: true, capture: true });
  });
  onCleanup(() => {
    window.removeEventListener(SEARCH_HISTORY_EVENT, refresh);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('touchstart', handleTouchStart, true);
    window.removeEventListener('touchend', clearSwipe, true);
    window.removeEventListener('touchcancel', clearSwipe, true);
    stopTracking();
    setHistoryRevealVisible(false);
    cancelAnimationFrame(frame);
    if (closeTimer) clearTimeout(closeTimer);
    document.documentElement.classList.remove(
      'search-history-reveal',
      'search-history-reveal-surface',
      'search-history-reveal-dragging',
    );
    clearDragStyles();
    document.documentElement.style.removeProperty('--history-reveal-origin');
    document.body.classList.remove('search-history-reveal-surface');
  });

  return (
    <>
      <button
        class="search-history-fab"
        ref={trigger}
        type="button"
        data-search-back={props.back ? '' : undefined}
        aria-label={
          props.back
            ? props.back.label
            : open()
              ? 'Скрыть историю поиска'
              : 'Показать историю поиска'
        }
        aria-expanded={props.back ? undefined : open()}
        onClick={() => {
          if (props.back) props.back.onBack();
          else if (open()) close();
          else setOpen(true);
        }}
      >
        {/* Both icons share one grid cell, so the swap cross-fades without moving anything. */}
        <AppGlyph
          name="history"
          class={`search-history-fab__glyph${props.back ? ' search-history-fab__glyph--off' : ''}`}
        />
        <AppGlyph
          name="arrow-left"
          class={`search-history-fab__glyph${props.back ? '' : ' search-history-fab__glyph--off'}`}
        />
      </button>

      <Show when={visible()}>
        <Portal>
          {/* biome-ignore lint/a11y/noStaticElementInteractions: the dimmed area outside the drawer; Escape and browser Back are the keyboard path. */}
          <div
            class="search-history-drawer-backdrop search-history-drawer-backdrop--reveal"
            classList={{ closing: closing() }}
            role="presentation"
            // On click, not pointerdown: the closing backdrop stops catching pointers at once, so a
            // close on pointerdown let the same tap's click land on the search page underneath.
            onPointerDown={(event) => {
              pressedBackdrop = event.target === event.currentTarget;
            }}
            onClick={(event) => {
              if (pressedBackdrop && event.target === event.currentTarget) close();
            }}
          >
            <aside
              class="search-history-panel search-history-panel--reveal"
              aria-label="Недавние поисковые запросы"
              tabIndex={-1}
            >
              <div class="search-history-panel__status" aria-hidden="true" />
              <div class="search-history-panel__heading">
                Недавние запросы
                <button
                  type="button"
                  class="search-history-panel__close"
                  aria-label="Закрыть историю"
                  onClick={close}
                >
                  <AppGlyph name="close" class="search-history-panel__close-icon" />
                </button>
              </div>
              <div class="search-history-panel__scroll">
                <div class="search-history-panel-body" ref={scrollBody}>
                  <Show
                    when={entries().length > 0}
                    fallback={<p class="search-history-panel-empty">Нет недавних запросов</p>}
                  >
                    <ol class="search-history-panel__list">
                      <For each={entries()}>
                        {(entry) => (
                          <li class="search-history-panel__entry search-history-panel__entry--depth">
                            <button
                              class="search-history-panel-replay"
                              type="button"
                              title={entry.query}
                              onClick={() => {
                                props.onReplay(entry);
                                close();
                              }}
                            >
                              <strong class="search-history-panel-replay__query">
                                {entry.query}
                              </strong>
                              <small class="search-history-panel-replay__meta">
                                {entryMeta(entry)}
                              </small>
                            </button>
                          </li>
                        )}
                      </For>
                    </ol>
                  </Show>
                </div>

                <ScrollIndicator
                  target={() => scrollBody}
                  class="search-history-panel__scroll-indicator"
                />
              </div>
              <footer class="search-history-panel-footer">
                <span class="search-history-panel-footer__version">v{RELEASE_VERSION}</span>
              </footer>
            </aside>
          </div>
        </Portal>
      </Show>
    </>
  );
}
