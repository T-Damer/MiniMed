import { createSignal, type JSX, onCleanup, onMount, Show } from 'solid-js';

import { isAskAiActionVisible } from '@/features/ask-ai/ask-ai-config';
import { captureActiveReaderContext } from '@/features/ask-ai/ask-ai-context';
import { openAskAiForExcerpt } from '@/features/ask-ai/ask-ai-state';
import {
  type HighlightPopupPlacement,
  highlightPopupPlacement,
} from '@/features/library/highlight-popup-placement';
import { UserHighlightPopup } from '@/features/library/UserHighlightPopup';
import { openReaderDictionary } from '@/features/reader-dictionary/reader-dictionary-state';
import {
  cleanSelection,
  looksLikeRussianAdjective,
} from '@/features/reader-dictionary/selection-term';

interface LookupPopup {
  readonly x: number;
  readonly y: number;
  readonly placement: HighlightPopupPlacement;
  readonly text: string;
  readonly contextPhrase?: string;
}

/** Captures the adjacent following (or preceding) word when selecting a Russian adjective so the dictionary can resolve meaning in context. */
function adjacentContextPhrase(range: Range, selected: string): string | undefined {
  if (selected.includes(' ') || !looksLikeRussianAdjective(selected)) return undefined;
  const container = range.endContainer;
  if (container.nodeType !== Node.TEXT_NODE) return undefined;
  const full = container.textContent ?? '';
  const after = full.slice(range.endOffset, range.endOffset + 48);
  const nextWord = /^\s+([а-яёa-z-]{3,32})/iu.exec(after)?.[1];
  if (nextWord) return `${selected} ${nextWord}`;
  const before = full.slice(Math.max(0, range.startOffset - 48), range.startOffset);
  const prevWord = /([а-яёa-z-]{3,32})\s+$/iu.exec(before)?.[1];
  if (prevWord) return `${prevWord} ${selected}`;
  return undefined;
}

function isTouchPrimary(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
}

/** The popup for the selection inside `surface`, or `null` when it is not a word or short phrase. */
function popupForSelection(surface: HTMLElement): LookupPopup | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!surface.contains(range.commonAncestorContainer)) return null;
  const text = cleanSelection(selection.toString());
  if (!text) return null;
  const rect = range.getBoundingClientRect();
  const placement = highlightPopupPlacement(
    rect,
    window.visualViewport?.height ?? window.innerHeight,
    isTouchPrimary(),
  );
  const contextPhrase = adjacentContextPhrase(range, text);
  return {
    x: rect.left + rect.width / 2,
    y: placement === 'above' ? rect.top : rect.bottom,
    placement,
    text,
    ...(contextPhrase ? { contextPhrase } : {}),
  };
}

/**
 * The selection menu of a reader that cannot mark text (the PDF text layer, official documents
 * other than clinical recommendations): one action, «Найти в словаре». Readers that do highlight
 * carry the same action in their own popup, so only one menu is ever open.
 */
export function ReaderSelectionLookup(props: {
  readonly surface: () => HTMLElement | undefined;
}): JSX.Element {
  const [popup, setPopup] = createSignal<LookupPopup | null>(null);

  onMount(() => {
    let frame: number | undefined;
    const refresh = (): void => {
      frame = undefined;
      const surface = props.surface();
      setPopup(surface ? popupForSelection(surface) : null);
    };
    const schedule = (): void => {
      if (frame === undefined) frame = requestAnimationFrame(refresh);
    };
    document.addEventListener('selectionchange', schedule);
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    onCleanup(() => {
      document.removeEventListener('selectionchange', schedule);
      window.removeEventListener('scroll', schedule, { capture: true });
      if (frame !== undefined) cancelAnimationFrame(frame);
    });
  });

  return (
    <Show when={popup()}>
      {(current) => (
        <UserHighlightPopup
          x={current().x}
          y={current().y}
          placement={current().placement}
          onClose={() => setPopup(null)}
          onLookup={() => {
            openReaderDictionary(current().text, { contextPhrase: current().contextPhrase });
            document.getSelection()?.removeAllRanges();
            setPopup(null);
          }}
          onAskAi={
            isAskAiActionVisible()
              ? () => {
                  const captured = captureActiveReaderContext(current().text, {
                    surface: props.surface(),
                  });
                  openAskAiForExcerpt({
                    excerpt: current().text,
                    ...captured,
                  });
                  document.getSelection()?.removeAllRanges();
                  setPopup(null);
                }
              : undefined
          }
        />
      )}
    </Show>
  );
}
