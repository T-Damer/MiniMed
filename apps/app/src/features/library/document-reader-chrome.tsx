import {
  OverlayScrollbarsComponent,
  type OverlayScrollbarsComponentRef,
} from 'overlayscrollbars-solid';
import {
  children,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  onCleanup,
  onMount,
  type Setter,
  Show,
} from 'solid-js';
import { AppGlyph } from '@/components/AppGlyph';
import { createFlipAnimator } from '@/components/flip-layout';
import { NavBack } from '@/components/NavBack';
import { useStickySurface } from '@/components/sticky-surface';
import { dismissOpenDocumentFind } from '@/features/library/document-find';
import { navigateDocumentReaderBack } from '@/features/library/document-reader-back';
import {
  isOutlineDrawerOpen,
  OUTLINE_DRAWER_CLOSE_MS,
  OUTLINE_DRAWER_ROOT_CLASS,
  shouldCloseOutlineOnEscape,
} from '@/features/library/document-reader-drawer';
import {
  centerOutlineItem,
  computeReadingLine,
  DESKTOP_READER_LAYOUT_QUERY,
  isDesktopReaderLayout,
  lastItemAboveLine,
  outlineItemSelector,
  readStoredOutlineWidthPx,
  startOutlineResize,
} from '@/features/library/document-reader-outline';
import {
  type ReaderPageModel,
  readerPageAt,
  readerPageTarget,
} from '@/features/library/document-reader-position';
import { jumpReaderTo } from '@/features/library/document-reader-scroll';
import { ReaderPageBubble } from '@/features/library/ReaderPageBubble';
import {
  createReaderPageClaims,
  type ReaderPageHost,
  registerReaderPageHost,
} from '@/features/library/reader-page-host';
import { useDocumentEdgeSwipe } from '@/features/library/use-document-edge-swipe';
import type { DocumentTrail } from '@/state/document-trail';
import { holdReaderChrome } from '@/state/reader-chrome-hold';

import '@/features/library/document-reader-scrollbars.css';

interface OverlayScrollbarsInstance {
  elements: () => { viewport: HTMLElement | null };
  options: (options: { scrollbars: { visibility: 'auto' | 'hidden' } }) => unknown;
}

/**
 * The contents list scrolls without a bar when only a little of it is hidden (owner 2026-11-06): a
 * bar for a few lines covers the cards and says nothing. Below this much hidden content, no bar.
 */
/** The reader measures its active section this often while scrolling, and once at rest. */
const ACTIVE_SECTION_INTERVAL_MS = 100;

export function outlineNeedsScrollbar(scrollHeight: number, clientHeight: number): boolean {
  const hidden = scrollHeight - clientHeight;
  return hidden > Math.max(64, clientHeight * 0.15);
}

export interface DocumentReaderChromeController {
  readonly outlineOpen: () => boolean;
  readonly setOutlineOpen: Setter<boolean>;
  readonly outlineSearchStuck: () => boolean;
  /** The contents list shows its scrollbar; the cards then leave a gutter for it. */
  readonly outlineScrollbar: () => boolean;
  readonly activeAnchor: () => string;
  readonly setActiveAnchor: Setter<string>;
  /**
   * How far the reading line has passed through the active section's own text (0–1). Measured only
   * when the reader asks for it (`measureFraction`): the page bubble turns it into a page number.
   */
  readonly activeFraction: () => number;
  /** The phone contents drawer is open and covers the page. */
  readonly drawerOpen: () => boolean;
  readonly chromeElement: () => HTMLElement | undefined;
  readonly setChromeElement: (element: HTMLElement) => void;
  readonly setOutline: (element: HTMLElement) => void;
  readonly outlineElement: () => HTMLElement | undefined;
  readonly setOutlineNav: (element: HTMLElement) => void;
  readonly bindNativeOutline: (element: HTMLElement) => void;
  readonly setOutlineScrollbars: (value: OverlayScrollbarsComponentRef) => void;
  readonly setPaper: (element: HTMLElement) => void;
  /** `fraction` lands that share of the section's own text below its heading (a page's first line). */
  readonly scrollTo: (anchor: string, options?: { readonly fraction?: number }) => void;
  /** Stops a contents / page jump still correcting itself (the history moved the reader meanwhile). */
  readonly cancelJump: () => void;
  readonly closeOutline: () => void;
  readonly toggleOutline: () => void;
  readonly bindOutlineScrollbars: (instance: OverlayScrollbarsInstance) => void;
}

export interface UseDocumentReaderChromeOptions {
  readonly initialAnchor?: string | null;
  readonly sectionSelector: string;
  readonly outlineItemAttr: string;
  readonly bodyClosestSelector?: string;
  readonly scrollSpyWhen?: () => boolean;
  /** Track how far through the active section the reader is (needs sections that nest their children). */
  readonly measureFraction?: boolean;
  readonly onBeforeScrollTo?: (anchor: string) => void;
  /** A user jump is about to start, with the place it leaves from (the reader's history step). */
  readonly onBeforeJump?: (anchor: string, from: string) => void;
  readonly onScrollTo?: (anchor: string, element: HTMLElement | null) => void;
}

/** A section aligned by a jump may sit this far below its `scroll-margin-top` and stay active. */
const SECTION_ALIGNMENT_SLACK_PX = 4;

function sectionScrollMargin(section: HTMLElement | undefined): number {
  if (!section) return 0;
  const margin = Number.parseFloat(getComputedStyle(section).scrollMarginTop);
  return Number.isFinite(margin) ? margin : 0;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * The part of a section that is its own text: from its top to where its first nested section
 * starts, or to its bottom when it holds none.
 */
function ownTextExtent(
  section: HTMLElement,
  sectionSelector: string,
): { readonly top: number; readonly height: number } {
  const rect = section.getBoundingClientRect();
  const nested = section.querySelector<HTMLElement>(`:scope > ${sectionSelector}`);
  const bottom = nested ? nested.getBoundingClientRect().top : rect.bottom;
  return { top: rect.top, height: Math.max(0, bottom - rect.top) };
}

function isNearScrollEnd(element: HTMLElement, threshold = 32): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= threshold;
}

function isWindowNearScrollEnd(threshold = 32): boolean {
  const root = document.documentElement;
  return root.scrollHeight - window.scrollY - window.innerHeight <= threshold;
}

export function useDocumentReaderChrome(
  options: UseDocumentReaderChromeOptions,
): DocumentReaderChromeController {
  const [outlineOpen, setOutlineOpen] = createSignal(false);
  const [outlineSearchStuck, setOutlineSearchStuck] = createSignal(false);
  const [outlineScrollbar, setOutlineScrollbar] = createSignal(false);
  const [activeAnchor, setActiveAnchor] = createSignal(options.initialAnchor ?? '');
  const [activeFraction, setActiveFraction] = createSignal(0);
  const [chromeElement, setChromeElement] = createSignal<HTMLElement | undefined>();
  let outline: HTMLElement | undefined;
  let outlineNav: HTMLElement | undefined;
  let outlineScrollbars: OverlayScrollbarsComponentRef | undefined;
  let nativeOutline: HTMLElement | undefined;
  let paper: HTMLElement | undefined;
  let detachOutlineViewportScroll: (() => void) | undefined;
  let outlineSearchFrame: number | undefined;

  const [desktopLayout, setDesktopLayout] = createSignal(isDesktopReaderLayout());
  const drawerOpen = (): boolean => isOutlineDrawerOpen(outlineOpen(), desktopLayout());
  // The root class parks the bottom navigation while the drawer is up. It is taken off only after
  // the drawer has slid out (200 ms), or the navigation would reappear over the closing drawer.
  let drawerClassTimer: number | undefined;
  createEffect(() => {
    const open = drawerOpen();
    window.clearTimeout(drawerClassTimer);
    drawerClassTimer = undefined;
    const root = document.documentElement;
    if (open) {
      root.classList.add(OUTLINE_DRAWER_ROOT_CLASS);
      return;
    }
    if (!root.classList.contains(OUTLINE_DRAWER_ROOT_CLASS)) return;
    drawerClassTimer = window.setTimeout(() => {
      drawerClassTimer = undefined;
      root.classList.remove(OUTLINE_DRAWER_ROOT_CLASS);
    }, OUTLINE_DRAWER_CLOSE_MS);
  });

  useStickySurface(chromeElement);

  createEffect(() => {
    const element = chromeElement();
    if (!element) return;
    const root = element.closest<HTMLElement>('.document-page');
    // Written only when it changes: a custom property set on the page restyles the whole document,
    // and the body's mutations (every slice of a long document) ask for a measure (PERF5).
    let shownHeight = '';
    let shownHeadingTop = '';
    const measure = (): void => {
      const box = element.getBoundingClientRect();
      const height = `${box.height}px`;
      if (height !== shownHeight) {
        shownHeight = height;
        element.style.setProperty('--document-measured-chrome-height', height);
        root?.style.setProperty('--document-measured-chrome-height', height);
      }
      // The section path line (`ReaderSectionPath`) and the section jumps start below the chrome.
      const headingTop = `${Math.max(0, Math.ceil(box.bottom))}px`;
      if (headingTop !== shownHeadingTop) {
        shownHeadingTop = headingTop;
        root?.style.setProperty('--document-measured-heading-top', headingTop);
      }
    };
    // Read after the frame has been laid out (the task after the animation frame), not inside the
    // frame: reading there laid out a page the body had just grown, once per slice.
    let frame: number | undefined;
    let task: number | undefined;
    const schedule = (): void => {
      if (frame !== undefined || task !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        task = window.setTimeout(() => {
          task = undefined;
          measure();
        }, 0);
      });
    };
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    window.addEventListener('resize', schedule);
    // The chrome slides out and back (`app-chrome-hidden`): its bottom edge moves without any
    // resize, so the section path line would stay at the safe-area edge, under the revealed chrome.
    // Measure again once the slide has settled — ignore unrelated root class toggles.
    element.addEventListener('transitionend', schedule);
    let settleTimer: number | undefined;
    let wasChromeHidden = document.documentElement.classList.contains('app-chrome-hidden');
    const rootClass = new MutationObserver(() => {
      const hidden = document.documentElement.classList.contains('app-chrome-hidden');
      if (hidden === wasChromeHidden) return;
      wasChromeHidden = hidden;
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(schedule, 320);
    });
    rootClass.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    onCleanup(() => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (task !== undefined) window.clearTimeout(task);
      if (settleTimer !== undefined) window.clearTimeout(settleTimer);
      observer.disconnect();
      rootClass.disconnect();
      element.removeEventListener('transitionend', schedule);
      window.removeEventListener('resize', schedule);
    });
  });

  const updateOutlineSearchSticky = (): void => {
    const viewport = nativeOutline?.isConnected
      ? nativeOutline
      : outlineScrollbars?.osInstance()?.elements().viewport;
    const scrollTop = viewport?.scrollTop ?? outline?.scrollTop ?? 0;
    setOutlineSearchStuck(scrollTop > 1);
  };
  const scheduleOutlineSearchSticky = (): void => {
    if (outlineSearchFrame !== undefined) return;
    outlineSearchFrame = requestAnimationFrame(() => {
      outlineSearchFrame = undefined;
      updateOutlineSearchSticky();
    });
  };

  onMount(() => {
    if (isDesktopReaderLayout()) {
      setOutlineOpen(true);
      const width = readStoredOutlineWidthPx();
      if (width !== undefined) {
        chromeElement()
          ?.closest<HTMLElement>('.document-overlay-layout')
          ?.style.setProperty('--outline-column-width', `${width}px`);
      }
    }
    outline?.addEventListener('scroll', scheduleOutlineSearchSticky, { passive: true });
    scheduleOutlineSearchSticky();

    // Phone drawer: Escape closes it, and it is not left under the bottom navigation.
    const layoutQuery = window.matchMedia(DESKTOP_READER_LAYOUT_QUERY);
    const syncLayout = (): void => {
      setDesktopLayout(layoutQuery.matches);
      // The outline is a column on a desktop and a drawer on a phone. It opens with the column
      // (as on mount); a column left "open" must not turn into a drawer over the text when the
      // window narrows or the device turns.
      setOutlineOpen(layoutQuery.matches);
    };
    layoutQuery.addEventListener('change', syncLayout);
    const closeOnEscape = (event: KeyboardEvent): void => {
      const findOpen = Boolean(chromeElement()?.querySelector('.document-find--open'));
      if (!shouldCloseOutlineOnEscape(event, { drawerOpen: drawerOpen(), findOpen })) return;
      event.preventDefault();
      mutateOutline(() => setOutlineOpen(false));
    };
    window.addEventListener('keydown', closeOnEscape);
    onCleanup(() => {
      layoutQuery.removeEventListener('change', syncLayout);
      window.removeEventListener('keydown', closeOnEscape);
      window.clearTimeout(drawerClassTimer);
      document.documentElement.classList.remove(OUTLINE_DRAWER_ROOT_CLASS);
    });
    onCleanup(() => {
      detachOutlineViewportScroll?.();
      outline?.removeEventListener('scroll', scheduleOutlineSearchSticky);
      if (outlineSearchFrame !== undefined) cancelAnimationFrame(outlineSearchFrame);
    });
  });

  createEffect(() => {
    const enabled = options.scrollSpyWhen?.() ?? true;
    if (!enabled || !paper) return;
    const body = options.bodyClosestSelector
      ? paper.closest<HTMLElement>(options.bodyClosestSelector)
      : paper.closest<HTMLElement>('.document-page__body');
    let sections: readonly HTMLElement[] = [];
    // Read again in the next frame after the page changed, not once per mutation; the scroll margin
    // likewise only after a resize or a chrome change (owner 2026-11-06: the reader lagged).
    let sectionsStale = true;
    let scrollMargin: number | undefined;
    let lastSection = -1;
    const updateActiveSection = (): void => {
      if (!paper) return;
      if (sectionsStale) {
        sections = Array.from(paper.querySelectorAll<HTMLElement>(options.sectionSelector));
        sectionsStale = false;
        scrollMargin = undefined;
        lastSection = -1;
      }
      if (sections.length === 0) return;
      const paperScrolls = paper.scrollHeight > paper.clientHeight + 1;
      const bodyScrolls = Boolean(body && body.scrollHeight > body.clientHeight + 1);
      const nearEnd = paperScrolls
        ? isNearScrollEnd(paper)
        : bodyScrolls && body
          ? isNearScrollEnd(body)
          : isWindowNearScrollEnd();
      const scrollerRect = paperScrolls
        ? paper.getBoundingClientRect()
        : bodyScrolls && body
          ? body.getBoundingClientRect()
          : new DOMRect(0, 0, window.innerWidth, window.innerHeight);
      scrollMargin ??= sectionScrollMargin(sections[0]);
      const readingLine = computeReadingLine(
        scrollerRect,
        scrollMargin + SECTION_ALIGNMENT_SLACK_PX,
      );
      let nextAnchor: string;
      if (nearEnd) {
        nextAnchor = sections.at(-1)?.id ?? sections[0]?.id ?? '';
      } else {
        lastSection = lastItemAboveLine(sections, readingLine, lastSection);
        nextAnchor = sections[Math.max(lastSection, 0)]?.id ?? '';
      }
      if (nextAnchor !== activeAnchor()) setActiveAnchor(nextAnchor);
      if (options.measureFraction) {
        const section = nextAnchor ? document.getElementById(nextAnchor) : null;
        if (section) {
          // At the very end the reading line is the bottom of the window: the last section's text
          // may end above it, and that is the end of the last page.
          const extent = ownTextExtent(section, options.sectionSelector);
          const line = nearEnd ? scrollerRect.bottom : readingLine;
          const fraction = extent.height > 0 ? clamp01((line - extent.top) / extent.height) : 0;
          if (Math.abs(fraction - activeFraction()) >= 0.002) setActiveFraction(fraction);
        }
      }
    };

    // At most ten measurements a second while the page scrolls, and one more when it stops: each
    // one reads sizes and so forces the layout of whatever the scroll just brought in. Once per
    // frame was a sixth of a phone's frame budget during a fling (owner 2026-11-16: reading lags);
    // the outline's highlight and the page bubble do not need more.
    let activeFrame: number | undefined;
    let activeTask: number | undefined;
    let activeTimer: number | undefined;
    let measuredAt = Number.NEGATIVE_INFINITY;
    const measureInFrame = (): void => {
      if (activeFrame !== undefined || activeTask !== undefined) return;
      // Read section geometry in the task right after rAF paint so it never forces synchronous
      // layout inside an animation frame while the user is scrolling a long document.
      activeFrame = requestAnimationFrame(() => {
        activeFrame = undefined;
        activeTask = window.setTimeout(() => {
          activeTask = undefined;
          measuredAt = performance.now();
          updateActiveSection();
        }, 0);
      });
    };
    const scheduleActiveSection = (): void => {
      if (activeFrame !== undefined || activeTask !== undefined || activeTimer !== undefined)
        return;
      const wait = ACTIVE_SECTION_INTERVAL_MS - (performance.now() - measuredAt);
      if (wait <= 0) {
        measureInFrame();
        return;
      }
      activeTimer = window.setTimeout(() => {
        activeTimer = undefined;
        measureInFrame();
      }, wait);
    };

    paper.addEventListener('scroll', scheduleActiveSection, { passive: true });
    body?.addEventListener('scroll', scheduleActiveSection, { passive: true });
    window.addEventListener('scroll', scheduleActiveSection, { passive: true });
    const remeasureSections = (): void => {
      scrollMargin = undefined;
      scheduleActiveSection();
    };
    window.addEventListener('resize', remeasureSections);
    const sectionMutations = new MutationObserver(() => {
      sectionsStale = true;
      scheduleActiveSection();
    });
    sectionMutations.observe(paper, { childList: true, subtree: true });
    let wasSectionChromeHidden = document.documentElement.classList.contains('app-chrome-hidden');
    const chromeClass = new MutationObserver(() => {
      const hidden = document.documentElement.classList.contains('app-chrome-hidden');
      if (hidden === wasSectionChromeHidden) return;
      wasSectionChromeHidden = hidden;
      remeasureSections();
    });
    chromeClass.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    queueMicrotask(scheduleActiveSection);
    onCleanup(() => {
      window.clearTimeout(activeTimer);
      if (activeTask !== undefined) window.clearTimeout(activeTask);
      paper?.removeEventListener('scroll', scheduleActiveSection);
      body?.removeEventListener('scroll', scheduleActiveSection);
      window.removeEventListener('scroll', scheduleActiveSection);
      window.removeEventListener('resize', remeasureSections);
      if (activeFrame !== undefined) cancelAnimationFrame(activeFrame);
      sectionMutations.disconnect();
      chromeClass.disconnect();
    });
  });

  createEffect(() => {
    const anchor = activeAnchor();
    if (!anchor || !outlineNav) return;
    queueMicrotask(() => {
      const viewport = nativeOutline?.isConnected
        ? nativeOutline
        : outlineScrollbars?.osInstance()?.elements().viewport;
      const item = outlineNav?.querySelector<HTMLElement>(
        outlineItemSelector(options.outlineItemAttr, anchor),
      );
      if (!viewport || !item) return;
      centerOutlineItem(viewport, item);
    });
  });

  let cancelJump: (() => void) | undefined;
  const scrollTo = (anchor: string, jump?: { readonly fraction?: number }): void => {
    const fraction = clamp01(jump?.fraction ?? 0);
    // Before the reader's place moves: the jump may need to remember where it left from.
    options.onBeforeJump?.(anchor, activeAnchor());
    setActiveAnchor(anchor);
    setActiveFraction(fraction);
    if (!isDesktopReaderLayout()) {
      mutateOutline(() => setOutlineOpen(false));
    }
    // Everything up to the target mounts first (the host renders sections in idle batches); the
    // jump then corrects itself until the target stands still below the sticky headings.
    options.onBeforeScrollTo?.(anchor);
    cancelJump?.();
    cancelJump = jumpReaderTo(() => document.getElementById(anchor), {
      align: 'start',
      // A page that begins inside a section lands that share of the section's own text below its
      // heading; the size is read every frame, as it settles while the sections around it render.
      offset: () => {
        const element = fraction > 0 ? document.getElementById(anchor) : null;
        return element ? fraction * ownTextExtent(element, options.sectionSelector).height : 0;
      },
      onSettled: (element) => options.onScrollTo?.(anchor, element),
    });
  };

  const bindOutlineScrollbars = (instance: OverlayScrollbarsInstance): void => {
    // Bound once per list (the ref and the deferred `initialized` event may both report it).
    detachOutlineViewportScroll?.();
    const viewport = instance.elements().viewport;
    viewport?.addEventListener('scroll', scheduleOutlineSearchSticky, { passive: true });
    scheduleOutlineSearchSticky();
    let shown: boolean | undefined;
    let sizeFrame: number | undefined;
    const syncScrollbar = (): void => {
      sizeFrame = undefined;
      if (!viewport) return;
      const next = outlineNeedsScrollbar(viewport.scrollHeight, viewport.clientHeight);
      if (next === shown) return;
      shown = next;
      instance.options({ scrollbars: { visibility: next ? 'auto' : 'hidden' } });
      setOutlineScrollbar(next);
    };
    const scheduleScrollbar = (): void => {
      if (sizeFrame === undefined) sizeFrame = requestAnimationFrame(syncScrollbar);
    };
    // The list and the drawer change size as sections render, filter and the drawer opens.
    const sizes =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleScrollbar);
    if (viewport) {
      sizes?.observe(viewport);
      for (const child of Array.from(viewport.children)) sizes?.observe(child);
    }
    scheduleScrollbar();
    detachOutlineViewportScroll = () => {
      viewport?.removeEventListener('scroll', scheduleOutlineSearchSticky);
      sizes?.disconnect();
      if (sizeFrame !== undefined) cancelAnimationFrame(sizeFrame);
    };
  };

  // Outline open/close mutates the grid instantly and slides the paper via
  // FLIP, so text reflows once instead of animating every frame.
  const mutateOutline = (mutate: () => void): void => {
    const root =
      paper?.closest<HTMLElement>('.document-overlay-layout') ??
      chromeElement()?.closest<HTMLElement>('.document-overlay-layout');
    if (!root) {
      mutate();
      return;
    }
    createFlipAnimator(root, { selector: '.document-overlay-paper', durationMs: 200 })(mutate);
  };

  return {
    outlineOpen,
    setOutlineOpen,
    bindNativeOutline: (element) => {
      detachOutlineViewportScroll?.();
      nativeOutline = element;
      setOutlineScrollbar(false);
      element.addEventListener('scroll', scheduleOutlineSearchSticky, { passive: true });
      scheduleOutlineSearchSticky();
      let frame: number | undefined;
      const scheduleSize = (): void => {
        if (frame !== undefined) return;
        frame = requestAnimationFrame(() => {
          frame = undefined;
          if (!element.isConnected) return;
          setOutlineScrollbar(outlineNeedsScrollbar(element.scrollHeight, element.clientHeight));
        });
      };
      const sizes =
        typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(scheduleSize);
      sizes?.observe(element);
      // The nav may not be attached to its wrapper until the ref finishes.
      queueMicrotask(() => {
        if (nativeOutline !== element) return;
        if (outlineNav) sizes?.observe(outlineNav);
        scheduleSize();
      });
      detachOutlineViewportScroll = () => {
        element.removeEventListener('scroll', scheduleOutlineSearchSticky);
        sizes?.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
        nativeOutline = undefined;
      };
    },
    outlineSearchStuck,
    outlineScrollbar,
    activeAnchor,
    setActiveAnchor,
    activeFraction,
    drawerOpen,
    chromeElement,
    setChromeElement,
    setOutline: (element) => {
      outline = element;
    },
    outlineElement: () => outline,
    setOutlineNav: (element) => {
      outlineNav = element;
    },
    setOutlineScrollbars: (value) => {
      outlineScrollbars = value;
      detachOutlineViewportScroll?.();
      detachOutlineViewportScroll = undefined;
    },
    setPaper: (element) => {
      paper = element;
    },
    scrollTo,
    cancelJump: () => {
      cancelJump?.();
      cancelJump = undefined;
    },
    closeOutline: () => mutateOutline(() => setOutlineOpen(false)),
    toggleOutline: () =>
      mutateOutline(() => {
        setOutlineOpen((open) => !open);
      }),
    bindOutlineScrollbars,
  };
}

export interface DocumentReaderChromeShellProps {
  readonly ariaLabel: string;
  readonly class?: string;
  readonly classList?: Record<string, boolean | undefined>;
  readonly chromeClass?: string;
  readonly chromeClassList?: Record<string, boolean | undefined>;
  readonly layoutClassList?: Record<string, boolean | undefined>;
  readonly bodyClassList?: Record<string, boolean | undefined>;
  readonly chrome: DocumentReaderChromeController;
  readonly trail?: DocumentTrail | null;
  readonly onNavigate?: (href: string) => void;
  readonly onBack?: () => void;
  /** Accessible name of the back control; defaults to «Назад». */
  readonly backLabel?: string;
  /** Return true to consume the back press (e.g. exit an inline mode first). */
  readonly onBackIntercept?: () => boolean;
  readonly breadcrumbs: JSX.Element;
  readonly headerSearchSlot?: JSX.Element;
  readonly searchOpen?: () => boolean;
  readonly printButton?: JSX.Element;
  readonly bodyError?: JSX.Element;
  readonly bodyPrefix?: JSX.Element;
  readonly loadingBody?: JSX.Element;
  readonly showLayout: boolean;
  readonly outlineEnabled?: boolean;
  /**
   * The pages of the document (`document-reader-position.ts`): they give the page bubble («12 / 94»)
   * its numbers and its jump targets. Left out, or `null` for a document of one page, the reader
   * shows no bubble.
   */
  readonly pages?: () => ReaderPageModel | null;
  readonly outlineSearchSlot?: JSX.Element;
  /** Heading of the side panel; «Оглавление» unless the panel lists something else (PDF pages). */
  readonly outlineTitle?: string;
  readonly outlineNav: JSX.Element;
  readonly outlineFooter?: JSX.Element;
  readonly content: JSX.Element;
}

export function DocumentReaderChromeShell(props: DocumentReaderChromeShellProps): JSX.Element {
  const chrome = props.chrome;
  let stopActiveResize: (() => void) | undefined;
  onCleanup(() => {
    stopActiveResize?.();
    stopActiveResize = undefined;
  });
  const searchOpen = (): boolean => props.searchOpen?.() ?? false;
  // Each read of a JSX prop builds it anew: resolved once, a slot read for a class and for the
  // header is one element (the «⋯» menu's collections panel was mounted three times and opened
  // three dialogs at once).
  const printButton = children(() => props.printButton);
  const headerSearchSlot = children(() => props.headerSearchSlot);
  const handleBack = (): void => {
    const header = chrome.chromeElement();
    if (header && dismissOpenDocumentFind(header)) return;
    if (props.onBackIntercept?.()) return;
    if (props.onBack) {
      props.onBack();
      return;
    }
    navigateDocumentReaderBack(props.trail, props.onNavigate);
  };

  const edgeSwipe = useDocumentEdgeSwipe({
    outlineOpen: chrome.outlineOpen,
    openOutline: () => chrome.setOutlineOpen(true),
    closeOutline: chrome.closeOutline,
    onBack: handleBack,
  });

  const pageModel = (): ReaderPageModel | null => props.pages?.() ?? null;
  const currentPage = createMemo(() => {
    const model = pageModel();
    return model ? readerPageAt(model, chrome.activeAnchor(), chrome.activeFraction()) : 1;
  });
  /** A jump the reader makes by itself keeps the controls visible, like find and «go to page». */
  const goToPage = (page: number): void => {
    const model = pageModel();
    const target = model ? readerPageTarget(model, page) : null;
    if (!target) return;
    holdReaderChrome();
    chrome.scrollTo(target.anchor, { fraction: target.fraction });
  };

  // The counter is held by the section-path line when the reader has one (opaque, so it never lies
  // over the text); otherwise it floats at the bottom-left as before.
  const pageClaims = createReaderPageClaims();
  const pageHost: ReaderPageHost = {
    page: currentPage,
    total: () => pageModel()?.total ?? 0,
    hidden: () => chrome.drawerOpen(),
    go: goToPage,
    claim: pageClaims.claim,
  };

  return (
    <>
      <section
        ref={(element) => registerReaderPageHost(element, pageHost)}
        data-reader-page-root
        class={props.class ?? 'document-page page-surface page-grain'}
        classList={props.classList}
        aria-label={props.ariaLabel}
      >
        <div
          ref={edgeSwipe.ref}
          class="document-overlay-layout"
          classList={{
            ...props.layoutClassList,
            'document-overlay-layout--outline-hidden':
              props.outlineEnabled === false || !chrome.outlineOpen(),
            'document-overlay-layout--outline-disabled': props.outlineEnabled === false,
          }}
        >
          <Show when={props.outlineEnabled !== false}>
            <button
              type="button"
              class="document-overlay-outline-backdrop"
              classList={{ 'document-overlay-outline-backdrop--open': chrome.outlineOpen() }}
              aria-label="Закрыть оглавление"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                chrome.closeOutline();
              }}
            />
            <aside
              ref={chrome.setOutline}
              class="document-overlay-outline"
              classList={{
                'document-overlay-outline--hidden': !chrome.outlineOpen(),
                'document-overlay-outline--open': chrome.outlineOpen(),
              }}
              aria-hidden={!chrome.outlineOpen()}
            >
              <button
                type="button"
                class="document-overlay-outline-resize"
                aria-label="Изменить ширину оглавления"
                onPointerDown={(pointerDown) => {
                  stopActiveResize?.();
                  stopActiveResize = startOutlineResize(pointerDown, () => {
                    stopActiveResize = undefined;
                  });
                }}
              />
              <header class="document-overlay-outline-header">
                <strong>{props.outlineTitle ?? 'Оглавление'}</strong>
                <button
                  type="button"
                  class="document-overlay-outline-header__close-button"
                  aria-label="Закрыть оглавление"
                  onClick={chrome.closeOutline}
                >
                  <AppGlyph name="close" class="document-overlay-outline-header__close-icon" />
                </button>
              </header>
              {props.outlineSearchSlot}
              <Show
                when={
                  typeof document === 'undefined' ||
                  !document.documentElement.classList.contains('platform-android')
                }
                fallback={
                  <div
                    class="document-overlay-outline-nav-scroll document-overlay-outline-nav-scroll--native"
                    classList={{
                      'document-overlay-outline-nav-scroll--native-bar': chrome.outlineScrollbar(),
                    }}
                    ref={chrome.bindNativeOutline}
                  >
                    <nav
                      ref={chrome.setOutlineNav}
                      class={`document-overlay-outline-nav${chrome.outlineSearchStuck() ? ' document-overlay-outline-nav--stuck' : ''}${chrome.outlineScrollbar() ? ' document-overlay-outline-nav--gutter' : ''}`}
                      aria-label="Разделы документа"
                    >
                      {props.outlineNav}
                    </nav>
                  </div>
                }
              >
                <OverlayScrollbarsComponent
                  ref={(value) => {
                    chrome.setOutlineScrollbars(value);
                    const instance = value?.osInstance();
                    if (instance) chrome.bindOutlineScrollbars(instance);
                  }}
                  class="document-overlay-outline-nav-scroll os-theme-dark"
                  options={{ overflow: { x: 'hidden', y: 'scroll' } }}
                  // Deferred: the instance exists only from here, after the ref has run.
                  events={{ initialized: (instance) => chrome.bindOutlineScrollbars(instance) }}
                  defer
                >
                  <nav
                    ref={chrome.setOutlineNav}
                    class={`document-overlay-outline-nav${chrome.outlineSearchStuck() ? ' document-overlay-outline-nav--stuck' : ''}${chrome.outlineScrollbar() ? ' document-overlay-outline-nav--gutter' : ''}`}
                    aria-label="Разделы документа"
                  >
                    {props.outlineNav}
                  </nav>
                </OverlayScrollbarsComponent>
              </Show>
              {props.outlineFooter}
            </aside>
          </Show>
          <div class="document-page__main">
            <header
              ref={chrome.setChromeElement}
              class={
                props.chromeClass ??
                'document-page__chrome sticky-surface route-sticky-chrome route-sticky-chrome--opaque'
              }
              classList={{
                'document-page__chrome--with-search': Boolean(headerSearchSlot()),
                'document-page__chrome--with-print': Boolean(printButton()),
                ...props.chromeClassList,
              }}
            >
              <NavBack
                class="document-page__back"
                aria-label={searchOpen() ? 'Закрыть поиск' : (props.backLabel ?? 'Назад')}
                onClick={handleBack}
                icon={
                  <AppGlyph
                    name={searchOpen() ? 'close' : 'arrow-left'}
                    class="document-page__back-icon"
                  />
                }
              />
              <Show when={props.outlineEnabled !== false}>
                <button
                  type="button"
                  class="document-overlay-outline-toggle"
                  aria-label={chrome.outlineOpen() ? 'Скрыть оглавление' : 'Открыть оглавление'}
                  aria-expanded={chrome.outlineOpen()}
                  disabled={!props.showLayout}
                  onClick={chrome.toggleOutline}
                >
                  <AppGlyph name="menu" class="document-overlay-outline-toggle__icon" />
                </button>
              </Show>
              <div class="document-page__trail">{props.breadcrumbs}</div>
              {headerSearchSlot()}
              {printButton()}
            </header>
            <div class="document-page__body document-overlay__body" classList={props.bodyClassList}>
              {props.bodyError}
              {props.bodyPrefix}
              <Show when={props.showLayout} fallback={props.loadingBody}>
                {props.content}
              </Show>
            </div>
            <Show when={props.showLayout && !pageClaims.claimed() ? pageModel() : null}>
              {(model) => (
                <ReaderPageBubble
                  page={currentPage()}
                  total={model().total}
                  hidden={chrome.drawerOpen()}
                  onGo={goToPage}
                />
              )}
            </Show>
          </div>
        </div>
        <div ref={edgeSwipe.backEdgeRef} class="document-page__back-edge" aria-hidden="true" />
      </section>
    </>
  );
}
