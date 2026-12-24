/**
 * Process-wide RAM budget and adaptive tier manager for all platforms (iOS PWA/Safari, Android
 * WebView/Chrome, Desktop).
 *
 * Disk storage (OPFS / IndexedDB) can hold gigabytes of medical packs, while in-memory workers and
 * caches stay inside a strict RAM ceiling (default 512 MiB on standard devices, 288 MiB on iOS
 * standalone PWAs / <=3 GB phones, 192 MiB on minimal / post-Jetsam recovery).
 *
 * Because iOS WebKit intentionally hides `navigator.deviceMemory`, `performance.memory`, and
 * `memorypressure` events (killing WebContent via SIGKILL instead), this module combines:
 *  1. Self-accounting over registered workers and caches (`registerMemoryConsumer`).
 *  2. Foreground crash-recovery detection: if a visibly foregrounded session disappears without
 *     firing `visibilitychange(hidden)` or `pagehide`, the next launch steps down one memory tier
 *     and remembers the safe ceiling for that device.
 *  3. Proactive reclamation on backgrounding, before heavy ML/PDF operations, and on external
 *     memory-pressure events (`minimed:memory-pressure`).
 */

import { isConstrainedIosStandalone } from '@/composition/module-shelf-names';
import { backgroundManager } from '@/managers/background-manager';

const MIB = 1024 * 1024;
const KIB = 1024;

export type MemoryTier = 'standard' | 'constrained' | 'minimal';
export type MemoryConsumerPriority = 'cache' | 'heavy-worker' | 'worker';
export type MemoryReclaimReason = 'budget' | 'pressure' | 'heavy-op' | 'background';

export interface MemoryPolicy {
  readonly tier: MemoryTier;
  /** Target total process RAM ceiling (JS heap + DOM + WASM heaps + Worker VMs). */
  readonly totalBudgetBytes: number;
  /** Soft watermark at which `enforceMemoryBudget` starts evicting idle caches/workers. */
  readonly softBudgetBytes: number;
  /** Shared SQLite `PRAGMA cache_size` budget across all shelf connections, in KiB. */
  readonly shelfCacheBudgetKiB: number;
  /** Minimum per-connection shelf cache floor, in KiB. */
  readonly shelfCacheMinKiB: number;
  /** Idle duration after which idle `ModuleShelf` shard workers hibernate to free WASM RAM. */
  readonly shelfHibernateAfterMs: number;
  /** Max simultaneously open large OPFS module workers (`DeferredModuleStore`). */
  readonly maxOpenDeferredStores: number;
  /** Idle duration after which an open large OPFS module worker closes itself. */
  readonly deferredIdleCloseMs: number;
  /** Whether background warming of all module files after launch is allowed. */
  readonly eagerWarmModules: boolean;
}

export interface MemoryEnvironment {
  readonly deviceMemoryGb?: number | undefined;
  readonly constrainedIosStandalone?: boolean | undefined;
  readonly isMobileLike?: boolean | undefined;
}

export interface MemoryConsumer {
  readonly id: string;
  readonly priority: MemoryConsumerPriority;
  /** Current estimated RAM footprint in bytes (`0` when already evicted/idle). */
  readonly estimatedBytes: () => number;
  /** Releases idle RAM cleanly without losing durable data. */
  readonly evict: () => Promise<void> | void;
}

export interface MemoryBudgetSnapshot {
  readonly tier: MemoryTier;
  readonly totalBudgetBytes: number;
  readonly softBudgetBytes: number;
  readonly baseProcessBytes: number;
  readonly jsHeapBytes: number | undefined;
  readonly consumersBytes: number;
  readonly estimatedTotalBytes: number;
  readonly consumers: readonly {
    readonly id: string;
    readonly priority: MemoryConsumerPriority;
    readonly bytes: number;
  }[];
}

const TIER_KEY = 'minimed.memory-budget.tier.v1';
const SESSION_KEY = 'minimed.memory-budget.session.v1';
/** Base non-evictable overhead of the UI shell, Solid runtime, and core OPFS worker. */
const BASE_PROCESS_BYTES = 104 * MIB;
/** A learned stepped-down tier expires after 14 days so future optimizations can be re-evaluated. */
const LEARNED_TIER_TTL_MS = 14 * 24 * 60 * 60_000;
/** Unclean foreground markers older than 30 minutes are ignored (e.g. battery died / reboot). */
const UNCLEAN_SESSION_WINDOW_MS = 30 * 60_000;
const SOFT_WATERMARK_RATIO = 0.85;

const PRIORITY_ORDER: Readonly<Record<MemoryConsumerPriority, number>> = {
  cache: 0,
  'heavy-worker': 1,
  worker: 2,
};

const TIER_ORDER: readonly MemoryTier[] = ['standard', 'constrained', 'minimal'];

function stepDownTier(tier: MemoryTier): MemoryTier {
  const index = TIER_ORDER.indexOf(tier);
  return TIER_ORDER[Math.min(TIER_ORDER.length - 1, index + 1)] ?? 'minimal';
}

function isMemoryTier(value: unknown): value is MemoryTier {
  return value === 'standard' || value === 'constrained' || value === 'minimal';
}

export function detectMemoryEnvironment(
  nav:
    | {
        readonly deviceMemory?: number | undefined;
        readonly standalone?: boolean | undefined;
        readonly userAgent?: string | undefined;
        readonly platform?: string | undefined;
        readonly maxTouchPoints?: number | undefined;
      }
    | undefined = globalThis.navigator as
    | {
        readonly deviceMemory?: number | undefined;
        readonly standalone?: boolean | undefined;
        readonly userAgent?: string | undefined;
        readonly platform?: string | undefined;
        readonly maxTouchPoints?: number | undefined;
      }
    | undefined,
): MemoryEnvironment {
  const ua = nav?.userAgent ?? '';
  const constrainedIosStandalone = isConstrainedIosStandalone(nav);
  const isMobileLike =
    constrainedIosStandalone ||
    /iPhone|iPad|iPod|Android|Mobile/u.test(ua) ||
    (nav?.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
  return {
    deviceMemoryGb: nav?.deviceMemory,
    constrainedIosStandalone,
    isMobileLike,
  };
}

export function resolveBaseMemoryTier(env: MemoryEnvironment): MemoryTier {
  if (
    env.deviceMemoryGb !== undefined &&
    Number.isFinite(env.deviceMemoryGb) &&
    env.deviceMemoryGb > 0
  ) {
    if (env.deviceMemoryGb <= 1.5) return 'minimal';
    if (env.deviceMemoryGb <= 3) return 'constrained';
  }
  if (env.constrainedIosStandalone) return 'constrained';
  return 'standard';
}

export function memoryPolicyForTier(tier: MemoryTier, env: MemoryEnvironment = {}): MemoryPolicy {
  switch (tier) {
    case 'minimal':
      return {
        tier: 'minimal',
        totalBudgetBytes: 192 * MIB,
        softBudgetBytes: Math.round(192 * MIB * SOFT_WATERMARK_RATIO),
        shelfCacheBudgetKiB: 16 * KIB,
        shelfCacheMinKiB: 32,
        shelfHibernateAfterMs: 10_000,
        maxOpenDeferredStores: 1,
        deferredIdleCloseMs: 10_000,
        eagerWarmModules: false,
      };
    case 'constrained':
      return {
        tier: 'constrained',
        totalBudgetBytes: 288 * MIB,
        softBudgetBytes: Math.round(288 * MIB * SOFT_WATERMARK_RATIO),
        shelfCacheBudgetKiB: 32 * KIB,
        shelfCacheMinKiB: 64,
        shelfHibernateAfterMs: 20_000,
        maxOpenDeferredStores: 2,
        deferredIdleCloseMs: 20_000,
        eagerWarmModules: false,
      };
    case 'standard': {
      const deviceGb =
        env.deviceMemoryGb !== undefined && Number.isFinite(env.deviceMemoryGb)
          ? env.deviceMemoryGb
          : undefined;
      const highRamDesktop = !env.isMobileLike && (deviceGb === undefined || deviceGb >= 6);
      // Mobile WebView memory limits are much smaller than installed physical RAM.
      // Keep the reader's decompression/DOM headroom even on an 8+ GiB phone.
      const maxOpenDeferredStores = env.isMobileLike
        ? 3
        : deviceGb !== undefined && deviceGb >= 8
          ? 8
          : deviceGb !== undefined && deviceGb >= 6
            ? 6
            : highRamDesktop
              ? 8
              : 4;
      const deferredIdleCloseMs = env.isMobileLike
        ? 20_000
        : maxOpenDeferredStores >= 8
          ? 90_000
          : maxOpenDeferredStores >= 6
            ? 60_000
            : 45_000;
      return {
        tier: 'standard',
        totalBudgetBytes: 512 * MIB,
        softBudgetBytes: Math.round(512 * MIB * SOFT_WATERMARK_RATIO),
        shelfCacheBudgetKiB: (env.isMobileLike ? 48 : 96) * KIB,
        shelfCacheMinKiB: 128,
        shelfHibernateAfterMs: env.isMobileLike ? 20_000 : 60_000,
        maxOpenDeferredStores,
        deferredIdleCloseMs,
        eagerWarmModules: highRamDesktop,
      };
    }
  }
}

interface StoredLearnedTier {
  readonly tier: MemoryTier;
  readonly updatedAt: number;
}

interface StoredSessionBreadcrumb {
  readonly foreground: boolean;
  readonly at: number;
  readonly tier: MemoryTier;
}

function readStorageJson<T>(storage: Pick<Storage, 'getItem'> | undefined, key: string): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStorageJson(
  storage: Pick<Storage, 'setItem'> | undefined,
  key: string,
  value: unknown,
): void {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or private mode; in-memory budget still operates normally.
  }
}

function defaultStorage(): Storage | undefined {
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : undefined;
  } catch {
    return undefined;
  }
}

function readLearnedTier(
  storage: Pick<Storage, 'getItem'> | undefined,
  now: number,
): MemoryTier | undefined {
  const stored = readStorageJson<Partial<StoredLearnedTier>>(storage, TIER_KEY);
  if (
    !stored ||
    !isMemoryTier(stored.tier) ||
    typeof stored.updatedAt !== 'number' ||
    !Number.isFinite(stored.updatedAt)
  ) {
    return undefined;
  }
  if (now - stored.updatedAt > LEARNED_TIER_TTL_MS) return undefined;
  return stored.tier;
}

function stricterTier(left: MemoryTier, right: MemoryTier): MemoryTier {
  return TIER_ORDER.indexOf(left) >= TIER_ORDER.indexOf(right) ? left : right;
}

function readJsHeapBytes(): number | undefined {
  const perf = globalThis.performance as
    | (Performance & { readonly memory?: { readonly usedJSHeapSize?: number } })
    | undefined;
  const used = perf?.memory?.usedJSHeapSize;
  return typeof used === 'number' && Number.isFinite(used) && used >= 0 ? used : undefined;
}

const consumers = new Map<string, MemoryConsumer>();
const tierListeners = new Set<(policy: MemoryPolicy) => void>();
let cachedTier: MemoryTier | undefined;
let cachedEnv: MemoryEnvironment | undefined;

function activeEnvironment(): MemoryEnvironment {
  cachedEnv ??= detectMemoryEnvironment();
  return cachedEnv;
}

/** Current active memory policy (default ≤ 512 MiB standard, ≤ 288 MiB iOS PWA / low-RAM). */
export function getMemoryPolicy(
  storage: Pick<Storage, 'getItem'> | undefined = defaultStorage(),
  now = Date.now(),
): MemoryPolicy {
  const env = activeEnvironment();
  if (!cachedTier) {
    const base = resolveBaseMemoryTier(env);
    const learned = readLearnedTier(storage, now);
    cachedTier = learned ? stricterTier(base, learned) : base;
  }
  return memoryPolicyForTier(cachedTier, env);
}

/** Manually steps down the active tier (e.g. after detecting an unclean foreground crash). */
export function stepDownMemoryTier(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = defaultStorage(),
  now = Date.now(),
): MemoryPolicy {
  const current = getMemoryPolicy(storage, now).tier;
  const next = stepDownTier(current);
  cachedTier = next;
  writeStorageJson(storage, TIER_KEY, {
    tier: next,
    updatedAt: now,
  } satisfies StoredLearnedTier);
  const policy = memoryPolicyForTier(next, activeEnvironment());
  for (const listener of tierListeners) listener(policy);
  return policy;
}

export function subscribeMemoryPolicy(listener: (policy: MemoryPolicy) => void): () => void {
  tierListeners.add(listener);
  return () => {
    tierListeners.delete(listener);
  };
}

/** Registers an evictable cache or idle worker pool under the global RAM budget. */
export function registerMemoryConsumer(consumer: MemoryConsumer): () => void {
  consumers.set(consumer.id, consumer);
  return () => {
    if (consumers.get(consumer.id) === consumer) consumers.delete(consumer.id);
  };
}

export function memoryBudgetSnapshot(): MemoryBudgetSnapshot {
  const policy = getMemoryPolicy();
  const entries = [...consumers.values()].map((consumer) => ({
    id: consumer.id,
    priority: consumer.priority,
    bytes: Math.max(0, consumer.estimatedBytes()),
  }));
  const consumersBytes = entries.reduce((sum, item) => sum + item.bytes, 0);
  const jsHeapBytes = readJsHeapBytes();
  // `jsHeapBytes` overlaps with JS caches but not with off-thread WASM heaps/workers, so take the
  // higher of the static base overhead or measured JS heap, plus all non-JS/registered consumers.
  const basePlusJs = Math.max(BASE_PROCESS_BYTES, jsHeapBytes ?? 0);
  return {
    tier: policy.tier,
    totalBudgetBytes: policy.totalBudgetBytes,
    softBudgetBytes: policy.softBudgetBytes,
    baseProcessBytes: BASE_PROCESS_BYTES,
    jsHeapBytes,
    consumersBytes,
    estimatedTotalBytes: basePlusJs + consumersBytes,
    consumers: entries,
  };
}

function sortedConsumers(
  filter?: (consumer: MemoryConsumer) => boolean,
): readonly MemoryConsumer[] {
  return [...consumers.values()]
    .filter((consumer) => (filter ? filter(consumer) : true))
    .sort((left, right) => {
      const priorityDelta = PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority];
      if (priorityDelta !== 0) return priorityDelta;
      return right.estimatedBytes() - left.estimatedBytes();
    });
}

/**
 * Reclaims idle RAM from registered caches and worker pools.
 * - `'pressure'` / `'background'`: evicts all registered idle caches & workers.
 * - `'heavy-op'`: evicts caches and idle workers to clear headroom before an ML/PDF operation.
 * - `'budget'`: evicts in priority order until `estimatedTotalBytes + neededBytes <= softBudgetBytes`.
 */
export async function reclaimMemory(reason: MemoryReclaimReason, neededBytes = 0): Promise<number> {
  const before = memoryBudgetSnapshot();
  const policy = getMemoryPolicy();
  const targetBytes = Math.max(0, policy.softBudgetBytes - Math.max(0, neededBytes));

  if (reason === 'budget' && before.estimatedTotalBytes <= targetBytes) {
    return 0;
  }

  const candidates = sortedConsumers((consumer) => {
    if (consumer.estimatedBytes() <= 0) return false;
    if (reason === 'heavy-op') return true;
    return true;
  });

  for (const consumer of candidates) {
    if (reason === 'budget') {
      const current = memoryBudgetSnapshot();
      if (current.estimatedTotalBytes <= targetBytes) break;
    }
    try {
      await consumer.evict();
    } catch (cause: unknown) {
      console.warn(`Memory consumer "${consumer.id}" failed to evict.`, cause);
    }
  }

  const after = memoryBudgetSnapshot();
  return Math.max(0, before.estimatedTotalBytes - after.estimatedTotalBytes);
}

/** Ensures `extraNeededBytes` fits inside the process RAM budget, evicting idle consumers if needed. */
export async function enforceMemoryBudget(extraNeededBytes = 0): Promise<number> {
  return reclaimMemory('budget', extraNeededBytes);
}

/**
 * Checks if the previous foreground session ended uncleanly (Jetsam / OOM kill without `pagehide`
 * or `visibilitychange -> hidden`), steps down the memory tier when detected, and installs
 * visibility / pagehide / `minimed:memory-pressure` listeners.
 */
export function installMemoryBudgetWatch(options?: {
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'> | undefined;
  readonly now?: () => number;
  readonly windowTarget?: EventTarget | undefined;
  readonly documentTarget?: (EventTarget & { readonly visibilityState?: string }) | undefined;
}): () => void {
  const storage = options?.storage ?? defaultStorage();
  const now = options?.now ?? (() => Date.now());
  const win = options?.windowTarget ?? (typeof window !== 'undefined' ? window : undefined);
  const doc = options?.documentTarget ?? (typeof document !== 'undefined' ? document : undefined);
  const timestamp = now();

  const previous = readStorageJson<Partial<StoredSessionBreadcrumb>>(storage, SESSION_KEY);
  if (
    previous?.foreground === true &&
    typeof previous.at === 'number' &&
    timestamp - previous.at >= 0 &&
    timestamp - previous.at <= UNCLEAN_SESSION_WINDOW_MS
  ) {
    stepDownMemoryTier(storage, timestamp);
  }

  const writeSession = (foreground: boolean): void => {
    writeStorageJson(storage, SESSION_KEY, {
      foreground,
      at: now(),
      tier: getMemoryPolicy(storage, now()).tier,
    } satisfies StoredSessionBreadcrumb);
  };

  const isVisible = (): boolean =>
    options?.documentTarget ? doc?.visibilityState !== 'hidden' : backgroundManager.visible();

  writeSession(isVisible());

  const onVisibilityChange = (): void => {
    const visible = isVisible();
    writeSession(visible);
    if (!visible) {
      void reclaimMemory('background');
    }
  };

  const onPageHide = (): void => {
    writeSession(false);
  };

  const onPageShow = (): void => {
    writeSession(isVisible());
  };

  const onMemoryPressure = (): void => {
    void reclaimMemory('pressure');
  };

  // On Android/iOS Capacitor shells, `appStateChange(false)` fires on minimize and screen lock
  // (`Top Sleeping`) even when `visibilitychange` lags. Subscribe only for the default host.
  const stopBackgroundWatch = options?.documentTarget
    ? undefined
    : backgroundManager.subscribe(onVisibilityChange);
  options?.documentTarget?.addEventListener('visibilitychange', onVisibilityChange);
  win?.addEventListener('pagehide', onPageHide);
  win?.addEventListener('pageshow', onPageShow);
  win?.addEventListener('minimed:memory-pressure', onMemoryPressure);

  return () => {
    writeSession(false);
    stopBackgroundWatch?.();
    options?.documentTarget?.removeEventListener('visibilitychange', onVisibilityChange);
    win?.removeEventListener('pagehide', onPageHide);
    win?.removeEventListener('pageshow', onPageShow);
    win?.removeEventListener('minimed:memory-pressure', onMemoryPressure);
  };
}

/** Test seam: resets cached tier, environment, and registered consumers. */
export function resetMemoryBudgetForTests(env?: MemoryEnvironment): void {
  cachedTier = undefined;
  cachedEnv = env;
  consumers.clear();
  tierListeners.clear();
}
