import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIndexedDbShelfFacts } from '@/composition/module-shelf-facts';

describe('module facts cache', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('deduplicates concurrent IDB reads and reuses immutable facts across reconnects', async () => {
    const facts = { listings: { docs: ['one', 'two'] } };
    const openCursor = vi.fn(() => {
      const request: { result: unknown; onsuccess?: () => void } = { result: null };
      request.result = {
        value: { facts },
        continue() {
          request.result = null;
          queueMicrotask(() => request.onsuccess?.());
        },
      };
      queueMicrotask(() => request.onsuccess?.());
      return request;
    });
    const database = {
      transaction: () => ({ objectStore: () => ({ openCursor }) }),
    };
    vi.stubGlobal('indexedDB', {
      open: () => {
        const request: { result: unknown; onsuccess?: () => void } = { result: database };
        queueMicrotask(() => request.onsuccess?.());
        return request;
      },
    });
    vi.stubGlobal('IDBKeyRange', { bound: (left: unknown, right: unknown) => [left, right] });
    const store = createIndexedDbShelfFacts('build1');
    const first = await Promise.all([store.load('module@1:sha1'), store.load('module@1:sha1')]);
    expect(first).toEqual([facts, facts]);
    expect(openCursor).toHaveBeenCalledTimes(1);
    expect(await store.load('module@1:sha1')).toBe(first[0]);
    expect(openCursor).toHaveBeenCalledTimes(1);
    await store.load('module@2:sha2');
    expect(openCursor).toHaveBeenCalledTimes(2);
  });
});
