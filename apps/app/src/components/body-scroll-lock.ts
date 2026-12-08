let lockCount = 0;
let savedOverflow = '';
let savedGutter = '';
let savedScrollY = 0;
const unlockListeners: (() => void)[] = [];

export function afterBodyScrollUnlocked(run: () => void): void {
  if (lockCount === 0) {
    run();
    return;
  }
  unlockListeners.push(run);
}

export function lockBodyScroll(): () => void {
  if (lockCount === 0) {
    const root = document.documentElement;
    savedOverflow = root.style.overflow;
    savedGutter = root.style.scrollbarGutter;
    savedScrollY = window.scrollY;
    // A page with a classic (space-taking) scrollbar keeps its gutter while locked, so hiding the
    // scrollbar does not widen the page and shift everything under the dialog.
    if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = 'stable';
    // Lock the viewport itself. Making body a scroll container changes which box sticky headers
    // follow, so a pinned header scrolls away behind a newly opened dialog.
    root.style.overflow = 'hidden';
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.documentElement.style.overflow = savedOverflow;
      document.documentElement.style.scrollbarGutter = savedGutter;
      window.scrollTo(0, savedScrollY);
      while (unlockListeners.length > 0) {
        unlockListeners.shift()?.();
      }
    }
  };
}
