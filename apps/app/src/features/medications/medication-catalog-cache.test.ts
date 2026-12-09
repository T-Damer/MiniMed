import type { MedicalCore } from '@localmed/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  MedicationCatalogCache,
  type MedicationCatalogData,
} from '@/features/medications/medication-catalog-cache';

// The cache only uses the core as an identity; no mocked methods are called.
const core = (): MedicalCore => Object.create(null);
const data: MedicationCatalogData = {
  products: [],
  substances: [{ documentId: 'drug', name: 'Вещество', codes: ['N01'] }],
};

describe('medication catalog cache', () => {
  it('retains a completed catalog synchronously across unsubscribing and remounting', async () => {
    const cache = new MedicationCatalogCache();
    const active = core();
    const load = vi.fn(async () => data);
    const stop = cache.subscribe(active, load, () => {});
    await Promise.resolve();
    stop();
    const listener = vi.fn();
    cache.subscribe(active, load, listener);
    expect(listener).toHaveBeenCalledWith({ ...data, loading: false, complete: true });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('keeps hydration running after leaving the page and shares the ongoing load on return', async () => {
    const cache = new MedicationCatalogCache();
    const active = core();
    let finish: ((data: MedicationCatalogData) => void) | undefined;
    const load = vi.fn(
      (
        _signal: AbortSignal,
        publish: (
          products: MedicationCatalogData['products'],
          substances: MedicationCatalogData['substances'],
        ) => void,
      ) => {
        publish(data.products, data.substances);
        return new Promise<MedicationCatalogData>((resolve) => {
          finish = resolve;
        });
      },
    );
    const stop = cache.subscribe(active, load, () => {});
    stop();
    const listener = vi.fn();
    cache.subscribe(active, load, listener);
    expect(listener).toHaveBeenLastCalledWith({ ...data, loading: false, complete: false });
    finish?.(data);
    await Promise.resolve();
    expect(listener).toHaveBeenLastCalledWith({ ...data, loading: false, complete: true });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reuses a completed index on unrelated core changes but reloads on a new medication revision', async () => {
    const cache = new MedicationCatalogCache();
    const load = vi.fn(async () => data);
    cache.subscribe(core(), load, () => {}, 'medications-v1');
    await Promise.resolve();
    const listener = vi.fn();
    cache.subscribe(core(), load, listener, 'medications-v1');
    expect(listener).toHaveBeenLastCalledWith({ ...data, loading: false, complete: true });
    expect(load).toHaveBeenCalledTimes(1);
    cache.subscribe(core(), load, listener, 'medications-v2');
    expect(listener).toHaveBeenLastCalledWith({
      products: [],
      substances: [],
      loading: true,
      complete: false,
    });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not publish stale batches from a superseded core', async () => {
    const cache = new MedicationCatalogCache();
    const old = core();
    let oldSignal: AbortSignal | undefined;
    let finish: ((data: MedicationCatalogData) => void) | undefined;
    const oldListener = vi.fn();
    cache.subscribe(
      old,
      (signal) => {
        oldSignal = signal;
        return new Promise<MedicationCatalogData>((resolve) => {
          finish = resolve;
        });
      },
      oldListener,
    );
    const next = core();
    cache.subscribe(
      next,
      async () => data,
      () => {},
    );
    finish?.(data);
    await Promise.resolve();
    expect(oldSignal?.aborted).toBe(true);
    expect(oldListener).toHaveBeenCalledTimes(1);
    expect(cache.peek(next).complete).toBe(true);
  });
});
