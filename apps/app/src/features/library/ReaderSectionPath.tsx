import { createSignal, For, type JSX, onCleanup, onMount, Show } from 'solid-js';
import {
  type HeadingMetric,
  measureHeadingSlice,
  pickCachedHeadingIndex,
  sameTitlePath,
  sectionPathLabel,
  sectionTitlePath,
} from '@/features/library/document-reader-section-path';
import { ReaderPageBubble } from '@/features/library/ReaderPageBubble';
import { type ReaderPageHost, readerPageHostOf } from '@/features/library/reader-page-host';

import './reader-section-path.css';

const TITLE_SELECTOR = '.document-overlay-section__title';
/** Without a stuck heading the line still appears once the reader has left the top of the text. */
const PAGE_LINE_SCROLL_PX = 160;

/**
 * One compact line under the reader chrome that names where the reader is, as the whole section
 * path («3. Лечение › 3.1 … › 3.1.4 …») instead of one sticky heading per level. It takes no room
 * in the text (the headings scroll as ordinary text) and appears once the first heading has gone
 * under it. Place it inside the paper, before the sections.
 *
 * The line also holds the reader's page counter («12 / 94», tap to jump), so the counter sits on
 * an opaque bar of the chrome instead of floating over the text.
 */
export function ReaderSectionPath(): JSX.Element {
  const [path, setPath] = createSignal<readonly string[]>([], { equals: sameTitlePath });
  const [shown, setShown] = createSignal(false);
  let pageHost: ReaderPageHost | undefined;
  const [hostsPages, setHostsPages] = createSignal(false);
  let origin: HTMLDivElement | undefined;
  let anchor: HTMLDivElement | undefined;
  let line: HTMLDivElement | undefined;

  onMount(() => {
    const paper = anchor?.closest<HTMLElement>('.document-overlay-paper');
    if (!origin || !anchor || !line || !paper) return;
    pageHost = readerPageHostOf(anchor);
    if (pageHost) {
      const release = pageHost.claim();
      setHostsPages(true);
      onCleanup(release);
    }
    const stickyAnchor = anchor;
    const flowOrigin = origin;
    const documentPage = paper.closest<HTMLElement>('.document-page');
    let headings: readonly HTMLElement[] = [];
    let metrics: readonly HeadingMetric[] = [];
    let pendingMetrics: HeadingMetric[] | undefined;
    let nextHeading = 0;
    let lastHeading: HTMLElement | undefined;
    let geometryStale = true;
    let headingsStale = true;
    let stickyTop = 0;
    let originTop = 0;
    let scrollPosition = 0;
    let firstPaintDone = false;
    const update = (): void => {
      const scroll = scrollPosition;
      const stuck = scroll > 0 && originTop <= scroll + stickyTop + 1;
      const index = stuck
        ? pickCachedHeadingIndex(metrics, scroll + stickyTop, metrics[0]?.heading === headings[0])
        : -1;
      const heading = metrics[index]?.heading;
      const showPageOnly =
        stuck &&
        headings.length === 0 &&
        pageHost !== undefined &&
        pageHost.total() > 0 &&
        scroll > PAGE_LINE_SCROLL_PX;
      setShown(heading !== undefined || showPageOnly);
      // The last path stays while the line fades out; clear it for heading-less page-only docs.
      if (heading && heading !== lastHeading) setPath(sectionTitlePath(heading));
      else if (showPageOnly) setPath([]);
      lastHeading = heading;
    };
    const SECTION_PATH_INTERVAL_MS = 180;
    let frame: number | undefined;
    let timer: number | undefined;
    let measuredAt = Number.NEGATIVE_INFINITY;
    const measureAfterPaint = (): void => {
      if (frame !== undefined) return;
      // Read geometry inside rAF (not a trailing setTimeout(0) which forces a second layout
      // mid-frame after style recalculation — up to 105ms blocking on Xiaomi 14).
      frame = requestAnimationFrame(() => {
        frame = undefined;
        measuredAt = performance.now();
        if (paper.closest('.app-view:not(.active)')) return;
        if (scrollPosition <= 0) {
          setShown(false);
          return;
        }
        if (headingsStale) {
          headings = Array.from(paper.querySelectorAll<HTMLElement>(TITLE_SELECTOR));
          headingsStale = false;
          pendingMetrics = undefined;
        }
        if (geometryStale && !pendingMetrics) {
          const parsedTop = Number.parseFloat(getComputedStyle(stickyAnchor).top);
          stickyTop = Number.isFinite(parsedTop) ? parsedTop : 0;
          originTop = flowOrigin.getBoundingClientRect().top + scrollPosition;
          pendingMetrics = [];
          nextHeading = 0;
          geometryStale = false;
        }
        if (pendingMetrics) {
          nextHeading = measureHeadingSlice(headings, nextHeading, pendingMetrics, scrollPosition);
          if (nextHeading === headings.length) {
            metrics = pendingMetrics;
            lastHeading = undefined;
            pendingMetrics = undefined;
          }
        }
        update();
        if (pendingMetrics) measureAfterPaint();
        else if (geometryStale) schedule();
      });
    };
    const schedule = (): void => {
      if (!firstPaintDone || frame !== undefined || timer !== undefined) return;
      // At the top the breadcrumb cannot be visible. Do not force the document's first layout
      // just to measure headings the reader has not reached yet.
      if (scrollPosition <= 0) {
        setShown(false);
        return;
      }
      const wait = SECTION_PATH_INTERVAL_MS - (performance.now() - measuredAt);
      if (wait <= 0) {
        measureAfterPaint();
        return;
      }
      timer = window.setTimeout(() => {
        timer = undefined;
        measureAfterPaint();
      }, wait);
    };
    const remeasure = (): void => {
      geometryStale = true;
      schedule();
    };
    const resize = new ResizeObserver(remeasure);
    resize.observe(paper);
    const mutations = new MutationObserver((records) => {
      if (records.every((record) => stickyAnchor.contains(record.target))) return;
      headingsStale = true;
      remeasure();
    });
    mutations.observe(paper, { childList: true, subtree: true });
    const pageStyle = documentPage ? new MutationObserver(remeasure) : undefined;
    if (documentPage) {
      pageStyle?.observe(documentPage, { attributes: true, attributeFilter: ['style'] });
    }
    // A section the browser starts or stops rendering changes which headings can be measured.
    paper.addEventListener('contentvisibilityautostatechange', remeasure, true);
    const onScroll = (): void => {
      scrollPosition = window.scrollY;
      schedule();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', remeasure);
    // The line moves to the screen edge when the chrome hides: measure again once it has settled.
    stickyAnchor.addEventListener('transitionend', remeasure);
    let wasChromeHidden = document.documentElement.classList.contains('app-chrome-hidden');
    const rootClass = new MutationObserver(() => {
      const hidden = document.documentElement.classList.contains('app-chrome-hidden');
      if (hidden === wasChromeHidden) return;
      wasChromeHidden = hidden;
      remeasure();
    });
    rootClass.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    // A restored reader can already be scrolled when mounted. Sample that position after paint.
    let initialTimer: number | undefined;
    const initialFrame = requestAnimationFrame(() => {
      initialTimer = window.setTimeout(() => {
        firstPaintDone = true;
        onScroll();
      }, 0);
    });
    onCleanup(() => {
      cancelAnimationFrame(initialFrame);
      if (initialTimer !== undefined) window.clearTimeout(initialTimer);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
      mutations.disconnect();
      pageStyle?.disconnect();
      paper.removeEventListener('contentvisibilityautostatechange', remeasure, true);
      resize.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', remeasure);
      stickyAnchor.removeEventListener('transitionend', remeasure);
      rootClass.disconnect();
    });
  });

  return (
    <>
      <div ref={origin} class="reader-section-path__origin" aria-hidden="true" />
      <div ref={anchor} class="reader-section-path">
        <div
          ref={line}
          class="reader-section-path__line"
          classList={{ 'reader-section-path__line--shown': shown() }}
        >
          <span class="reader-section-path__trail" aria-hidden="true">
            <For each={path()}>
              {(title, index) => (
                <>
                  <Show when={index() > 0}>
                    <span class="reader-section-path__separator">›</span>
                  </Show>
                  <span
                    class="reader-section-path__title"
                    classList={{
                      'reader-section-path__title--current': index() === path().length - 1,
                    }}
                  >
                    {index() === path().length - 1 ? title : sectionPathLabel(title)}
                  </span>
                </>
              )}
            </For>
          </span>
          <Show when={hostsPages() && pageHost && pageHost.total() > 0 ? pageHost : undefined}>
            {(host) => (
              <ReaderPageBubble
                inline
                page={host().page()}
                total={host().total()}
                hidden={host().hidden()}
                onGo={host().go}
              />
            )}
          </Show>
        </div>
      </div>
    </>
  );
}
