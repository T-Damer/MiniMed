import { onCleanup, onMount } from 'solid-js';

interface StickyEntry {
  readonly element: () => HTMLElement | undefined;
  readonly view: HTMLElement | null;
  stickyTop: number | undefined;
  stuck: boolean;
  readResult?: boolean;
}

/**
 * Shared read-then-write rAF queue for all sticky surfaces on screen: every scroll tick coalesces
 * into one frame, reads cached `stickyTop` + `getBoundingClientRect().top` across all entries in a
 * single read pass, and applies `classList.toggle` afterwards so multiple sticky bars never
 * thrash layout during 120 Hz scrolling.
 */
const activeEntries = new Set<StickyEntry>();
let sharedFrame: number | undefined;
let sharedListenersBound = false;
let rootClassObserver: MutationObserver | undefined;

function invalidateStickyTop(): void {
  for (const entry of activeEntries) {
    entry.stickyTop = undefined;
  }
  scheduleSharedUpdate();
}

function flushStickyEntries(): void {
  sharedFrame = undefined;
  if (activeEntries.size === 0) return;
  const scrollY = window.scrollY;
  const toApply: Array<{
    readonly node: HTMLElement;
    readonly entry: StickyEntry;
    readonly stuck: boolean;
  }> = [];
  // Phase 1 (reads only): measure every visible sticky surface before any DOM class mutation.
  for (const entry of activeEntries) {
    // Keep-alive panes and reader underlays stay mounted while hidden; skip layout reads at 120 Hz.
    if (
      entry.view &&
      (!entry.view.classList.contains('active') ||
        entry.view.classList.contains('app-view--reader-underlay'))
    ) {
      if (entry.stuck) {
        const hiddenNode = entry.element();
        if (hiddenNode) toApply.push({ node: hiddenNode, entry, stuck: false });
      }
      continue;
    }
    const node = entry.element();
    if (!node) continue;
    // At the top of the document a sticky bar cannot be stuck — avoid touching layout.
    if (scrollY <= 1) {
      if (entry.stuck) toApply.push({ node, entry, stuck: false });
      continue;
    }
    if (node.getClientRects().length === 0) {
      if (entry.stuck) toApply.push({ node, entry, stuck: false });
      continue;
    }
    if (entry.stickyTop === undefined) {
      const parsed = Number.parseFloat(getComputedStyle(node).top);
      entry.stickyTop = Number.isFinite(parsed) ? parsed : Number.NaN;
    }
    const isStuck =
      Number.isFinite(entry.stickyTop) && node.getBoundingClientRect().top <= entry.stickyTop + 1;
    if (isStuck !== entry.stuck) {
      toApply.push({ node, entry, stuck: isStuck });
    }
  }
  // Phase 2 (writes only): mutate only entries whose stuck state actually changed.
  for (const { node, entry, stuck } of toApply) {
    entry.stuck = stuck;
    node.classList.toggle('sticky-surface--stuck', stuck);
  }
}

function scheduleSharedUpdate(): void {
  if (sharedFrame !== undefined) return;
  sharedFrame = requestAnimationFrame(flushStickyEntries);
}

function attachSharedListeners(): void {
  if (sharedListenersBound) return;
  sharedListenersBound = true;
  window.addEventListener('scroll', scheduleSharedUpdate, { passive: true });
  window.addEventListener('resize', invalidateStickyTop, { passive: true });
  window.visualViewport?.addEventListener('resize', invalidateStickyTop, { passive: true });
  if (typeof MutationObserver !== 'undefined') {
    const IGNORED_ROOT_CLASSES = new Set(['app-chrome-hidden', 'ui-using-pointer']);
    const structuralRootClass = (): string =>
      Array.from(document.documentElement.classList)
        .filter((name) => !IGNORED_ROOT_CLASSES.has(name))
        .sort()
        .join(' ');
    let lastRootClass = structuralRootClass();
    rootClassObserver = new MutationObserver(() => {
      const next = structuralRootClass();
      if (next === lastRootClass) return;
      lastRootClass = next;
      invalidateStickyTop();
    });
    rootClassObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
}

function detachSharedListenersIfEmpty(): void {
  if (!sharedListenersBound || activeEntries.size > 0) return;
  sharedListenersBound = false;
  window.removeEventListener('scroll', scheduleSharedUpdate);
  window.removeEventListener('resize', invalidateStickyTop);
  window.visualViewport?.removeEventListener('resize', invalidateStickyTop);
  rootClassObserver?.disconnect();
  rootClassObserver = undefined;
  if (sharedFrame !== undefined) {
    cancelAnimationFrame(sharedFrame);
    sharedFrame = undefined;
  }
}

export function useStickySurface(element: () => HTMLElement | undefined): void {
  onMount(() => {
    const node = element();
    const view = node?.closest<HTMLElement>('.app-view') ?? null;
    const entry: StickyEntry = {
      element,
      view,
      stickyTop: undefined,
      stuck: false,
    };
    activeEntries.add(entry);
    attachSharedListeners();

    let viewObserver: MutationObserver | undefined;
    if (view && typeof MutationObserver !== 'undefined') {
      viewObserver = new MutationObserver(() => {
        entry.stickyTop = undefined;
        scheduleSharedUpdate();
      });
      viewObserver.observe(view, {
        attributes: true,
        attributeFilter: ['class', 'hidden'],
      });
    }

    scheduleSharedUpdate();
    onCleanup(() => {
      activeEntries.delete(entry);
      viewObserver?.disconnect();
      detachSharedListenersIfEmpty();
    });
  });
}
