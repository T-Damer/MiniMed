import { afterEach, describe, expect, it, vi } from 'vitest';

describe('scheduleMacrotask', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('uses a timer once consecutive callbacks exhaust the burst budget', async () => {
    const messages: (() => void)[] = [];
    vi.stubGlobal(
      'MessageChannel',
      class {
        port1 = { onmessage: () => {} };
        port2 = { postMessage: () => messages.push(() => this.port1.onmessage()) };
      },
    );
    vi.useFakeTimers();
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { scheduleMacrotask } = await import('@/state/yield-task');
    const order: number[] = [];
    for (const value of [1, 2, 3]) {
      scheduleMacrotask(() => {
        order.push(value);
        clock += 3;
      });
    }
    expect(vi.getTimerCount()).toBe(0);
    messages.shift()?.();
    await Promise.resolve();
    expect(order).toEqual([1]);
    expect(messages).toHaveLength(1);
    messages.shift()?.();
    await Promise.resolve();
    expect(order).toEqual([1, 2]);
    expect(messages).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    expect(order).toEqual([1, 2, 3]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
