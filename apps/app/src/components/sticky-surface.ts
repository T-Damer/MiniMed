import { onCleanup, onMount } from 'solid-js';

interface StickyEntry {
  readonly element: () => HTMLElement | undefined;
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
  // Phase 1 (reads only): measure every sticky surface before any DOM class mutation.
  for (const entry of activeEntries) {
    const node = entry.element();
    if (!node) continue;
    if (node.getClientRects().length === 0) {
      if (entry.stuck) toApply.push({ node, entry, stuck: false });
      continue;
    }
    if (entry.stickyTop === undefined) {
      const parsed = Number.parseFloat(getComputedStyle(node).top);
      entry.stickyTop = Number.isFinite(parsed) ? parsed : Number.NaN;
    }
    const isStuck =
      Number.isFinite(entry.stickyTop) &&
      scrollY > 1 &&
      node.getBoundingClientRect().top <= entry.stickyTop + 1;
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
    rootClassObserver = new MutationObserver(invalidateStickyTop);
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
    const entry: StickyEntry = {
      element,
      stickyTop: undefined,
      stuck: false,
    };
    activeEntries.add(entry);
    attachSharedListeners();

    let viewObserver: MutationObserver | undefined;
    const node = element();
    const view = node?.closest('.app-view');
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
