import { MAX_PASSIVE_INTRADAY_DAYS } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { localDayStartMs, MS_PER_DAY, MS_PER_MINUTE } from './passive-daily';
import {
  aggregateRawTelemetryToIntradayDays,
  mergePassiveIntradayDays,
  passiveIntradayDayStartMsFromRecordId,
  passiveIntradayRecordId,
} from './passive-intraday';

describe('passive-intraday bucketing, workout flagging & 14-day cap', () => {
  const tzOffsetMin = 180; // UTC+3
  const baseDay = localDayStartMs(Date.parse('2026-11-30T10:00:00+03:00'), tzOffsetMin);

  it('buckets HR into fixed 15-min wall-clock slots, flags workouts & sleep, and keeps BP', () => {
    const days = aggregateRawTelemetryToIntradayDays({
      source: 'apple_health',
      tzOffsetMin,
      capturedAtMs: baseDay + 20 * 60 * MS_PER_MINUTE,
      sleepSessions: [
        { startMs: baseDay + 0 * MS_PER_MINUTE, endMs: baseDay + 420 * MS_PER_MINUTE },
      ],
      workouts: [
        { startMs: baseDay + 600 * MS_PER_MINUTE, endMs: baseDay + 645 * MS_PER_MINUTE }, // 10:00–10:45
      ],
      heartRateSamples: [
        { atMs: baseDay + 120 * MS_PER_MINUTE, bpm: 56 }, // 02:00 sleep
        { atMs: baseDay + 542 * MS_PER_MINUTE, bpm: 72 }, // 09:02
        { atMs: baseDay + 550 * MS_PER_MINUTE, bpm: 78 }, // 09:10 (same 09:00 bucket)
        { atMs: baseDay + 610 * MS_PER_MINUTE, bpm: 148 }, // 10:10 workout
        { atMs: baseDay + 612 * MS_PER_MINUTE, bpm: 152 }, // 10:12 workout
      ],
      bloodPressureSamples: [{ atMs: baseDay + 545 * MS_PER_MINUTE, systolic: 118, diastolic: 76 }],
    });

    expect(days).toHaveLength(1);
    const day = days[0];
    expect(day?.hrBuckets).toHaveLength(3);
    expect(day?.hrBuckets[0]?.inSleep).toBe(true);
    expect(day?.hrBuckets[0]?.inWorkout).toBeUndefined();

    const nineAm = day?.hrBuckets[1];
    expect(nineAm?.bucketStartMs).toBe(baseDay + 540 * MS_PER_MINUTE);
    expect(nineAm?.meanBpm).toBe(75);
    expect(nineAm?.minBpm).toBe(72);
    expect(nineAm?.maxBpm).toBe(78);
    expect(nineAm?.sampleCount).toBe(2);

    const tenAm = day?.hrBuckets[2];
    expect(tenAm?.inWorkout).toBe(true);
    expect(tenAm?.meanBpm).toBe(150);

    expect(day?.bpPoints).toHaveLength(1);
    expect(day?.bpPoints?.[0]?.systolic).toBe(118);

    const recordId = passiveIntradayRecordId(day?.dayStartMs ?? 0);
    expect(passiveIntradayDayStartMsFromRecordId(recordId)).toBe(day?.dayStartMs);
  });

  it('caps merged intraday history strictly to the newest 14 days', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({
      atMs: baseDay - i * MS_PER_DAY + 600 * MS_PER_MINUTE,
      bpm: 70 + (i % 5),
    }));
    const days = aggregateRawTelemetryToIntradayDays({
      source: 'health_connect',
      tzOffsetMin,
      capturedAtMs: baseDay + 700 * MS_PER_MINUTE,
      heartRateSamples: samples,
    });
    const merged = mergePassiveIntradayDays([], days);
    expect(merged).toHaveLength(MAX_PASSIVE_INTRADAY_DAYS);
    expect(merged[merged.length - 1]?.dayStartMs).toBe(baseDay);
  });
});
