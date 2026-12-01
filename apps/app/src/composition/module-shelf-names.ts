/**
 * The shelf is split into shards: each is one SAH pool with its own worker, so a search that asks
 * every installed module runs on several threads at once (one worker ran 774 modules one after
 * another). Fixed, not taken from the device: a file's shard follows from its name, and a smaller
 * count would leave the files of the dropped shards unreachable.
 */
export const SHELF_SHARD_COUNT = 3;

/** The SAH pool of a shard; shard 0 keeps the name of the single pool earlier apps wrote. */
export function shelfPoolName(shard: number): string {
  return shard === 0 ? 'minimed-shelf' : `minimed-shelf-${shard}`;
}

/** The shard a module file lives in: FNV-1a of its name, so placement needs no lookup table. */
export function shelfShardOf(file: string, shardCount: number): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < file.length; index += 1) {
    hash ^= file.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % shardCount;
}
/**
 * Memory the page caches of all shelf connections may fill together, in KiB, when the device does
 * not say how much memory it has. SQLite offers no global limit, so every connection gets an equal
 * share of it when the library is mounted, never less than `SHELF_CACHE_MIN_KIB`: past a thousand
 * modules the floor decides, 256 KiB each.
 */
export const SHELF_CACHE_BUDGET_KIB = 256 * 1024;
/**
 * iOS Home-Screen PWAs (`com.apple.webapp`) run under a much stricter Jetsam WebContent memory
 * ceiling (~450–600 MiB on a 4 GB iPhone) than MobileSafari tabs, and Safari does not expose
 * `navigator.deviceMemory`. Keeping the SQLite page-cache budget to 48 MiB with a 64 KiB floor
 * prevents silent Jetsam reloads when many modules are mounted in an iOS standalone PWA.
 */
export const IOS_STANDALONE_SHELF_CACHE_BUDGET_KIB = 48 * 1024;
/**
 * Maximum number of large OPFS module workers (`DeferredModuleStore`) kept open simultaneously
 * inside an iOS Home-Screen PWA, plus idle shutdown window so search across many large packs never
 * accumulates 10+ concurrent WASM workers inside one `WebContent` process.
 */
export const IOS_STANDALONE_MAX_OPEN_DEFERRED_STORES = 2;
export const IOS_STANDALONE_DEFERRED_IDLE_CLOSE_MS = 20_000;
const SHELF_CACHE_MIN_KIB = 256;
const IOS_STANDALONE_SHELF_CACHE_MIN_KIB = 64;
const SHELF_CACHE_MAX_KIB = 4096;
/** A search reads a few hundred pages per module; a smaller cache re-reads them inside one query. */
const BUDGET_KIB_PER_DEVICE_GB = 48 * 1024;
const BUDGET_MIN_KIB = 96 * 1024;
const BUDGET_MAX_KIB = 384 * 1024;

export interface ShelfCacheBudgetOptions {
  readonly constrainedIosStandalone?: boolean | undefined;
  readonly minKiB?: number | undefined;
}

/** True when running inside an iOS/iPadOS Home-Screen PWA (`com.apple.webapp`). */
export function isConstrainedIosStandalone(
  nav:
    | {
        readonly standalone?: boolean | undefined;
        readonly userAgent?: string | undefined;
        readonly platform?: string | undefined;
        readonly maxTouchPoints?: number | undefined;
      }
    | undefined = globalThis.navigator as
    | {
        readonly standalone?: boolean | undefined;
        readonly userAgent?: string | undefined;
        readonly platform?: string | undefined;
        readonly maxTouchPoints?: number | undefined;
      }
    | undefined,
): boolean {
  if (!nav || nav.standalone !== true) return false;
  const ua = nav.userAgent ?? '';
  return (
    /iPhone|iPad|iPod/u.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)
  );
}

/**
 * The page-cache budget for this device: a share of its memory (`navigator.deviceMemory`, in GB,
 * where the browser reports it), 96 MiB on a 2 GB phone and 384 MiB from 8 GB, or 48 MiB in a
 * memory-constrained iOS standalone Home-Screen PWA.
 */
export function shelfCacheBudgetKiB(
  deviceMemoryGb: number | undefined,
  options?: ShelfCacheBudgetOptions,
): number {
  if (options?.constrainedIosStandalone) {
    return IOS_STANDALONE_SHELF_CACHE_BUDGET_KIB;
  }
  if (deviceMemoryGb === undefined || !Number.isFinite(deviceMemoryGb) || deviceMemoryGb <= 0) {
    return SHELF_CACHE_BUDGET_KIB;
  }
  return Math.min(
    BUDGET_MAX_KIB,
    Math.max(BUDGET_MIN_KIB, Math.round(deviceMemoryGb * BUDGET_KIB_PER_DEVICE_GB)),
  );
}

/**
 * `PRAGMA cache_size` (negative KiB) of one shelf connection when `moduleCount` modules are
 * mounted: a small library keeps whole modules cached (as fast as in memory), a large one shares
 * the budget, so the cache of the shelf is bounded by the budget (or the floor), not by how much
 * of each module a search has read.
 */
export function shelfCacheKiB(
  moduleCount: number,
  budgetKiB = SHELF_CACHE_BUDGET_KIB,
  options?: ShelfCacheBudgetOptions,
): number {
  const minKiB =
    options?.minKiB ??
    (options?.constrainedIosStandalone ? IOS_STANDALONE_SHELF_CACHE_MIN_KIB : SHELF_CACHE_MIN_KIB);
  const share = Math.floor(budgetKiB / Math.max(1, moduleCount));
  return -Math.min(SHELF_CACHE_MAX_KIB, Math.max(minKiB, share));
}

/** Page cache of the connection `put` opens once to check a written file, then closes. */
export const SHELF_VERIFY_CACHE_KIB = -256;
/** Pool slots added at once; a full install adds several hundred files. */
export const SHELF_POOL_GROWTH_STEP = 64;

const FILE_SUFFIX = /\.db(?:\.\d+)?$/u;

/**
 * The shelf file of a module index: the version key (`moduleId@version`, plus the index checksum
 * when the catalog has one), URI-encoded so a file name never carries a path separator.
 */
export function shelfFileName(versionKey: string, indexSha256?: string): string {
  const identity = indexSha256 ? `${versionKey}:${indexSha256}` : versionKey;
  return `${encodeURIComponent(identity)}.db`;
}

/** The module version key a shelf file was written for, or null for a name that is no module file. */
export function shelfFileVersionKey(fileName: string): string | null {
  const name = fileName.startsWith('/') ? fileName.slice(1) : fileName;
  if (!FILE_SUFFIX.test(name)) return null;
  const identity = decodeURIComponent(name.replace(FILE_SUFFIX, ''));
  const checksumAt = identity.indexOf(':sha256:');
  return checksumAt === -1 ? identity : identity.slice(0, checksumAt);
}

/**
 * Whether a pool file is an orphan: a module file no stored version refers to. Names that are not
 * module files (a journal beside an open database) are never orphans, so a sweep cannot take a
 * file a connection is using.
 */
export function isOrphanedShelfFile(
  fileName: string,
  referencedVersionKeys: ReadonlySet<string>,
): boolean {
  const versionKey = shelfFileVersionKey(fileName);
  return versionKey !== null && !referencedVersionKeys.has(versionKey);
}
