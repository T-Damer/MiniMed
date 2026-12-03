import { createSignal, For, type JSX, onMount, Show } from 'solid-js';

import { AppGlyph } from '@/components/AppGlyph';
import { NavBack } from '@/components/NavBack';
import { LINE_WIDTHS } from '@/components/SkeletonLines';
import { readStoredOutlineWidthPx } from '@/features/library/document-reader-outline';
import { navigateBack } from '@/state/app-back';

import './page-skeleton.css';

export { SkeletonLines } from '@/components/SkeletonLines';

export type PageSkeletonVariant = 'page' | 'reader';

const PAGE_ROW_WIDTHS: readonly { readonly title: number; readonly meta: number }[] = [
  { title: 54, meta: 36 },
  { title: 68, meta: 44 },
  { title: 48, meta: 32 },
];

const OUTLINE_ITEM_WIDTHS: readonly { readonly width: number; readonly nested?: boolean }[] = [
  { width: 72 },
  { width: 88, nested: true },
  { width: 64, nested: true },
  { width: 80 },
  { width: 76, nested: true },
  { width: 58, nested: true },
  { width: 68 },
  { width: 84, nested: true },
];

/** Placeholder items inside the reader's left table-of-contents sidebar while a document loads. */
export function PageSkeletonOutline(): JSX.Element {
  return (
    <div class="page-skeleton__outline-list" aria-hidden="true">
      <span class="page-skeleton__bar page-skeleton__outline-heading" />
      <For each={OUTLINE_ITEM_WIDTHS}>
        {(item) => (
          <div
            class="page-skeleton__outline-row"
            classList={{ 'page-skeleton__outline-row--nested': Boolean(item.nested) }}
          >
            <span
              class="page-skeleton__bar page-skeleton__outline-bar"
              style={{ width: `${item.width}%` }}
            />
          </div>
        )}
      </For>
    </div>
  );
}

/**
 * The page under a header while it loads: a title bar, a meta bar and a few lines of text, drawn on
 * the reader's own paper so the real page replaces it without the layout moving. Quiet bars with one
 * soft sweep (a transform); with animations off they simply stay.
 */
export function PageSkeletonBody(props: {
  readonly lines?: number;
  /** A status line above the bars (why the page waits). */
  readonly notice?: JSX.Element;
}): JSX.Element {
  return (
    <article class="page-skeleton__paper" aria-hidden="true" data-testid="page-skeleton-body">
      {props.notice ? <div class="page-skeleton__notice">{props.notice}</div> : null}
      <span class="page-skeleton__bar page-skeleton__bar--title" />
      <span class="page-skeleton__bar page-skeleton__bar--meta" />
      <div class="page-skeleton__lines">
        <For each={LINE_WIDTHS.slice(0, props.lines ?? LINE_WIDTHS.length)}>
          {(width) => <span class="page-skeleton__bar" style={{ width: `${width}%` }} />}
        </For>
      </div>
    </article>
  );
}

/**
 * A whole screen while its code or data loads.
 * - `variant="reader"` (or mounted inside `.app-view--document-read`): edge-to-edge reader chrome,
 *   desktop left TOC sidebar skeleton, and lined paper body so nothing jumps when the reader opens.
 * - `variant="page"` (default for regular routes): clean back button + title row and surface cards
 *   that fit inside the standard padded page without looking like a floating mini-reader.
 */
export function PageSkeleton(props: {
  /** Where back leads when nothing app-owned lies below this screen. */
  readonly fallbackHash?: string;
  /** A status line between the header row and the bars (why the page waits). */
  readonly notice?: JSX.Element;
  /** Explicit layout shape; defaults to `'page'` unless mounted inside a reader route container. */
  readonly variant?: PageSkeletonVariant;
}): JSX.Element {
  const [detectedReader, setDetectedReader] = createSignal(false);
  let rootElement: HTMLDivElement | undefined;

  onMount(() => {
    if (
      !props.variant &&
      rootElement?.closest('.app-view--document-read, .app-main--document-read')
    ) {
      setDetectedReader(true);
    }
  });

  const isReader = (): boolean =>
    props.variant === 'reader' || (!props.variant && detectedReader());

  const outlineWidthStyle = (): JSX.CSSProperties | undefined => {
    const width = readStoredOutlineWidthPx();
    return width !== undefined
      ? ({ '--outline-column-width': `${width}px` } as JSX.CSSProperties)
      : undefined;
  };

  return (
    <Show
      when={isReader()}
      fallback={
        <div
          ref={(element) => {
            rootElement = element;
          }}
          class="page-skeleton page-skeleton--page"
          role="status"
          aria-live="polite"
          aria-busy="true"
          aria-label="Загрузка страницы"
        >
          <header class="page-skeleton__page-header">
            <div class="page-skeleton__header">
              <NavBack
                class="page-skeleton__page-back"
                aria-label="Назад"
                onClick={() => navigateBack(props.fallbackHash ?? '#/search')}
              />
              <span class="page-skeleton__bar page-skeleton__bar--heading" aria-hidden="true" />
            </div>
            <Show when={props.notice}>
              <div class="page-skeleton__notice">{props.notice}</div>
            </Show>
          </header>
          <div class="page-skeleton__surface" aria-hidden="true" data-testid="page-skeleton-body">
            <div class="page-skeleton__card page-skeleton__card--rows">
              <For each={PAGE_ROW_WIDTHS}>
                {(row) => (
                  <div class="page-skeleton__row">
                    <span class="page-skeleton__avatar" />
                    <div class="page-skeleton__row-lines">
                      <span
                        class="page-skeleton__bar page-skeleton__bar--row-title"
                        style={{ width: `${row.title}%` }}
                      />
                      <span
                        class="page-skeleton__bar page-skeleton__bar--row-meta"
                        style={{ width: `${row.meta}%` }}
                      />
                    </div>
                  </div>
                )}
              </For>
            </div>
            <div class="page-skeleton__card">
              <span class="page-skeleton__bar page-skeleton__bar--card-title" />
              <div class="page-skeleton__lines">
                <For each={LINE_WIDTHS.slice(0, 3)}>
                  {(width) => <span class="page-skeleton__bar" style={{ width: `${width}%` }} />}
                </For>
              </div>
            </div>
          </div>
        </div>
      }
    >
      <div
        ref={(element) => {
          rootElement = element;
        }}
        class="page-skeleton page-skeleton--reader document-overlay-layout"
        style={outlineWidthStyle()}
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label="Загрузка страницы"
      >
        <aside class="page-skeleton__outline" aria-hidden="true">
          <PageSkeletonOutline />
        </aside>
        <div class="document-page__main">
          <header class="page-skeleton__chrome">
            <NavBack
              class="page-skeleton__back"
              aria-label="Назад"
              onClick={() => navigateBack(props.fallbackHash ?? '#/search')}
              icon={<AppGlyph name="arrow-left" class="page-skeleton__back-icon" />}
            />
            <button
              type="button"
              class="page-skeleton__toggle"
              aria-hidden="true"
              tabIndex={-1}
              disabled
            >
              <AppGlyph name="menu" class="page-skeleton__toggle-icon" />
            </button>
            <span class="page-skeleton__bar page-skeleton__bar--crumb" aria-hidden="true" />
          </header>
          <PageSkeletonBody notice={props.notice} />
        </div>
      </div>
    </Show>
  );
}
