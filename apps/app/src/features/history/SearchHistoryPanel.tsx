import { createEffect, createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import inkPoster from '@/assets/search-ink.jpg';
import { AppGlyph } from '@/components/AppGlyph';
import { ScrollIndicator } from '@/components/ScrollIndicator';
import { searchGroupLabel } from '@/features/search/searchCatalog';
import { hapticFeedback } from '@/state/haptics';
import { createHorizontalGestureManager } from '@/state/horizontal-gesture';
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
  const swipe = createHorizontalGestureManager({
    thresholdPx: 64,
    axisLockPx: 9,
    velocityThresholdPxPerMs: 0.5,
  });
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let trigger: HTMLButtonElement | undefined;
  let scrollBody: HTMLDivElement | undefined;
  /** The press began on the backdrop (not a swipe out of the panel that ended there). */
  let pressedBackdrop = false;
  let swipeMode: 'open' | 'close' | undefined;

  const refresh = (): void => {
    setEntries(loadSearchHistory().slice(0, HISTORY_LIMIT));
  };
  const close = (): void => {
    if (!open() || closing()) return;
    setClosing(true);
    closeTimer = setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, motionMs(CLOSE_DURATION_MS));
  };
  useHistoryLayer(() => open() && !closing(), close);
  // Scale the live screen rather than a screenshot; keep its scroll position and controls intact.
  createEffect(() => {
    const root = document.documentElement;
    const expanded = open() && !closing();
    if (expanded) root.style.setProperty('--history-reveal-origin', `${window.scrollY}px`);
    if (open()) root.style.setProperty('--history-reveal-art', `url("${inkPoster}")`);
    else root.style.removeProperty('--history-reveal-art');
    root.classList.toggle('search-history-reveal', expanded);
    root.classList.toggle('search-history-reveal-surface', open());
    document.body.classList.toggle('search-history-reveal-surface', open());
  });
  createEffect(() => {
    if (!open()) return;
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
  const handlePointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' || !(event.target instanceof Element)) return;
    if (open()) {
      if (!event.target.closest('.search-history-panel')) return;
      swipeMode = 'close';
    } else {
      if (event.clientX > HISTORY_EDGE_WIDTH_PX || !event.target.closest('.search-home')) return;
      swipeMode = 'open';
    }
    swipe.start(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  };
  const handlePointerMove = (event: PointerEvent): void => {
    if (!swipeMode) return;
    const direction = swipe.move(event.pointerId, event.clientX, event.clientY, event.timeStamp);
    if (!direction) {
      if (!swipe.active()) swipeMode = undefined;
      return;
    }
    const mode = swipeMode;
    swipeMode = undefined;
    if (mode === 'close' && direction === 'left') {
      close();
      hapticFeedback('light');
      return;
    }
    if (mode === 'open' && direction === 'right') {
      setOpen(true);
      hapticFeedback('medium');
    }
  };
  const clearSwipe = (event?: PointerEvent): void => {
    swipe.end(event?.pointerId);
    swipeMode = undefined;
  };

  onMount(() => {
    refresh();
    window.addEventListener(SEARCH_HISTORY_EVENT, refresh);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', clearSwipe, { passive: true });
    window.addEventListener('pointercancel', clearSwipe, { passive: true });
  });
  onCleanup(() => {
    window.removeEventListener(SEARCH_HISTORY_EVENT, refresh);
    window.removeEventListener('keydown', handleKeyDown);
    window.removeEventListener('pointerdown', handlePointerDown);
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', clearSwipe);
    window.removeEventListener('pointercancel', clearSwipe);
    if (closeTimer) clearTimeout(closeTimer);
    document.documentElement.classList.remove(
      'search-history-reveal',
      'search-history-reveal-surface',
    );
    document.documentElement.style.removeProperty('--history-reveal-origin');
    document.documentElement.style.removeProperty('--history-reveal-art');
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

      <Show when={open()}>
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
              <div class="search-history-panel__scroll">
                <div class="search-history-panel-body" ref={scrollBody}>
                  <Show
                    when={entries().length > 0}
                    fallback={<p class="search-history-panel-empty">Нет недавних запросов</p>}
                  >
                    <ol class="search-history-panel__list">
                      <For each={entries()}>
                        {(entry) => (
                          <li class="search-history-panel__entry">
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
