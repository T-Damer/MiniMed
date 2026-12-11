import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  enforceMemoryBudget,
  getMemoryPolicy,
  installMemoryBudgetWatch,
  memoryBudgetSnapshot,
  memoryPolicyForTier,
  reclaimMemory,
  registerMemoryConsumer,
  resetMemoryBudgetForTests,
  resolveBaseMemoryTier,
  stepDownMemoryTier,
} from '@/state/memory-budget';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

afterEach(() => {
  resetMemoryBudgetForTests();
});

describe('memory-budget', () => {
  it('picks standard (512 MiB), constrained (288 MiB), or minimal (192 MiB) from device signals', () => {
    expect(resolveBaseMemoryTier({ deviceMemoryGb: 8, isMobileLike: false })).toBe('standard');
    expect(resolveBaseMemoryTier({ deviceMemoryGb: 4, isMobileLike: true })).toBe('standard');
    expect(resolveBaseMemoryTier({ deviceMemoryGb: 2, isMobileLike: true })).toBe('constrained');
    expect(resolveBaseMemoryTier({ deviceMemoryGb: 1, isMobileLike: true })).toBe('minimal');
    expect(resolveBaseMemoryTier({ constrainedIosStandalone: true })).toBe('constrained');

    const desktop = memoryPolicyForTier('standard', { deviceMemoryGb: 8, isMobileLike: false });
    expect(desktop.totalBudgetBytes).toBe(512 * 1024 * 1024);
    expect(desktop.eagerWarmModules).toBe(true);
    expect(desktop.maxOpenDeferredStores).toBe(8);

    const mobileHighRam = memoryPolicyForTier('standard', {
      deviceMemoryGb: 8,
      isMobileLike: true,
    });
    expect(mobileHighRam.maxOpenDeferredStores).toBe(3);
    expect(mobileHighRam.deferredIdleCloseMs).toBe(20_000);
    expect(mobileHighRam.shelfCacheBudgetKiB).toBe(48 * 1024);

    const mobileStandard = memoryPolicyForTier('standard', {
      deviceMemoryGb: 4,
      isMobileLike: true,
    });
    expect(mobileStandard.totalBudgetBytes).toBe(512 * 1024 * 1024);
    expect(mobileStandard.eagerWarmModules).toBe(false);
    expect(mobileStandard.maxOpenDeferredStores).toBe(3);

    const iosPwa = memoryPolicyForTier('constrained', { constrainedIosStandalone: true });
    expect(iosPwa.totalBudgetBytes).toBe(288 * 1024 * 1024);
    expect(iosPwa.maxOpenDeferredStores).toBe(2);
    expect(iosPwa.shelfHibernateAfterMs).toBe(20_000);

    const minimal = memoryPolicyForTier('minimal', { constrainedIosStandalone: true });
    expect(minimal.totalBudgetBytes).toBe(192 * 1024 * 1024);
    expect(minimal.maxOpenDeferredStores).toBe(1);
    expect(minimal.shelfHibernateAfterMs).toBe(10_000);
  });

  it('evicts caches before heavy workers and SQLite workers when enforcing the RAM ceiling', async () => {
    resetMemoryBudgetForTests({ constrainedIosStandalone: true }); // 288 MiB total, ~245 MiB soft
    const order: string[] = [];
    let cacheBytes = 60 * 1024 * 1024;
    let heavyBytes = 120 * 1024 * 1024;
    let workerBytes = 70 * 1024 * 1024;

    registerMemoryConsumer({
      id: 'sqlite-workers',
      priority: 'worker',
      estimatedBytes: () => workerBytes,
      evict: () => {
        order.push('sqlite-workers');
        workerBytes = 0;
      },
    });
    registerMemoryConsumer({
      id: 'e5-onnx',
      priority: 'heavy-worker',
      estimatedBytes: () => heavyBytes,
      evict: () => {
        order.push('e5-onnx');
        heavyBytes = 0;
      },
    });
    registerMemoryConsumer({
      id: 'kr-cache',
      priority: 'cache',
      estimatedBytes: () => cacheBytes,
      evict: () => {
        order.push('kr-cache');
        cacheBytes = 0;
      },
    });

    const reclaimed = await enforceMemoryBudget();
    expect(reclaimed).toBeGreaterThan(0);
    // Cache evicted first, then 120 MiB heavy ONNX worker — brings total under ~245 MiB soft cap
    // so active SQLite workers did not need to be evicted.
    expect(order).toEqual(['kr-cache', 'e5-onnx']);
    expect(workerBytes).toBe(70 * 1024 * 1024);

    // Explicit pressure reclamation evicts remaining idle workers too.
    await reclaimMemory('pressure');
    expect(order).toEqual(['kr-cache', 'e5-onnx', 'sqlite-workers']);
    expect(memoryBudgetSnapshot().consumersBytes).toBe(0);
  });

  it('automatically steps down the memory tier after an unclean foreground Jetsam reload', () => {
    resetMemoryBudgetForTests({ constrainedIosStandalone: true });
    const storage = memoryStorage();
    let clock = 1_000_000;

    // First session starts cleanly at constrained (288 MiB).
    const stop1 = installMemoryBudgetWatch({ storage, now: () => clock });
    expect(getMemoryPolicy(storage, clock).tier).toBe('constrained');
    // Simulate Jetsam kill while still foregrounded (do NOT call stop1 / pagehide).
    resetMemoryBudgetForTests({ constrainedIosStandalone: true });
    clock += 60_000;

    // Next launch sees foreground=true from 1 minute ago -> automatically steps down to minimal!
    const stop2 = installMemoryBudgetWatch({ storage, now: () => clock });
    expect(getMemoryPolicy(storage, clock).tier).toBe('minimal');

    // Clean exit marks foreground=false; subsequent launch keeps minimal without stepping down further.
    stop2();
    stop1();
    resetMemoryBudgetForTests({ constrainedIosStandalone: true });
    clock += 60_000;
    const stop3 = installMemoryBudgetWatch({ storage, now: () => clock });
    expect(getMemoryPolicy(storage, clock).tier).toBe('minimal');
    stop3();
  });

  it('ignores stale foreground markers older than 30 minutes and expires learned tiers after 14 days', () => {
    resetMemoryBudgetForTests({ deviceMemoryGb: 8, isMobileLike: false });
    const storage = memoryStorage();
    let clock = 10_000_000;

    installMemoryBudgetWatch({ storage, now: () => clock });
    expect(getMemoryPolicy(storage, clock).tier).toBe('standard');

    // 2 hours later (e.g. battery died / reboot), unclean marker is stale -> stays standard.
    resetMemoryBudgetForTests({ deviceMemoryGb: 8, isMobileLike: false });
    clock += 2 * 60 * 60_000;
    const stop = installMemoryBudgetWatch({ storage, now: () => clock });
    expect(getMemoryPolicy(storage, clock).tier).toBe('standard');

    // Manual step down persists for 14 days, then expires back to base tier.
    stepDownMemoryTier(storage, clock);
    expect(getMemoryPolicy(storage, clock).tier).toBe('constrained');
    stop();

    resetMemoryBudgetForTests({ deviceMemoryGb: 8, isMobileLike: false });
    clock += 15 * 24 * 60 * 60_000;
    expect(getMemoryPolicy(storage, clock).tier).toBe('standard');
  });

  it('reclaims memory when the document transitions to hidden or receives minimed:memory-pressure', async () => {
    resetMemoryBudgetForTests({ deviceMemoryGb: 4, isMobileLike: true });
    const storage = memoryStorage();
    const evicted = vi.fn();
    registerMemoryConsumer({
      id: 'sample-cache',
      priority: 'cache',
      estimatedBytes: () => 10 * 1024 * 1024,
      evict: evicted,
    });

    const win = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const stop = installMemoryBudgetWatch({ storage, windowTarget: win, documentTarget: doc });
    win.dispatchEvent(new Event('minimed:memory-pressure'));
    await Promise.resolve();
    expect(evicted).toHaveBeenCalledTimes(1);

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(evicted).toHaveBeenCalledTimes(2);
    stop();
  });
});
