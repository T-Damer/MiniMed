/**
 * Client-side validation, idempotent merge-by-dayStartMs, and sync-envelope helpers for daily
 * passive telemetry aggregates (`PassiveDailySummary`, record id `pd-<dayStartMs>`).
 *
 * Scientific invariants:
 *   - All timestamps are Unix epoch milliseconds (`dayStartMs`, `capturedAtMs`, `sleep.onsetMs`,
 *     `sleep.wakeMs`).
 *   - Missing sensor channels stay `undefined` / `null` and are NEVER coerced to `0`.
 *   - Re-syncing the same day is strictly idempotent (one summary per `dayStartMs`).
 *   - All payloads are validated at package/device boundaries via `PassiveDailySummarySchema`.
 */
import {
  DIARY_PASSIVE_DAILY_RECORD,
  MAX_PASSIVE_DAILY_SUMMARIES,
  PASSIVE_DAILY_RECORD_PREFIX,
  type PassiveDailySummary,
  PassiveDailySummarySchema,
} from '@localmed/contracts';

export const MS_PER_DAY = 86_400_000;
export const MS_PER_MINUTE = 60_000;

export class PassiveDailyFormatError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PassiveDailyFormatError';
  }
}

/** Snaps any Unix timestamp (ms) to the Unix ms of local midnight 00:00:00.000 in `tzOffsetMin`. */
export function localDayStartMs(atMs: number, tzOffsetMin: number): number {
  const offsetMs = Math.trunc(tzOffsetMin) * MS_PER_MINUTE;
  const shifted = Math.floor((atMs + offsetMs) / MS_PER_DAY) * MS_PER_DAY;
  return shifted - offsetMs;
}

/** Local calendar day index (days since 1970-01-01 in `tzOffsetMin`). */
export function localDayIndex(atMs: number, tzOffsetMin: number): number {
  return Math.floor((atMs + Math.trunc(tzOffsetMin) * MS_PER_MINUTE) / MS_PER_DAY);
}

/** Formats a local day timestamp (`dayStartMs` + `tzOffsetMin`) as `YYYY-MM-DD` for UI/charts. */
export function localDayKeyFromMs(dayStartMs: number, tzOffsetMin: number): string {
  const shifted = dayStartMs + Math.trunc(tzOffsetMin) * MS_PER_MINUTE;
  return new Date(shifted).toISOString().slice(0, 10);
}

/** Sleep onset offset in minutes relative to `dayStartMs` (e.g. -30 = 23:30, +40 = 00:40). */
export function sleepOnsetOffsetMin(summary: PassiveDailySummary): number | null {
  if (!summary.sleep) return null;
  return (summary.sleep.onsetMs - summary.dayStartMs) / MS_PER_MINUTE;
}

/** Wake offset in minutes relative to `dayStartMs` (e.g. 450 = 07:30). */
export function sleepWakeOffsetMin(summary: PassiveDailySummary): number | null {
  if (!summary.sleep) return null;
  return (summary.sleep.wakeMs - summary.dayStartMs) / MS_PER_MINUTE;
}

export function passiveDailyRecordId(dayStartMs: number): string {
  return `${PASSIVE_DAILY_RECORD_PREFIX}${Math.trunc(dayStartMs)}`;
}

export function isPassiveDailyRecord(recordId: string): boolean {
  return DIARY_PASSIVE_DAILY_RECORD.test(recordId);
}

export function passiveDailyDayStartMsFromRecordId(recordId: string): number | undefined {
  const raw = DIARY_PASSIVE_DAILY_RECORD.exec(recordId)?.[1];
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/** Validates untrusted data from storage, QR/file restore, or an encrypted sync envelope. */
export function parsePassiveDailySummary(value: unknown): PassiveDailySummary {
  const parsed = PassiveDailySummarySchema.safeParse(value);
  if (!parsed.success) {
    throw new PassiveDailyFormatError('Сводка пассивной телеметрии повреждена или некорректна.');
  }
  const data = parsed.data;
  const sleep = data.sleep ?? undefined;
  const activity = data.activity ?? undefined;
  const cardio =
    data.cardio &&
    (data.cardio.restingHr !== undefined ||
      data.cardio.sleepMeanHr !== undefined ||
      data.cardio.hrvRmssd !== undefined)
      ? data.cardio
      : undefined;
  return {
    kind: 'passive_daily',
    dayStartMs: data.dayStartMs,
    tzOffsetMin: data.tzOffsetMin,
    source: data.source,
    wearableConnected: data.wearableConnected,
    ...(data.deviceLabel ? { deviceLabel: data.deviceLabel } : {}),
    completeness: data.completeness,
    ...(sleep ? { sleep } : {}),
    ...(activity ? { activity } : {}),
    ...(cardio ? { cardio } : {}),
    capturedAtMs: data.capturedAtMs,
  };
}

/** Parses an optional array of summaries, deduplicating by `dayStartMs` (newer `capturedAtMs` wins). */
export function parsePassiveDailySummaries(value: unknown): readonly PassiveDailySummary[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_PASSIVE_DAILY_SUMMARIES * 2) {
    throw new PassiveDailyFormatError('Список пассивных сводок некорректен.');
  }
  const parsed = value.map((item) => parsePassiveDailySummary(item));
  return mergePassiveDailySummaries([], parsed);
}

function preferIncoming(existing: PassiveDailySummary, incoming: PassiveDailySummary): boolean {
  if (incoming.capturedAtMs > existing.capturedAtMs) return true;
  if (incoming.capturedAtMs < existing.capturedAtMs) return false;
  if (incoming.completeness > existing.completeness) return true;
  if (incoming.completeness < existing.completeness) return false;
  return incoming.wearableConnected && !existing.wearableConnected;
}

/**
 * Strictly idempotent upsert by `dayStartMs` (Unix ms of local midnight), sorted oldest → newest
 * and bounded to `MAX_PASSIVE_DAILY_SUMMARIES` newest days.
 */
export function mergePassiveDailySummaries(
  existing: readonly PassiveDailySummary[] | undefined,
  incoming: readonly PassiveDailySummary[] | undefined,
): readonly PassiveDailySummary[] {
  const byDay = new Map<number, PassiveDailySummary>();
  for (const item of existing ?? []) {
    const current = byDay.get(item.dayStartMs);
    if (!current || preferIncoming(current, item)) byDay.set(item.dayStartMs, item);
  }
  for (const item of incoming ?? []) {
    const current = byDay.get(item.dayStartMs);
    if (!current || preferIncoming(current, item)) byDay.set(item.dayStartMs, item);
  }
  const sorted = [...byDay.values()].toSorted((left, right) => left.dayStartMs - right.dayStartMs);
  return sorted.length > MAX_PASSIVE_DAILY_SUMMARIES
    ? sorted.slice(-MAX_PASSIVE_DAILY_SUMMARIES)
    : sorted;
}

/** Stable fingerprint for connected-diary outbox deduplication. */
export function passiveDailyFingerprint(summary: PassiveDailySummary): string {
  const text = JSON.stringify([
    summary.dayStartMs,
    summary.tzOffsetMin,
    summary.source,
    summary.wearableConnected,
    summary.deviceLabel ?? '',
    summary.completeness,
    summary.sleep ?? null,
    summary.activity ?? null,
    summary.cardio ?? null,
    summary.capturedAtMs,
  ]);
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
  }
  return (hash >>> 0).toString(36);
}
