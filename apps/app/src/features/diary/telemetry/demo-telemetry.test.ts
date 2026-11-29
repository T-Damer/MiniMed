import { PassiveDailySummarySchema } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';
import { analyzePassiveTelemetry } from '@/features/diary/telemetry/baseline';
import {
  type DemoTelemetryPattern,
  generateDemoPassiveTelemetry,
} from '@/features/diary/telemetry/demo-telemetry';
import {
  localDayStartMs,
  MS_PER_DAY,
  parsePassiveDailySummary,
  sleepOnsetOffsetMin,
  sleepWakeOffsetMin,
} from '@/features/diary/telemetry/passive-daily';

const NOW = new Date(2026, 10, 29, 14, 30);
const TZ_OFFSET = -NOW.getTimezoneOffset() || 0;
const ALL_PATTERNS: readonly DemoTelemetryPattern[] = [
  'stable',
  'sleep_shift',
  'activity_drop',
  'phone_only_gap',
];

function median(values: readonly number[]): number {
  const sorted = [...values].toSorted((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

describe('demo passive telemetry generator', () => {
  it('is strictly deterministic for the same seed and now', () => {
    for (const pattern of ALL_PATTERNS) {
      const first = generateDemoPassiveTelemetry({ pattern, now: NOW, days: 30, seed: 42 });
      const second = generateDemoPassiveTelemetry({ pattern, now: NOW, days: 30, seed: 42 });
      const otherSeed = generateDemoPassiveTelemetry({ pattern, now: NOW, days: 30, seed: 43 });

      expect(JSON.stringify(second)).toBe(JSON.stringify(first));
      expect(otherSeed).not.toEqual(first);
    }
  });

  it('validates all 4 patterns against PassiveDailySummarySchema with unique sorted Unix dayStartMs', () => {
    for (const [index, pattern] of ALL_PATTERNS.entries()) {
      const summaries = generateDemoPassiveTelemetry({
        pattern,
        now: NOW,
        days: 30,
        seed: 100 + index,
      });

      expect(summaries).toHaveLength(30);
      const timestamps = summaries.map((item) => item.dayStartMs);
      expect(new Set(timestamps).size).toBe(30);
      expect(timestamps).toEqual([...timestamps].toSorted((a, b) => a - b));

      for (const summary of summaries) {
        expect(PassiveDailySummarySchema.parse(summary)).toEqual(summary);
        expect(parsePassiveDailySummary(summary)).toEqual(summary);
        expect(Number.isSafeInteger(summary.dayStartMs)).toBe(true);
        expect(summary.capturedAtMs).toBeLessThanOrEqual(NOW.getTime());

        if (summary.sleep) {
          const onsetMin = sleepOnsetOffsetMin(summary);
          const wakeMin = sleepWakeOffsetMin(summary);
          expect(onsetMin).toBeGreaterThanOrEqual(-720);
          expect(onsetMin).toBeLessThanOrEqual(720);
          expect(wakeMin).toBeGreaterThanOrEqual(-180);
          expect(wakeMin).toBeLessThanOrEqual(1440);
          expect(summary.sleep.wakeMs).toBeGreaterThan(summary.sleep.onsetMs);
          expect(summary.sleep.durationMin).toBeGreaterThan(0);
        }
      }
    }
  });

  it('models stable pattern with Xiaomi Smart Band 9 and 1-2 skipped-wear nights', () => {
    const summaries = generateDemoPassiveTelemetry({
      pattern: 'stable',
      now: NOW,
      days: 30,
      seed: 7,
    });

    const skipped = summaries.filter(
      (item) => item.sleep === undefined && item.cardio === undefined,
    );
    expect(skipped.length).toBeGreaterThanOrEqual(1);
    expect(skipped.length).toBeLessThanOrEqual(2);
    for (const item of skipped) {
      expect(item.completeness).toBe(0.3);
      expect(item.wearableConnected).toBe(true);
      expect(item.deviceLabel).toBe('Xiaomi Smart Band 9');
    }

    const worn = summaries.filter((item) => item.sleep !== undefined);
    expect(worn.length).toBeGreaterThanOrEqual(28);
    for (const item of worn) {
      expect(item.source).toBe('health_connect');
      expect(item.wearableConnected).toBe(true);
      expect(item.deviceLabel).toBe('Xiaomi Smart Band 9');
      expect(item.sleep?.durationMin).toBeGreaterThanOrEqual(440);
      expect(item.sleep?.durationMin).toBeLessThanOrEqual(470);
      const onset = sleepOnsetOffsetMin(item);
      expect(onset).toBeGreaterThanOrEqual(-30);
      expect(onset).toBeLessThanOrEqual(15);
      expect(item.completeness).toBeGreaterThanOrEqual(0.85);
      expect(item.completeness).toBeLessThanOrEqual(1);
    }
  });

  it('models sleep_shift with >=5 consecutive recent nights of shortened and delayed sleep', () => {
    const summaries = generateDemoPassiveTelemetry({
      pattern: 'sleep_shift',
      now: NOW,
      days: 30,
      seed: 19,
    });

    const earlier = summaries.slice(0, 24);
    const recent = summaries.slice(-6);
    const earlierMedianDuration = median(earlier.map((item) => item.sleep?.durationMin ?? 0));
    const earlierMedianOnset = median(earlier.map((item) => sleepOnsetOffsetMin(item) ?? 0));

    let consecutiveShifted = 0;
    let maxConsecutive = 0;
    for (const item of recent) {
      expect(item.deviceLabel).toBe('Xiaomi Smart Band 9');
      const duration = item.sleep?.durationMin ?? 0;
      const onset = sleepOnsetOffsetMin(item) ?? 0;
      const nightSteps = item.activity?.nightSteps ?? 0;

      const isShortened = earlierMedianDuration - duration >= 90;
      const isDelayed = onset - earlierMedianOnset >= 90;
      if (isShortened && isDelayed) {
        consecutiveShifted += 1;
        maxConsecutive = Math.max(maxConsecutive, consecutiveShifted);
      } else {
        consecutiveShifted = 0;
      }
      expect(nightSteps).toBeGreaterThanOrEqual(250);
      expect(nightSteps).toBeLessThanOrEqual(650);
    }
    expect(maxConsecutive).toBeGreaterThanOrEqual(5);
  });

  it('models activity_drop with >=5 consecutive recent days of <50% steps and >=8 bpm HR rise', () => {
    const summaries = generateDemoPassiveTelemetry({
      pattern: 'activity_drop',
      now: NOW,
      days: 30,
      seed: 23,
    });

    const earlier = summaries.slice(0, 24);
    const recent = summaries.slice(-6);
    const earlierMedianSteps = median(earlier.map((item) => item.activity?.steps ?? 0));
    const earlierMedianRestingHr = median(earlier.map((item) => item.cardio?.restingHr ?? 0));
    const earlierMedianSleepHr = median(earlier.map((item) => item.cardio?.sleepMeanHr ?? 0));

    let consecutiveDropped = 0;
    let maxConsecutive = 0;
    for (const item of recent) {
      expect(item.deviceLabel).toBe('Amazfit Band 7');
      const steps = item.activity?.steps ?? 0;
      const restingHr = item.cardio?.restingHr ?? 0;
      const sleepMeanHr = item.cardio?.sleepMeanHr ?? 0;

      const lowSteps = steps < earlierMedianSteps * 0.5;
      const highRestingHr = restingHr - earlierMedianRestingHr >= 8;
      const highSleepHr = sleepMeanHr - earlierMedianSleepHr >= 8;

      if (lowSteps && highRestingHr && highSleepHr) {
        consecutiveDropped += 1;
        maxConsecutive = Math.max(maxConsecutive, consecutiveDropped);
      } else {
        consecutiveDropped = 0;
      }
    }
    expect(maxConsecutive).toBeGreaterThanOrEqual(5);
  });

  it('models phone_only_gap with wearableConnected: false, no sleep/cardio, and optional trailingGapDays', () => {
    const todayStartMs = localDayStartMs(NOW.getTime(), TZ_OFFSET);
    const active = generateDemoPassiveTelemetry({
      pattern: 'phone_only_gap',
      now: NOW,
      days: 30,
      seed: 31,
    });

    expect(active).toHaveLength(30);
    expect(active.at(-1)?.dayStartMs).toBe(todayStartMs);
    for (const item of active) {
      expect(item.source).toBe('phone_steps');
      expect(item.wearableConnected).toBe(false);
      expect(item.deviceLabel).toBeUndefined();
      expect(item.sleep).toBeUndefined();
      expect(item.cardio).toBeUndefined();
      expect('sleep' in item).toBe(false);
      expect('cardio' in item).toBe(false);
      expect(item.activity).toEqual({ steps: expect.any(Number) });
      expect(item.completeness).toBeGreaterThanOrEqual(0.7);
      expect(item.completeness).toBeLessThanOrEqual(0.85);
    }

    const withGap = generateDemoPassiveTelemetry({
      pattern: 'phone_only_gap',
      now: NOW,
      days: 30,
      seed: 31,
      trailingGapDays: 6,
    });

    expect(withGap).toHaveLength(24);
    expect(withGap[0]?.dayStartMs).toBe(todayStartMs - 29 * MS_PER_DAY);
    expect(withGap.at(-1)?.dayStartMs).toBe(todayStartMs - 6 * MS_PER_DAY);
    for (let offset = 0; offset < 6; offset += 1) {
      const omittedDayStartMs = todayStartMs - offset * MS_PER_DAY;
      expect(withGap.some((item) => item.dayStartMs === omittedDayStartMs)).toBe(false);
    }
  });

  it('produces the expected neutral baseline flags for every demo pattern', () => {
    const asOfMs = NOW.getTime();

    const stable = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({ pattern: 'stable', now: NOW, days: 30, seed: 7 }),
      asOfMs,
      tzOffsetMin: TZ_OFFSET,
    });
    expect(stable.baseline.calibrated).toBe(true);
    expect(stable.flags).toEqual([]);
    expect(stable.recentCoverage7d.wearableDays).toBeGreaterThanOrEqual(5);

    const sleepShift = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({
        pattern: 'sleep_shift',
        now: NOW,
        days: 35,
        seed: 19,
      }),
      asOfMs,
      tzOffsetMin: TZ_OFFSET,
    });
    expect(sleepShift.flags.map((flag) => flag.kind)).toEqual(
      expect.arrayContaining(['sleep_shortening', 'sleep_phase_shift']),
    );

    const activityDrop = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({
        pattern: 'activity_drop',
        now: NOW,
        days: 30,
        seed: 23,
      }),
      asOfMs,
      tzOffsetMin: TZ_OFFSET,
    });
    expect(activityDrop.flags.map((flag) => flag.kind)).toEqual(
      expect.arrayContaining(['activity_drop', 'resting_hr_rise']),
    );

    const phoneActive = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({
        pattern: 'phone_only_gap',
        now: NOW,
        days: 30,
        seed: 31,
      }),
      asOfMs,
      tzOffsetMin: TZ_OFFSET,
    });
    expect(phoneActive.recentCoverage7d).toEqual({
      validDays: 7,
      totalDays: 7,
      wearableDays: 0,
      phoneOnlyDays: 7,
    });
    expect(phoneActive.sleepRegularity7d).toBeNull();

    const phoneGap = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({
        pattern: 'phone_only_gap',
        now: NOW,
        days: 30,
        seed: 31,
        trailingGapDays: 6,
      }),
      asOfMs,
      tzOffsetMin: TZ_OFFSET,
    });
    expect(phoneGap.flags).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'engagement_gap', days: 6 })]),
    );
  });
});
