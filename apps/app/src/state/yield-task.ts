/**
 * Runs one callback per macrotask so worker reply deserialization, promise continuations, and
 * reactive UI updates do not pile into a single blocking `Worker.onmessage` frame (0.6.133 trace:
 * up to 1 748 ms in one `onmessage` task). Uses `MessageChannel` when available so there is no
 * nested 4 ms `setTimeout` clamp and fake-timer tests keep advancing cleanly.
 */

const queue: Array<() => void> = [];
let channel: MessageChannel | undefined;
let scheduled = false;

function flushOne(): void {
  const next = queue.shift();
  if (queue.length > 0) {
    scheduleNext();
  } else {
    scheduled = false;
  }
  next?.();
}

function getChannel(): MessageChannel | undefined {
  if (channel) return channel;
  if (typeof MessageChannel !== 'function') return undefined;
  const created = new MessageChannel();
  created.port1.onmessage = flushOne;
  // Never keep a CLI/test runtime alive once the queue is empty.
  (created.port1 as MessagePort & { readonly unref?: () => void }).unref?.();
  (created.port2 as MessagePort & { readonly unref?: () => void }).unref?.();
  channel = created;
  return created;
}

function scheduleNext(): void {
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
