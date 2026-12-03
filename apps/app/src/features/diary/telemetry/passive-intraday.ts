/**
 * Client-side validation, idempotent 14-day merge, and 15-minute bucketing for opt-in E2EE
 * intraday vitals (`PassiveIntradayDay`, record id `pi-<dayStartMs>`).
 *
 * Scientific & privacy invariants:
 *   - Buckets are anchored to absolute 15-minute wall-clock slots (never shifted by pan/zoom).
 *   - Samples overlapping recorded workouts are flagged `inWorkout: true` so exercise HR spikes
 *     are visually dimmed and excluded from medication-phase descriptive statistics.
 *   - Missing intervals are simply absent (never imputed or coerced to 0).
 *   - E2EE sharing is bounded to `MAX_PASSIVE_INTRADAY_DAYS` (14 newest days).
 */
import {
  DIARY_PASSIVE_INTRADAY_RECORD,
  MAX_PASSIVE_INTRADAY_DAYS,
  PASSIVE_INTRADAY_BUCKET_MINUTES,
  PASSIVE_INTRADAY_RECORD_PREFIX,
  type PassiveBloodPressurePoint,
  type PassiveIntradayDay,
  PassiveIntradayDaySchema,
  type PassiveIntradayHrBucket,
  type TelemetrySource,
} from '@localmed/contracts';
import { localDayStartMs, MS_PER_MINUTE } from '@/features/diary/telemetry/passive-daily';

export const INTRADAY_BUCKET_MS = PASSIVE_INTRADAY_BUCKET_MINUTES * MS_PER_MINUTE;

export class PassiveIntradayFormatError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PassiveIntradayFormatError';
  }
}

export function passiveIntradayRecordId(dayStartMs: number): string {
  return `${PASSIVE_INTRADAY_RECORD_PREFIX}${Math.trunc(dayStartMs)}`;
}

export function isPassiveIntradayRecord(recordId: string): boolean {
  return DIARY_PASSIVE_INTRADAY_RECORD.test(recordId);
}

export function passiveIntradayDayStartMsFromRecordId(recordId: string): number | undefined {
  const raw = DIARY_PASSIVE_INTRADAY_RECORD.exec(recordId)?.[1];
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

export function parsePassiveIntradayDay(value: unknown): PassiveIntradayDay {
  const parsed = PassiveIntradayDaySchema.safeParse(value);
  if (!parsed.success) {
    throw new PassiveIntradayFormatError(
      'Внутрисуточные данные пульса повреждены или некорректны.',
    );
  }
  const data = parsed.data;
  const sortedBuckets = [...data.hrBuckets].toSorted(
    (left, right) => left.bucketStartMs - right.bucketStartMs,
  );
  const sortedBp = data.bpPoints?.length
    ? [...data.bpPoints].toSorted((left, right) => left.atMs - right.atMs)
    : undefined;
  return {
    kind: 'passive_intraday',
    dayStartMs: data.dayStartMs,
    tzOffsetMin: data.tzOffsetMin,
    source: data.source,
    ...(data.deviceLabel ? { deviceLabel: data.deviceLabel } : {}),
    bucketMinutes: PASSIVE_INTRADAY_BUCKET_MINUTES,
    hrBuckets: sortedBuckets,
    ...(sortedBp ? { bpPoints: sortedBp } : {}),
    ...(data.restingHr !== undefined ? { restingHr: data.restingHr } : {}),
    capturedAtMs: data.capturedAtMs,
  };
}

export function parsePassiveIntradayDays(value: unknown): readonly PassiveIntradayDay[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_PASSIVE_INTRADAY_DAYS * 3) {
    throw new PassiveIntradayFormatError('Список внутрисуточных сводок некорректен.');
  }
  const parsed = value.map((item) => parsePassiveIntradayDay(item));
  return mergePassiveIntradayDays([], parsed);
}

function preferIncoming(existing: PassiveIntradayDay, incoming: PassiveIntradayDay): boolean {
  if (incoming.capturedAtMs > existing.capturedAtMs) return true;
  if (incoming.capturedAtMs < existing.capturedAtMs) return false;
  return incoming.hrBuckets.length > existing.hrBuckets.length;
}

/**
 * Strictly idempotent upsert by `dayStartMs`, sorted oldest → newest, capped at the
 * newest `MAX_PASSIVE_INTRADAY_DAYS` (14) days.
 */
export function mergePassiveIntradayDays(
  existing: readonly PassiveIntradayDay[] | undefined,
  incoming: readonly PassiveIntradayDay[] | undefined,
): readonly PassiveIntradayDay[] {
  const byDay = new Map<number, PassiveIntradayDay>();
  for (const item of existing ?? []) {
    const current = byDay.get(item.dayStartMs);
    if (!current || preferIncoming(current, item)) byDay.set(item.dayStartMs, item);
  }
  for (const item of incoming ?? []) {
    const current = byDay.get(item.dayStartMs);
    if (!current || preferIncoming(current, item)) byDay.set(item.dayStartMs, item);
  }
  const sorted = [...byDay.values()].toSorted((left, right) => left.dayStartMs - right.dayStartMs);
  return sorted.length > MAX_PASSIVE_INTRADAY_DAYS
    ? sorted.slice(-MAX_PASSIVE_INTRADAY_DAYS)
    : sorted;
}

export function passiveIntradayFingerprint(day: PassiveIntradayDay): string {
  const text = JSON.stringify([
    day.dayStartMs,
    day.tzOffsetMin,
    day.source,
    day.deviceLabel ?? '',
    day.hrBuckets,
    day.bpPoints ?? null,
    day.restingHr ?? null,
    day.capturedAtMs,
  ]);
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `pi1:${(hash >>> 0).toString(36)}:${text.length}`;
}

export interface IntradayRawHrInput {
  readonly atMs: number;
  readonly bpm: number;
  readonly duringSleep?: boolean | undefined;
  readonly resting?: boolean | undefined;
  readonly deviceLabel?: string | undefined;
}

export interface IntradayRawWorkoutInput {
  readonly startMs: number;
  readonly endMs: number;
}

export interface IntradayRawSleepInput {
  readonly startMs: number;
  readonly endMs: number;
}

export interface IntradayRawBpInput {
  readonly atMs: number;
  readonly systolic: number;
  readonly diastolic: number;
}

function overlapsAny(
  startMs: number,
  endMs: number,
  intervals: readonly { readonly startMs: number; readonly endMs: number }[],
): boolean {
  return intervals.some((interval) => interval.startMs < endMs && interval.endMs > startMs);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Aggregates raw HR samples, workouts, sleep intervals, and BP readings into validated
 * 15-minute `PassiveIntradayDay` records bounded to the newest 14 days.
 */
export function aggregateRawTelemetryToIntradayDays(input: {
  readonly source: TelemetrySource;
  readonly heartRateSamples: readonly IntradayRawHrInput[];
  readonly workouts?: readonly IntradayRawWorkoutInput[] | undefined;
  readonly sleepSessions?: readonly IntradayRawSleepInput[] | undefined;
  readonly bloodPressureSamples?: readonly IntradayRawBpInput[] | undefined;
  readonly tzOffsetMin: number;
  readonly capturedAtMs: number;
}): readonly PassiveIntradayDay[] {
  const workouts = (input.workouts ?? []).filter(
    (w) => Number.isFinite(w.startMs) && Number.isFinite(w.endMs) && w.endMs > w.startMs,
  );
  const sleeps = (input.sleepSessions ?? []).filter(
    (s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs,
  );

  interface BucketAcc {
    sum: number;
    min: number;
    max: number;
    count: number;
    inSleep: boolean;
  }
  interface DayAcc {
    buckets: Map<number, BucketAcc>;
    bp: PassiveBloodPressurePoint[];
    restingSum: number;
    restingCount: number;
    deviceLabel?: string | undefined;
  }

  const byDay = new Map<number, DayAcc>();
  const ensureDay = (dayStartMs: number): DayAcc => {
    let existing = byDay.get(dayStartMs);
    if (!existing) {
      existing = { buckets: new Map(), bp: [], restingSum: 0, restingCount: 0 };
      byDay.set(dayStartMs, existing);
    }
    return existing;
  };

  for (const sample of input.heartRateSamples) {
    if (
      !Number.isFinite(sample.atMs) ||
      !Number.isFinite(sample.bpm) ||
      sample.bpm < 25 ||
      sample.bpm > 240
    ) {
      continue;
    }
    const dayStartMs = localDayStartMs(sample.atMs, input.tzOffsetMin);
    const dayAcc = ensureDay(dayStartMs);
    if (sample.deviceLabel && !dayAcc.deviceLabel) {
      dayAcc.deviceLabel = sample.deviceLabel.trim().slice(0, 80) || undefined;
    }
    if (sample.resting) {
      dayAcc.restingSum += sample.bpm;
      dayAcc.restingCount += 1;
    }
    const offsetInDay = sample.atMs - dayStartMs;
    const slotIndex = Math.max(0, Math.min(95, Math.floor(offsetInDay / INTRADAY_BUCKET_MS)));
    const bucketStartMs = dayStartMs + slotIndex * INTRADAY_BUCKET_MS;
    const acc = dayAcc.buckets.get(bucketStartMs);
    const sampleInSleep =
      sample.duringSleep === true || overlapsAny(sample.atMs, sample.atMs + 1, sleeps);
    if (acc) {
      acc.sum += sample.bpm;
      acc.min = Math.min(acc.min, sample.bpm);
      acc.max = Math.max(acc.max, sample.bpm);
      acc.count += 1;
      if (sampleInSleep) acc.inSleep = true;
    } else {
      dayAcc.buckets.set(bucketStartMs, {
        sum: sample.bpm,
        min: sample.bpm,
        max: sample.bpm,
        count: 1,
        inSleep: sampleInSleep,
      });
    }
  }

  for (const bp of input.bloodPressureSamples ?? []) {
    if (
      !Number.isFinite(bp.atMs) ||
      !Number.isFinite(bp.systolic) ||
      !Number.isFinite(bp.diastolic) ||
      bp.systolic < 50 ||
      bp.systolic > 280 ||
      bp.diastolic < 30 ||
      bp.diastolic > 200 ||
      bp.diastolic >= bp.systolic
    ) {
      continue;
    }
    const dayStartMs = localDayStartMs(bp.atMs, input.tzOffsetMin);
    const dayAcc = ensureDay(dayStartMs);
    if (dayAcc.bp.length < 48) {
      dayAcc.bp.push({
        atMs: Math.trunc(bp.atMs),
        systolic: Math.round(bp.systolic),
        diastolic: Math.round(bp.diastolic),
      });
    }
  }

  const results: PassiveIntradayDay[] = [];
  for (const [dayStartMs, acc] of byDay) {
    const hrBuckets: PassiveIntradayHrBucket[] = [];
    for (const [bucketStartMs, bucket] of acc.buckets) {
      const bucketEndMs = bucketStartMs + INTRADAY_BUCKET_MS;
      const inWorkout = overlapsAny(bucketStartMs, bucketEndMs, workouts);
      const inSleep = bucket.inSleep || overlapsAny(bucketStartMs, bucketEndMs, sleeps);
      hrBuckets.push({
        bucketStartMs,
        meanBpm: round1(bucket.sum / bucket.count),
        minBpm: round1(bucket.min),
        maxBpm: round1(bucket.max),
        sampleCount: Math.min(3600, bucket.count),
        ...(inWorkout ? { inWorkout: true } : {}),
        ...(inSleep ? { inSleep: true } : {}),
      });
    }
    if (hrBuckets.length === 0 && acc.bp.length === 0) continue;
    const restingHr = acc.restingCount > 0 ? round1(acc.restingSum / acc.restingCount) : undefined;
    results.push(
      parsePassiveIntradayDay({
        kind: 'passive_intraday',
        dayStartMs,
        tzOffsetMin: Math.trunc(input.tzOffsetMin),
        source: input.source,
        ...(acc.deviceLabel ? { deviceLabel: acc.deviceLabel } : {}),
        bucketMinutes: PASSIVE_INTRADAY_BUCKET_MINUTES,
        hrBuckets,
        ...(acc.bp.length > 0 ? { bpPoints: acc.bp } : {}),
        ...(restingHr !== undefined ? { restingHr } : {}),
        capturedAtMs: Math.trunc(input.capturedAtMs),
      }),
    );
  }
  return mergePassiveIntradayDays([], results);
}
