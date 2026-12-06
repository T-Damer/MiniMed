import {
  createComputed,
  createEffect,
  createMemo,
  createRoot,
  createSignal,
  For,
  getOwner,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from 'solid-js';

import { RetainedNodeCache } from '@/components/retained-node-cache';
import { chunkLayoutRows, type LayoutColumnCount, layoutColumnCount } from '@/state/layout-columns';

interface LayoutVirtualizedGridProps<T> {
  readonly data: readonly T[];
  readonly bufferSize?: number;
  /** Expected row height; a close estimate stops rows from jumping as they are first measured. */
  readonly rowSize?: number;
  readonly columns?: number;
  readonly maxColumns?: LayoutColumnCount;
  readonly minColumns?: LayoutColumnCount;
  /** Measure a grid in a split layout by its pane width. */
  readonly fitContainer?: boolean;
  /** `start` lets each card keep its own height instead of growing to the tallest of its row. */
  readonly align?: 'stretch' | 'start';
  /**
   * Keep each item's DOM node for as long as the item (by reference) stays in `data`, also when an
   * insertion or a new order moves it into another row, and give keyboard focus back to it after
   * such a move. Items must keep their identity across updates. `index` is then the item's index
   * when it was first rendered.
   */
  readonly preserveItemNodes?: boolean;
  readonly children: (item: T, index: number) => JSX.Element;
}

/** Generous symmetric overscan so fast 120 Hz flings never outrun rendered rows in either direction. */
const MIN_OVERSCAN_PX = 1200;

function lowerBound(offsets: readonly number[], count: number, value: number): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((offsets[mid + 1] ?? 0) <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Passive-scroll window virtualizer for SolidJS:
 * - Never hides unmeasured rows with `visibility: hidden` (eliminates blank flashes on fast flings).
 * - Uses symmetric overscan above and below the viewport.
 * - Caches the container's document offset instead of walking `offsetParent` on every scroll event.
 * - Clamps empty/shrinking lists cleanly without mutating signals inside `createMemo`.
 */
function VirtualWindowList<Row>(props: {
  readonly rows: readonly Row[];
  readonly estimatedRowSize: number;
  readonly overscanPx: number;
  readonly active: boolean;
  readonly container: () => HTMLDivElement | undefined;
  readonly renderRow: (row: Row, rowIndex: () => number) => JSX.Element;
}): JSX.Element {
  const [layoutVersion, setLayoutVersion] = createSignal(0);
  const [range, setRange] = createSignal<{ readonly start: number; readonly end: number }>({
    start: 0,
    end: -1,
  });

  let measuredHeights: number[] = [];
  let previousRows: readonly Row[] = [];
  let offsets: number[] = [0];
  let totalHeightValue = 0;
  let containerTop = 0;
  let viewportHeight = typeof window === 'undefined' ? 900 : Math.max(window.innerHeight, 480);
  let scrollFrame: number | undefined;
  let layoutFrame: number | undefined;

  const estimated = (): number =>
    Number.isFinite(props.estimatedRowSize) && props.estimatedRowSize > 16
      ? props.estimatedRowSize
      : 96;

  const rebuildOffsets = (count: number): void => {
    const fallback = estimated();
    if (offsets.length !== count + 1) offsets = new Array<number>(count + 1);
    offsets[0] = 0;
    let sum = 0;
    for (let i = 0; i < count; i += 1) {
      const h = measuredHeights[i];
      sum += h !== undefined && Number.isFinite(h) && h > 0 ? h : fallback;
      offsets[i + 1] = sum;
    }
    totalHeightValue = sum;
  };

  const syncRowMetrics = (nextRows: readonly Row[]): void => {
    const count = nextRows.length;
    if (count === 0) {
      measuredHeights = [];
      previousRows = nextRows;
      offsets = [0];
      totalHeightValue = 0;
      return;
    }
    const prevHeights = new Map<Row, number>();
    for (let i = 0; i < previousRows.length; i += 1) {
      const h = measuredHeights[i];
      const item = previousRows[i];
      if (item !== undefined && h !== undefined && Number.isFinite(h) && h > 0) {
        prevHeights.set(item, h);
      }
    }
    const nextHeights = new Array<number>(count);
    for (let i = 0; i < count; i += 1) {
      const item = nextRows[i];
      const kept = item !== undefined ? prevHeights.get(item) : undefined;
      if (kept !== undefined) nextHeights[i] = kept;
    }
    measuredHeights = nextHeights;
    previousRows = nextRows;
    rebuildOffsets(count);
  };

  const measureContainerTop = (): void => {
    const node = props.container();
    if (!node || typeof window === 'undefined') return;
    viewportHeight = Math.max(window.innerHeight, 320);
    const rect = node.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0 || node.isConnected) {
      containerTop = rect.top + window.scrollY;
    }
  };

  const computeRange = (): void => {
    const count = props.rows.length;
    if (count === 0) {
      const prev = untrack(range);
      if (prev.start !== 0 || prev.end !== -1) setRange({ start: 0, end: -1 });
      return;
    }
    const scrollY = typeof window === 'undefined' ? 0 : window.scrollY;
    const relTop = scrollY - containerTop;
    const overscan = Math.max(props.overscanPx, MIN_OVERSCAN_PX);
    const minY = Math.max(0, relTop - overscan);
    const maxY = Math.max(0, relTop + viewportHeight + overscan);
    const start = Math.max(0, Math.min(count - 1, lowerBound(offsets, count, minY)));
    const end = Math.max(start, Math.min(count - 1, lowerBound(offsets, count, maxY)));
    const prev = untrack(range);
    if (prev.start !== start || prev.end !== end) {
      setRange({ start, end });
    }
  };

  const scheduleScrollUpdate = (): void => {
    if (!props.active || scrollFrame !== undefined) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      computeRange();
    });
  };

  const scheduleLayoutFlush = (): void => {
    if (layoutFrame !== undefined) return;
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = undefined;
      rebuildOffsets(props.rows.length);
      setLayoutVersion((v) => v + 1);
      computeRange();
    });
  };

  // Synchronously prepare offsets whenever `props.rows` or `estimatedRowSize` changes.
  createComputed(() => {
    const nextRows = props.rows;
    estimated();
    syncRowMetrics(nextRows);
    setLayoutVersion((v) => v + 1);
    if (props.active) computeRange();
  });

  createEffect(() => {
    if (!props.active) return;
    measureContainerTop();
    computeRange();
  });

  let rowObserver: ResizeObserver | undefined;
  const observedElements = new WeakMap<Element, number>();

  const observeRow = (element: HTMLDivElement, getIndex: () => number): void => {
    createEffect(() => {
      const idx = getIndex();
      observedElements.set(element, idx);
      const height = element.getBoundingClientRect().height;
      if (Number.isFinite(height) && height > 0) {
        const prev = measuredHeights[idx];
        if (prev === undefined || Math.abs(prev - height) > 0.5) {
          measuredHeights[idx] = height;
          scheduleLayoutFlush();
        }
      }
    });
    rowObserver?.observe(element);
    onCleanup(() => {
      observedElements.delete(element);
      rowObserver?.unobserve(element);
    });
  };

  onMount(() => {
    if (typeof ResizeObserver !== 'undefined') {
      rowObserver = new ResizeObserver((entries) => {
        let changed = false;
        for (const entry of entries) {
          const idx = observedElements.get(entry.target);
          if (idx === undefined || idx < 0 || idx >= props.rows.length) continue;
          const borderHeight = entry.borderBoxSize?.[0]?.blockSize;
          const height =
            borderHeight !== undefined && borderHeight > 0
              ? borderHeight
              : entry.contentRect.height;
          if (!Number.isFinite(height) || height <= 0) continue;
          const prev = measuredHeights[idx];
          if (prev === undefined || Math.abs(prev - height) > 0.5) {
            measuredHeights[idx] = height;
            changed = true;
          }
        }
        if (changed) scheduleLayoutFlush();
      });
    }
    const onResize = (): void => {
      measureContainerTop();
      computeRange();
    };
    const onScrollEnd = (): void => {
      if (!props.active) return;
      measureContainerTop();
      computeRange();
    };
    measureContainerTop();
    computeRange();
    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    window.addEventListener('scrollend', onScrollEnd, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    onCleanup(() => {
      window.removeEventListener('scroll', scheduleScrollUpdate);
      window.removeEventListener('scrollend', onScrollEnd);
      window.removeEventListener('resize', onResize);
      rowObserver?.disconnect();
      rowObserver = undefined;
      if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
      if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame);
    });
  });

  const visibleRows = createMemo(() => {
    const list = props.rows;
    const { start, end } = range();
    if (list.length === 0 || end < start || start >= list.length) return [] as readonly Row[];
    return list.slice(start, Math.min(list.length, end + 1));
  });

  const totalHeight = () => {
    layoutVersion();
    return totalHeightValue;
  };

  const offsetOf = (index: number): number => {
    layoutVersion();
    return offsets[index] ?? 0;
  };

  return (
    <div
      class="layout-virtualized-grid__stage"
      style={{
        position: 'relative',
        width: '100%',
        height: `${totalHeight()}px`,
        contain: 'layout style',
      }}
    >
      <For each={visibleRows()}>
        {(rowItem, localIndex) => {
          const rowIndex = () => range().start + localIndex();
          return (
            <div
              class="layout-virtualized-grid__row-slot"
              ref={(element) => observeRow(element, rowIndex)}
              style={{
                position: 'absolute',
                top: '0',
                left: '0',
                width: '100%',
                transform: `translate3d(0, ${offsetOf(rowIndex())}px, 0)`,
              }}
            >
              {props.renderRow(rowItem, rowIndex)}
            </div>
          );
        }}
      </For>
    </div>
  );
}

export function LayoutVirtualizedGrid<T>(props: LayoutVirtualizedGridProps<T>): JSX.Element {
  const [container, setContainer] = createSignal<HTMLDivElement>();
  const [containerWidth, setContainerWidth] = createSignal(0);
  const [viewportWidth, setViewportWidth] = createSignal(
    typeof window === 'undefined' ? 0 : window.innerWidth,
  );
  const [viewActive, setViewActive] = createSignal(true);
  const responsiveColumns = createMemo(() =>
    layoutColumnCount(
      props.fitContainer && containerWidth() > 0
        ? containerWidth()
        : Math.max(containerWidth(), viewportWidth()),
      props.maxColumns ?? 2,
      props.minColumns ?? 1,
    ),
  );
  const columns = (): number => props.columns ?? responsiveColumns();
  // Rows keep their identity while their items do, so the virtualizer reuses their DOM.
  const rows = createMemo<readonly (readonly T[])[]>((previous) =>
    chunkLayoutRows(props.data, columns(), previous),
  );

  onMount(() => {
    const host = container();
    const view = host?.closest('.app-view');
    if (view) {
      const syncViewActive = (): void => {
        const active =
          view.classList.contains('active') &&
          !view.classList.contains('app-view--reader-underlay');
        setViewActive(active);
      };
      syncViewActive();
      const viewObserver = new MutationObserver(syncViewActive);
      viewObserver.observe(view, { attributes: true, attributeFilter: ['class'] });
      onCleanup(() => viewObserver.disconnect());
    }
    if (props.columns !== undefined || !host) return;
    const syncWidth = (width: number): void => {
      if (width > 0) setContainerWidth(width);
    };
    const syncViewport = (): void => {
      setViewportWidth(window.innerWidth);
    };
    syncWidth(host.getBoundingClientRect().width);
    syncViewport();
    window.addEventListener('resize', syncViewport);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) syncWidth(entry.contentRect.width);
    });
    observer.observe(host);
    onCleanup(() => {
      window.removeEventListener('resize', syncViewport);
      observer.disconnect();
    });
  });

  const row = (cells: () => JSX.Element, count: () => number): JSX.Element => (
    <div class="layout-card-row">
      <div
        class="layout-card-grid"
        classList={{ 'layout-card-grid--start': props.align === 'start' }}
        style={{ '--layout-cols': String(Math.min(columns(), count())) }}
      >
        {cells()}
      </div>
      <div class="layout-card-row__gap" aria-hidden="true" />
    </div>
  );

  return (
    <div
      class="layout-virtualized-grid"
      ref={(element) => {
        setContainer(element);
      }}
    >
      {props.preserveItemNodes ? (
        <RetainedRows rows={rows} container={container} render={props.children} row={row} />
      ) : (
        <Show when={viewActive()}>
          <VirtualWindowList
            rows={rows()}
            estimatedRowSize={props.rowSize ?? 160}
            overscanPx={props.bufferSize ?? MIN_OVERSCAN_PX}
            active={viewActive()}
            container={container}
            renderRow={(items, rowIndex) =>
              row(
                () => (
                  <For each={items}>
                    {(item, columnIndex) =>
                      props.children(item, rowIndex() * columns() + columnIndex())
                    }
                  </For>
                ),
                () => items.length,
              )
            }
          />
        </Show>
      )}
    </div>
  );

  function RetainedRows(retained: {
    readonly rows: () => readonly (readonly T[])[];
    readonly container: () => HTMLDivElement | undefined;
    readonly render: (item: T, index: number) => JSX.Element;
    readonly row: (cells: () => JSX.Element, count: () => number) => JSX.Element;
  }): JSX.Element {
    // One slot per row position: the virtualizer keys rows by reference, so an insertion that
    // changes every row's contents still keeps every row element.
    const slots: { readonly index: number }[] = [];
    const slotRows = createMemo(() => {
      const count = retained.rows().length;
      for (let index = slots.length; index < count; index += 1) slots.push({ index });
      return slots.slice(0, count);
    });
    const itemsOf = (slot: { readonly index: number }): readonly T[] =>
      retained.rows()[slot.index] ?? [];

    // Each item renders once into its own `display: contents` holder; a row's cell only hosts it,
    // so moving the item into another row moves the holder instead of rebuilding the item.
    const owner = getOwner();
    const nodes = new RetainedNodeCache<T, HTMLElement>((item) =>
      createRoot((dispose) => {
        // Rendered once, untracked: a later `data` change must not rebuild the item.
        const content = untrack(() => retained.render(item, props.data.indexOf(item)));
        const holder = (<div class="layout-card-grid__item">{content}</div>) as HTMLElement;
        return { value: holder, dispose };
      }, owner),
    );
    onCleanup(() => nodes.clear());

    // Moving a focused node blurs it; give focus back once the rows have been rebuilt, but only
    // when it fell to the page (never take it from where the user moved it).
    let focusedBeforeUpdate: HTMLElement | null = null;
    createComputed(
      on(retained.rows, () => {
        const active = document.activeElement;
        const host = retained.container();
        focusedBeforeUpdate =
          active instanceof HTMLElement && host?.contains(active) ? active : null;
      }),
    );
    createEffect(
      on(retained.rows, () => {
        const target = focusedBeforeUpdate;
        focusedBeforeUpdate = null;
        const active = document.activeElement;
        if (!target?.isConnected || active === target) return;
        if (active && active !== document.body) return;
        target.focus({ preventScroll: true });
      }),
    );

    return (
      <Show when={viewActive()}>
        <VirtualWindowList
          rows={slotRows()}
          estimatedRowSize={props.rowSize ?? 160}
          overscanPx={props.bufferSize ?? MIN_OVERSCAN_PX}
          active={viewActive()}
          container={retained.container}
          renderRow={(slot) =>
            retained.row(
              () => (
                <For each={itemsOf(slot)}>
                  {(item) => {
                    const holder = nodes.acquire(item);
                    onCleanup(() => nodes.release(item));
                    return <div class="layout-card-grid__cell">{holder}</div>;
                  }}
                </For>
              ),
              () => itemsOf(slot).length,
            )
          }
        />
      </Show>
    );
  }
}
