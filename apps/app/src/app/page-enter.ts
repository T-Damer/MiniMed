/**
 * Arriving on a page (owner 2026-10-29): its content blocks grow from a slightly smaller form and
 * fade in, one after another, quickly. Only blocks on screen take part, and chrome stays put: the
 * route header, sticky rows and layered overlays (a header or bar that moved would read as a
 * jump). `Element.animate`, so the motion manager retimes it and «Анимации: выкл.» ends it at once
 * (state/motion.ts); nothing waits for it, taps go through at once.
 *
 * Leaving a page is the same blocks, shrinking and fading at once (`animatePageLeave`).
 */
import { motionMs } from '@/state/motion';

// 0.2 s: the owner found 160 ms too abrupt (2026-10-31).
const DURATION_MS = 200;
const STAGGER_MS = 25;
const MAX_BLOCKS = 8;
const NO_PAGE_ENTER = '[data-no-page-enter="true"]';
const MANAGED_PAGE_ENTER = '[data-page-enter-managed="true"]';
const GENTLE_PAGE = '[data-page-enter-style="gentle"]';
const PAGE_SKELETON = '.page-skeleton__paper, .page-skeleton__bar';
const GENTLE_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(0, 6px, 0)' },
  { opacity: 1, transform: 'none' },
];
const KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: 'scale(0.94)' },
  { opacity: 1, transform: 'none' },
];

/** The element that holds a page's blocks: single-child wrappers are looked through. */
function contentRoot(view: Element): Element {
  let root = view;
  for (let depth = 0; depth < 3 && root.children.length === 1; depth += 1) {
    const only = root.firstElementChild;
    if (!only) break;
    if (only.matches(NO_PAGE_ENTER)) break;
    root = only;
  }
  return root;
}

function takesPart(element: HTMLElement): boolean {
  if (element.matches('header.page')) return false;
  const position = getComputedStyle(element).position;
  if (position === 'sticky' || position === 'fixed' || position === 'absolute') return false;
  const box = element.getBoundingClientRect();
  return box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
}

function partsOf(root: Element): HTMLElement[] {
  if (root.closest(NO_PAGE_ENTER)) return [];
  return Array.from(root.children).flatMap((child) => {
    if (!(child instanceof HTMLElement) || child.matches(NO_PAGE_ENTER)) return [];
    // Animating an ancestor would also move/fade its opted-out descendants. Display-contents
    // wrappers have no box of their own but can still contain blocks that do.
    if (child.querySelector(NO_PAGE_ENTER) || getComputedStyle(child).display === 'contents') {
      return partsOf(child);
    }
    return takesPart(child) ? [child] : [];
  });
}

/** The blocks of the page on screen that take part in an entry or an exit. */
function pageBlocks(view: Element): HTMLElement[] {
  if (view.closest(NO_PAGE_ENTER)) return [];
  let blocks = partsOf(contentRoot(view));
  // One block holding the whole page (a workspace wrapper) would zoom as a whole: its sections
  // grow in instead.
  for (
    let depth = 0;
    depth < 4 && blocks.length === 1 && !view.querySelector(NO_PAGE_ENTER);
    depth += 1
  ) {
    const inner = partsOf(blocks[0] as HTMLElement);
    if (inner.length === 0) break;
    blocks = inner;
  }
  return blocks.slice(0, MAX_BLOCKS);
}

let enterClaimed = false;

/**
 * A navigation that starts the entry itself, in the same task as the mount (route-motion.ts), says
 * so before it changes the address; the address listener then leaves the entry to it. An entry
 * started a frame after the mount would show the whole page for that frame first.
 */
export function claimPageEnter(): void {
  enterClaimed = true;
}

/** Whether a navigation has claimed its entry; reading it clears the claim. */
export function consumePageEnterClaim(): boolean {
  const claimed = enterClaimed;
  enterClaimed = false;
  return claimed;
}

/** Search mounts in several independent steps; its own observer reveals only new blocks. */
function managedPage(view: Element): Element | null {
  return view.matches(MANAGED_PAGE_ENTER) ? view : view.querySelector(MANAGED_PAGE_ENTER);
}

function motionEnabled(): boolean {
  return (
    typeof Element.prototype.animate === 'function' &&
    motionMs(220) > 0 &&
    document.documentElement.dataset['motion'] !== 'off' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
}

const SEARCH_DURATION_MS = 220;
const SEARCH_STAGGER_MS = 32;
const SEARCH_MAX_DELAY_MS = 352;
const SEARCH_KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.985)' },
  { opacity: 1, transform: 'none' },
];
const SEARCH_RESULT_WRAPPERS =
  '.search-results-slot__titles, .search-results-slot__content, .results-list, .search-results-section, .list-group__list, .scope-fallback, .scope-fallback__section';

function searchResultBlocks(root: Element): HTMLElement[] {
  return Array.from(root.children).flatMap((child) => {
    if (!(child instanceof HTMLElement) || child.closest(NO_PAGE_ENTER)) return [];
    return child.matches(SEARCH_RESULT_WRAPPERS)
      ? searchResultBlocks(child)
      : child.matches('.results-skeleton')
        ? []
        : [child];
  });
}

/** Explicit visual sequence, not the nested structural wrappers or the stationary chrome. */
function searchPageBlocks(root: Element): HTMLElement[] {
  const home = [
    ...Array.from(root.querySelectorAll<HTMLElement>('.home-quick-notes')).filter(
      (notes) => !notes.closest('.search-section-page'),
    ),
    ...Array.from(root.querySelectorAll<HTMLElement>('.search-home-hub__card')),
    ...Array.from(root.querySelectorAll<HTMLElement>('.search-home-intro')),
  ];
  const results = root.querySelector('.search-results-slot');
  return [
    ...home,
    ...Array.from(root.querySelectorAll<HTMLElement>('.search-section-page')),
    ...(results ? searchResultBlocks(results) : []),
  ].filter(
    (block) =>
      !block.closest(NO_PAGE_ENTER) &&
      !block.querySelector(NO_PAGE_ENTER) &&
      !block.closest('[inert]'),
  );
}

const leavingAnimations = new WeakMap<HTMLElement, Animation>();

/** Observe same-task DOM mounts, before paint, rather than reacting to search status signals. */
export function observeSearchPageEntrance(root: HTMLElement, active: () => boolean): () => void {
  let seen = new WeakSet<HTMLElement>();
  let seenDocuments = new Set<string>();
  const reveal = (): void => {
    if (!active()) {
      seen = new WeakSet();
      seenDocuments = new Set();
      return;
    }
    const nextDocuments = new Set<string>();
    const blocks = searchPageBlocks(root).filter((block) => {
      const id = block.dataset['documentId'];
      if (id) nextDocuments.add(id);
      if (seen.has(block) || block.getBoundingClientRect().height === 0) return false;
      seen.add(block);
      leavingAnimations.get(block)?.cancel();
      // A later response can replace a row object for the same document. Do not flash that row.
      if (id && seenDocuments.has(id)) return false;
      return takesPart(block);
    });
    seenDocuments = nextDocuments;
    if (!motionEnabled()) return;
    blocks.forEach((block, index) => {
      block.animate(SEARCH_KEYFRAMES, {
        duration: SEARCH_DURATION_MS,
        delay: Math.min(index * SEARCH_STAGGER_MS, SEARCH_MAX_DELAY_MS),
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      });
    });
  };
  const observer = new MutationObserver(reveal);
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['inert'],
  });
  // Kept-alive tabs can become visible without changing their own children.
  const pane = root.closest('.app-view');
  if (pane)
    observer.observe(pane, { attributes: true, attributeFilter: ['hidden', 'inert', 'class'] });
  reveal();
  return () => observer.disconnect();
}

const LEAVE_MS = 130;
/** The exit is undone if the page is still there this long after it began (the route did not change). */
const LEAVE_GIVE_UP_MS = 700;

/**
 * Starts the exit of the page on screen: its blocks shrink a little and fade, at once, on the
 * compositor, so a tap is answered in the next frame while the next page is still being mounted
 * (mounting it blocks the main thread for a hundred milliseconds). Blocks that are removed when the
 * route changes take their animation with them; if nothing changes the exit is cancelled and the
 * page is as it was. Returns whether an exit started.
 */
export function animatePageLeave(view: Element | null): boolean {
  if (!view || !motionEnabled()) return false;
  const managed = managedPage(view);
  const blocks = managed
    ? searchPageBlocks(managed).filter(takesPart).slice(0, MAX_BLOCKS)
    : pageBlocks(view);
  if (blocks.length === 0) return false;
  const gentle = view.matches(GENTLE_PAGE);
  const animations = blocks.map((block) => {
    leavingAnimations.get(block)?.cancel();
    const animation = block.animate(
      [
        { opacity: 1, transform: 'none' },
        gentle
          ? { opacity: 1, transform: 'translate3d(0, -3px, 0)' }
          : { opacity: 0, transform: 'scale(0.97)' },
      ],
      { duration: LEAVE_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
    );
    leavingAnimations.set(block, animation);
    return animation;
  });
  window.setTimeout(
    () => {
      for (const animation of animations) animation.cancel();
    },
    Math.max(LEAVE_GIVE_UP_MS, motionMs(LEAVE_GIVE_UP_MS)),
  );
  return true;
}

/** Starts the entry on the view's blocks; false when none has laid out yet (a lazy page). */
export function animatePageEnter(view: Element | null): boolean {
  if (!view || !motionEnabled() || managedPage(view)) return true;
  // A placeholder is already visible; animate only real content, not an intermediate skeleton.
  if (view.querySelector(PAGE_SKELETON)) return false;
  const blocks = pageBlocks(view);
  if (blocks.length === 0) return false;
  const gentle = view.matches(GENTLE_PAGE);
  blocks.forEach((block, index) => {
    leavingAnimations.get(block)?.cancel();
    block.animate(gentle ? GENTLE_KEYFRAMES : KEYFRAMES, {
      duration: DURATION_MS,
      delay: gentle ? Math.min(index * 8, 40) : index * STAGGER_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'backwards',
    });
  });
  return true;
}
