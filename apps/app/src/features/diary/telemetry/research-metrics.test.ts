import type { PassiveDailySummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import { generateDemoPassiveTelemetry } from '@/features/diary/telemetry/demo-telemetry';
import { localDayIndex, MS_PER_DAY, MS_PER_MINUTE } from '@/features/diary/telemetry/passive-daily';
import {
  computePatientTelemetryQuality,
  summarizeCohortTelemetryQuality,
} from '@/features/diary/telemetry/research-metrics';

const TZ_MSK = 180;

function dayStart(year: number, month: number, day: number, tzOffsetMin = TZ_MSK): number {
  return Date.UTC(year, month - 1, day, 0, 0, 0) - tzOffsetMin * MS_PER_MINUTE;
}

interface SummarySpec {
  readonly dayStartMs: number;
  readonly tzOffsetMin?: number;
  readonly wearableConnected?: boolean;
  readonly completeness?: number;
  readonly sleepDurationMin?: number | null;
  readonly sleepOnsetMin?: number;
  readonly steps?: number | null;
  readonly restingHr?: number | null;
}

function makeSummary(spec: SummarySpec): PassiveDailySummary {
  const tzOffsetMin = spec.tzOffsetMin ?? TZ_MSK;
  const dMs = spec.dayStartMs;
  const durationMin = spec.sleepDurationMin === undefined ? 450 : spec.sleepDurationMin;
  const onsetMin = spec.sleepOnsetMin ?? -30;

  return {
    kind: 'passive_daily',
    dayStartMs: dMs,
    tzOffsetMin,
    source: spec.wearableConnected === false ? 'phone_steps' : 'health_connect',
    wearableConnected: spec.wearableConnected ?? true,
    completeness: spec.completeness ?? 0.9,
    ...(durationMin !== null
      ? {
          sleep: {
            onsetMs: dMs + onsetMin * MS_PER_MINUTE,
            wakeMs: dMs + (onsetMin + durationMin) * MS_PER_MINUTE,
            durationMin,
          },
        }
      : {}),
    ...(spec.steps !== null ? { activity: { steps: spec.steps ?? 7000 } } : {}),
    ...(spec.restingHr !== null
      ? { cardio: { sleepMeanHr: spec.restingHr ?? 60, restingHr: spec.restingHr ?? 60 } }
      : {}),
    capturedAtMs: dMs + 22 * 3_600_000,
  };
}

describe('computePatientTelemetryQuality', () => {
  it('computes exact weekday missingness (e.g., all Sundays missing -> sun: 100, mon..sat: 0)', () => {
    // 2026-11-23 is a known Monday. Cover 2 full weeks: 2026-11-23 .. 2026-12-06 (14 days).
    const monStart = dayStart(2026, 11, 23);
    const monIdx = localDayIndex(monStart, TZ_MSK);
    expect((((monIdx + 3) % 7) + 7) % 7).toBe(0);

    const summaries: PassiveDailySummary[] = [];
    for (let offset = 0; offset < 14; offset += 1) {
      const dMs = monStart + offset * MS_PER_DAY;
      const isSunday = offset % 7 === 6;
      if (isSunday && offset === 6) {
        // Missing completely on first Sunday
        continue;
      }
      if (isSunday && offset === 13) {
        // Low-completeness (< 0.6) on second Sunday
        summaries.push(makeSummary({ dayStartMs: dMs, completeness: 0.4 }));
        continue;
      }
      summaries.push(makeSummary({ dayStartMs: dMs }));
    }

    const result = computePatientTelemetryQuality({
      summaries,
      startMs: monStart,
      endMs: monStart + 13 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });

    expect(result.observedDays).toBe(14);
    expect(result.validDays).toBe(12);
    expect(result.validPct).toBe(85.7);
    expect(result.wearableDays).toBe(12);
    expect(result.phoneOnlyDays).toBe(0);
    expect(result.sleepValidDays).toBe(12);
    expect(result.hrValidDays).toBe(12);
    expect(result.missingByWeekdayPct).toEqual({
      mon: 0,
      tue: 0,
      wed: 0,
      thu: 0,
      fri: 0,
      sat: 0,
      sun: 100,
    });
  });

  it('coalesces consecutive shift days into distinct episodes on generateDemoPassiveTelemetry', () => {
    const now = new Date(Date.UTC(2026, 10, 29, 12, 0, 0));
    const endMs = dayStart(2026, 11, 29, 0);
    const startMs = endMs - 29 * MS_PER_DAY;

    const stableSummaries = generateDemoPassiveTelemetry({
      pattern: 'stable',
      now,
      days: 30,
      seed: 7,
      tzOffsetMin: 0,
    });
    const stableQuality = computePatientTelemetryQuality({
      summaries: stableSummaries,
      diaryEntryTimesMs: stableSummaries.map((item) => item.dayStartMs + 12 * 3_600_000),
      startMs,
      endMs,
      tzOffsetMin: 0,
    });
    expect(stableQuality.shiftEpisodes).toEqual([]);
    expect(stableQuality.shiftsPerPatientMonth).toBe(0);

    const shiftSummaries = generateDemoPassiveTelemetry({
      pattern: 'sleep_shift',
      now,
      days: 30,
      seed: 19,
      tzOffsetMin: 0,
    });
    const shiftQuality = computePatientTelemetryQuality({
      summaries: shiftSummaries,
      diaryEntryTimesMs: shiftSummaries.map((item) => item.dayStartMs + 12 * 3_600_000),
      startMs,
      endMs,
      tzOffsetMin: 0,
    });

    expect(shiftQuality.shiftEpisodes).toHaveLength(2);
    expect(shiftQuality.shiftEpisodes.map((episode) => episode.kind).toSorted()).toEqual([
      'sleep_phase_shift',
      'sleep_shortening',
    ]);
    for (const episode of shiftQuality.shiftEpisodes) {
      expect(episode.days).toBe(6);
      expect(episode.startMs).toBe(endMs - 5 * MS_PER_DAY);
      expect(episode.detectedAtMs).toBe(endMs - 2 * MS_PER_DAY);
      expect(episode.endMs).toBe(endMs);
    }
    expect(shiftQuality.shiftsPerPatientMonth).toBe(2);
  });

  it('computes shiftsPerPatientMonth accurately for arbitrary observation spans', () => {
    const startMs = dayStart(2026, 11, 1);
    const summaries = Array.from({ length: 15 }, (_, index) =>
      makeSummary({
        dayStartMs: startMs + index * MS_PER_DAY,
        sleepDurationMin: index >= 10 ? 300 : 460,
      }),
    );

    const quality = computePatientTelemetryQuality({
      summaries,
      diaryEntryTimesMs: summaries.map((item) => item.dayStartMs + 10 * 3_600_000),
      startMs,
      endMs: startMs + 14 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });

    // 1 sleep_shortening episode over 15 observed days -> 1 / (15/30) = 2.0
    expect(quality.shiftEpisodes).toHaveLength(1);
    expect(quality.shiftEpisodes[0]?.kind).toBe('sleep_shortening');
    expect(quality.shiftsPerPatientMonth).toBe(2);
  });

  it('computes positive leadTimeDays and medianLeadTimeDays within 1..21 days after detection', () => {
    const startMs = dayStart(2026, 10, 1);
    // Days 0..9: baseline; days 10..15: sleep_shortening (detected on day 13);
    // days 16..29: normal; days 30..35: activity_drop (detected on day 33); days 36..59: normal.
    const summaries: PassiveDailySummary[] = [];
    for (let day = 0; day < 60; day += 1) {
      const dMs = startMs + day * MS_PER_DAY;
      summaries.push(
        makeSummary({
          dayStartMs: dMs,
          sleepDurationMin: day >= 10 && day <= 15 ? 300 : 460,
          steps: day >= 30 && day <= 35 ? 2000 : 7500,
        }),
      );
    }

    const firstDetectedMs = startMs + 13 * MS_PER_DAY;
    const secondDetectedMs = startMs + 33 * MS_PER_DAY;

    const quality = computePatientTelemetryQuality({
      summaries,
      diaryEntryTimesMs: summaries.map((item) => item.dayStartMs + 9 * 3_600_000),
      clinicalEventTimesMs: [
        firstDetectedMs - 2 * MS_PER_DAY, // before detection -> ignored
        firstDetectedMs + 12 * 3_600_000, // same day (0 days) -> ignored
        firstDetectedMs + 5 * MS_PER_DAY + 14 * 3_600_000, // 5 days after 1st detection
        secondDetectedMs + 9 * MS_PER_DAY + 8 * 3_600_000, // 9 days after 2nd detection
        secondDetectedMs + 22 * MS_PER_DAY, // >21 days -> ignored
      ],
      startMs,
      endMs: startMs + 59 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });

    expect(quality.shiftEpisodes).toHaveLength(2);
    expect(quality.leadTimeDays).toEqual([5, 9]);
    expect(quality.medianLeadTimeDays).toBe(7);
  });

  it('separates wearable vs phone-only days and handles zero-day/empty inputs without NaN/Infinity', () => {
    const startMs = dayStart(2026, 11, 2);
    const mixedSummaries = [
      makeSummary({ dayStartMs: startMs, wearableConnected: true, completeness: 0.9 }),
      makeSummary({
        dayStartMs: startMs + MS_PER_DAY,
        wearableConnected: false,
        completeness: 0.75,
        sleepDurationMin: null,
        restingHr: null,
      }),
      makeSummary({
        dayStartMs: startMs + 2 * MS_PER_DAY,
        wearableConnected: true,
        completeness: 0.3,
      }),
    ];

    const mixed = computePatientTelemetryQuality({
      summaries: mixedSummaries,
      startMs,
      endMs: startMs + 2 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });
    expect(mixed.observedDays).toBe(3);
    expect(mixed.validDays).toBe(2);
    expect(mixed.wearableDays).toBe(1);
    expect(mixed.phoneOnlyDays).toBe(1);
    expect(mixed.sleepValidDays).toBe(1);
    expect(mixed.hrValidDays).toBe(1);

    const empty = computePatientTelemetryQuality({
      summaries: [],
      startMs: dayStart(2026, 11, 10),
      endMs: dayStart(2026, 11, 1),
      tzOffsetMin: TZ_MSK,
    });
    expect(empty).toEqual({
      observedDays: 0,
      validDays: 0,
      validPct: 0,
      wearableDays: 0,
      phoneOnlyDays: 0,
      sleepValidDays: 0,
      hrValidDays: 0,
      missingByWeekdayPct: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
      shiftEpisodes: [],
      shiftsPerPatientMonth: 0,
      leadTimeDays: [],
      medianLeadTimeDays: null,
    });
  });
});

describe('summarizeCohortTelemetryQuality', () => {
  it('handles empty and zero-day cohorts without NaN or Infinity', () => {
    expect(summarizeCohortTelemetryQuality([])).toEqual({
      patientCount: 0,
      totalObservedDays: 0,
      totalValidDays: 0,
      validPct: 0,
      wearablePct: 0,
      totalShiftEpisodes: 0,
      shiftsPerPatientMonth: 0,
      medianLeadTimeDays: null,
      missingByWeekdayPct: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
    });

    const zeroDay = computePatientTelemetryQuality({
      summaries: [],
      startMs: dayStart(2026, 11, 5),
      endMs: dayStart(2026, 11, 1),
    });
    expect(summarizeCohortTelemetryQuality([zeroDay])).toEqual({
      patientCount: 1,
      totalObservedDays: 0,
      totalValidDays: 0,
      validPct: 0,
      wearablePct: 0,
      totalShiftEpisodes: 0,
      shiftsPerPatientMonth: 0,
      medianLeadTimeDays: null,
      missingByWeekdayPct: { mon: 0, tue: 0, wed: 0, thu: 0, fri: 0, sat: 0, sun: 0 },
    });
  });

  it('aggregates coverage, shift rate, lead times, and weekday missingness across patients', () => {
    const startMs = dayStart(2026, 11, 23); // Monday
    const patientA = computePatientTelemetryQuality({
      summaries: Array.from({ length: 14 }, (_, i) =>
        makeSummary({
          dayStartMs: startMs + i * MS_PER_DAY,
          wearableConnected: true,
          sleepDurationMin: i >= 10 ? 300 : 460,
        }),
      ),
      diaryEntryTimesMs: Array.from({ length: 14 }, (_, i) => startMs + i * MS_PER_DAY + 3_600_000),
      clinicalEventTimesMs: [startMs + (13 + 4) * MS_PER_DAY], // 4 days after detection on day 13
      startMs,
      endMs: startMs + 13 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });

    const patientB = computePatientTelemetryQuality({
      summaries: Array.from({ length: 14 }, (_, i) =>
        i % 7 === 6
          ? null
          : makeSummary({
              dayStartMs: startMs + i * MS_PER_DAY,
              wearableConnected: false,
              sleepDurationMin: null,
              restingHr: null,
            }),
      ).filter((item): item is PassiveDailySummary => item !== null),
      diaryEntryTimesMs: Array.from({ length: 14 }, (_, i) => startMs + i * MS_PER_DAY + 3_600_000),
      startMs,
      endMs: startMs + 13 * MS_PER_DAY,
      tzOffsetMin: TZ_MSK,
    });

    const cohort = summarizeCohortTelemetryQuality([patientA, patientB]);
    expect(cohort.patientCount).toBe(2);
    expect(cohort.totalObservedDays).toBe(28);
    expect(cohort.totalValidDays).toBe(26);
    expect(cohort.validPct).toBe(92.9);
    expect(cohort.wearablePct).toBe(50);
    expect(cohort.totalShiftEpisodes).toBe(1);
    expect(cohort.shiftsPerPatientMonth).toBe(1.07);
    expect(cohort.medianLeadTimeDays).toBe(4);
    expect(cohort.missingByWeekdayPct).toEqual({
      mon: 0,
      tue: 0,
      wed: 0,
      thu: 0,
      fri: 0,
      sat: 0,
      sun: 50,
    });
  });
});
