/**
 * Runs one callback per macrotask so worker reply deserialization, promise continuations, and
 * reactive UI updates do not pile into a single blocking `Worker.onmessage` frame (0.6.133 trace:
 * up to 1 748 ms in one `onmessage` task). Uses `MessageChannel` when available so there is no
 * nested 4 ms `setTimeout` clamp for isolated tasks. Busy bursts give timers and rendering a turn.
 */

const queue: Array<() => void> = [];
let channel: MessageChannel | undefined;
let scheduled = false;
let burstStartedAt: number | undefined;
const BURST_BUDGET_MS = 5;

function flushOne(): void {
  burstStartedAt ??= performance.now();
  try {
    queue.shift()?.();
  } finally {
    // Include promise continuations queued by the callback in the burst budget.
    queueMicrotask(() => {
      if (queue.length === 0) {
        scheduled = false;
        burstStartedAt = undefined;
      } else {
        scheduleNext();
      }
    });
  }
}

function getChannel(): MessageChannel | undefined {
  if (channel) return channel;
  if (typeof MessageChannel !== 'function') return undefined;
  const created = new MessageChannel();
  created.port1.onmessage = () => {
    // Other promise continuations may have run since scheduling this message.
    if (!yieldBurst()) flushOne();
  };
  // Never keep a CLI/test runtime alive once the queue is empty.
  (created.port1 as MessagePort & { readonly unref?: () => void }).unref?.();
  (created.port2 as MessagePort & { readonly unref?: () => void }).unref?.();
  channel = created;
  return created;
}

function yieldBurst(): boolean {
  if (burstStartedAt === undefined || performance.now() - burstStartedAt < BURST_BUDGET_MS) {
    return false;
  }
  burstStartedAt = undefined;
  setTimeout(flushOne, 0);
  return true;
}

function scheduleNext(): void {
  if (yieldBurst()) return;
  const activeChannel = getChannel();
  if (activeChannel) {
    activeChannel.port2.postMessage(undefined);
    return;
  }
  setTimeout(flushOne, 0);
}

/** Runs `callback` in its own macrotask after the current event handler yields to the browser. */
export function scheduleMacrotask(callback: () => void): void {
  queue.push(callback);
  if (!scheduled) {
    scheduled = true;
    scheduleNext();
  }
}

/** Hands `value` on in a later macrotask so pending input and paint frames can run first. */
export function nextMacrotask<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    scheduleMacrotask(() => resolve(value));
  });
}
