/**
 * Lets a long loop on the main thread give the thread back. `slice()` returns a promise only when
 * the running piece has used its budget; a short loop never waits and never leaves its task:
 *
 *   const slice = createTimeSlicer();
 *   for (const item of items) { work(item); const due = slice(); if (due) await due; }
 */
export type TimeSlicer = () => Promise<void> | undefined;

/**
 * A pending tap or frame gets the thread within this many milliseconds.
 * Kept below the 8.33 ms budget of 120 Hz displays so main-thread slices leave room for paint.
 */
export const DEFAULT_SLICE_MS = 5;

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function hasPendingInput(): boolean {
  const scheduling = (
    globalThis as { navigator?: { scheduling?: { isInputPending?: () => boolean } } }
  ).navigator?.scheduling;
  return typeof scheduling?.isInputPending === 'function' && scheduling.isInputPending();
}

function nextTask(forceMacrotask: boolean): Promise<void> {
  if (!forceMacrotask && !hasPendingInput()) {
    const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (typeof scheduler?.yield === 'function') return scheduler.yield();
  }
  return yieldMacrotask();
}

export function createTimeSlicer(budgetMs = DEFAULT_SLICE_MS): TimeSlicer {
  let startedAt = performance.now();
  let yields = 0;
  return () => {
    if (performance.now() - startedAt < budgetMs) return undefined;
    yields += 1;
    // Alternate with a plain macrotask every second slice: in Chromium `scheduler.yield()` stays
    // in a higher-priority continuation queue and can starve paint frames across long searches.
    return nextTask(yields % 2 === 0).then(() => {
      startedAt = performance.now();
    });
  };
}
