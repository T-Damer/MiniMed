import type { PassiveDailySummary } from '@localmed/contracts';
import { describe, expect, it } from 'vitest';

import {
  analyzePassiveTelemetry,
  calibrateBaseline,
  circularOnsetDiffMin,
  circularOnsetMedianMin,
  DEFAULT_BASELINE_CONFIG,
  iqr,
  median,
  sleepRegularityIndex,
} from '@/features/diary/telemetry/baseline';
import {
  MS_PER_DAY,
  MS_PER_MINUTE,
  mergePassiveDailySummaries,
  parsePassiveDailySummary,
} from '@/features/diary/telemetry/passive-daily';

const DEFAULT_TZ = 180;

function dayStart(year: number, month: number, day: number, tzOffsetMin = DEFAULT_TZ): number {
  return Date.UTC(year, month - 1, day, 0, 0, 0) - tzOffsetMin * MS_PER_MINUTE;
}

interface SleepSpec {
  readonly onsetMin: number;
  readonly wakeMin: number;
  readonly durationMin: number;
}

interface SummaryOverrides {
  readonly dayStartMs: number;
  readonly tzOffsetMin?: number;
  readonly source?: PassiveDailySummary['source'];
  readonly wearableConnected?: boolean;
  readonly completeness?: number;
  readonly sleep?: SleepSpec | null | undefined;
  readonly activity?: PassiveDailySummary['activity'];
  readonly cardio?: PassiveDailySummary['cardio'];
  readonly capturedAtMs?: number;
}

function makeSummary(overrides: SummaryOverrides): PassiveDailySummary {
  const hasSleep = 'sleep' in overrides;
  const hasActivity = 'activity' in overrides;
  const hasCardio = 'cardio' in overrides;
  const tzOffsetMin = overrides.tzOffsetMin ?? DEFAULT_TZ;
  const dMs = overrides.dayStartMs;

  const sleepSpec = hasSleep ? overrides.sleep : { onsetMin: -40, wakeMin: 430, durationMin: 470 };
  const sleep =
    sleepSpec != null
      ? {
          onsetMs: dMs + sleepSpec.onsetMin * MS_PER_MINUTE,
          wakeMs: dMs + sleepSpec.wakeMin * MS_PER_MINUTE,
          durationMin: sleepSpec.durationMin,
        }
      : sleepSpec;

  return {
    kind: 'passive_daily',
    dayStartMs: dMs,
    tzOffsetMin,
    source: overrides.source ?? 'health_connect',
    wearableConnected: overrides.wearableConnected ?? true,
    completeness: overrides.completeness ?? 0.9,
    ...(sleep !== undefined ? { sleep } : {}),
    ...(hasActivity ? { activity: overrides.activity } : { activity: { steps: 7000 } }),
    ...(hasCardio ? { cardio: overrides.cardio } : { cardio: { sleepMeanHr: 58, restingHr: 60 } }),
    capturedAtMs: overrides.capturedAtMs ?? dMs + 8 * 3_600_000,
  };
}

function buildBaselineSeries(
  firstDayMs: number,
  days: number,
  perDay?: (index: number, dayStartMs: number) => Partial<SummaryOverrides>,
): PassiveDailySummary[] {
  const list: PassiveDailySummary[] = [];
  for (let i = 0; i < days; i += 1) {
    const baseMs = firstDayMs + i * MS_PER_DAY;
    const extra = perDay?.(i, baseMs) ?? {};
    const tz = extra.tzOffsetMin ?? DEFAULT_TZ;
    // If tz differs from DEFAULT_TZ, align dayStartMs to local midnight in that tz
    const dayStartMs =
      extra.dayStartMs ?? (tz === DEFAULT_TZ ? baseMs : baseMs + (DEFAULT_TZ - tz) * MS_PER_MINUTE);
    list.push(makeSummary({ ...extra, dayStartMs, tzOffsetMin: tz }));
  }
  return list;
}

const NOV_1 = dayStart(2026, 11, 1);
const OCT_1 = dayStart(2026, 10, 1);

describe('baseline math helpers', () => {
  it('computes median and iqr robustly and handles empty/edge inputs', () => {
    expect(median([])).toBeNull();
    expect(median([Number.NaN, Number.POSITIVE_INFINITY])).toBeNull();
    expect(median([42])).toBe(42);
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 30, 20])).toBe(25);

    expect(iqr([])).toBeNull();
    expect(iqr([15])).toBe(0);
    expect(iqr([10, 10, 10, 10])).toBe(0);
    expect(iqr([10, 20, 30, 40])).toBe(15);
  });

  it('computes signed circular onset differences across midnight in (-720, +720]', () => {
    expect(circularOnsetDiffMin(20, -30)).toBe(50);
    expect(circularOnsetDiffMin(-30, 20)).toBe(-50);
    expect(circularOnsetDiffMin(20, 1410)).toBe(50);
    expect(circularOnsetDiffMin(1410, 20)).toBe(-50);
    expect(circularOnsetDiffMin(150, -40)).toBe(190);
    expect(circularOnsetDiffMin(-40, 150)).toBe(-190);
    expect(circularOnsetDiffMin(720, 0)).toBe(720);
    expect(circularOnsetDiffMin(-720, 0)).toBe(720);
    expect(Object.is(circularOnsetDiffMin(-30, -30), 0)).toBe(true);
  });

  it('computes midnight-safe circular onset median', () => {
    expect(circularOnsetMedianMin([])).toBeNull();
    expect(circularOnsetMedianMin([-30])).toBe(-30);
    expect(circularOnsetMedianMin([-40, -20, 0, 20])).toBe(-10);
    expect(circularOnsetMedianMin([1410, 1430, 10])).toBe(-10);
    expect(circularOnsetMedianMin([-30, -10, 20])).toBe(-10);
  });

  it('computes 7-day sleepRegularityIndex across midnight and excludes invalid nights', () => {
    const fewNights = buildBaselineSeries(NOV_1, 3, (i) => (i < 2 ? { completeness: 0.4 } : {}));
    expect(sleepRegularityIndex(fewNights)).toBeNull();

    const regularAcrossMidnight = buildBaselineSeries(NOV_1, 7, (i) => ({
      sleep: {
        onsetMin: [-25, -15, -5, 5, 15, -10, 0][i] ?? 0,
        wakeMin: 430,
        durationMin: 440,
      },
    }));
    const reg = sleepRegularityIndex(regularAcrossMidnight);
    expect(reg).not.toBeNull();
    expect(reg?.nights).toBe(7);
    expect(reg?.iqrMin).toBeLessThanOrEqual(20);
    expect(reg?.sdMin).toBeLessThan(15);
    expect(reg?.score).toBeGreaterThanOrEqual(85);

    const irregular = buildBaselineSeries(NOV_1, 7, (i) => ({
      sleep: {
        onsetMin: [-180, 120, -120, 180, -60, 150, -90][i] ?? 0,
        wakeMin: 450,
        durationMin: 400,
      },
    }));
    const irreg = sleepRegularityIndex(irregular);
    expect(irreg).not.toBeNull();
    expect(irreg?.score).toBeLessThan(reg?.score ?? 100);
  });
});

describe('calibrateBaseline', () => {
  it('stays uncalibrated below 10 valid days and calibrates at >= 10 valid days', () => {
    const nineDays = buildBaselineSeries(NOV_1, 9);
    const uncalibrated = calibrateBaseline(nineDays);
    expect(uncalibrated.calibrated).toBe(false);
    expect(uncalibrated.validDays).toBe(9);
    expect(uncalibrated.minCalibrationDays).toBe(DEFAULT_BASELINE_CONFIG.minCalibrationDays);

    const tenDays = buildBaselineSeries(NOV_1, 10);
    const calibrated = calibrateBaseline(tenDays);
    expect(calibrated.calibrated).toBe(true);
    expect(calibrated.validDays).toBe(10);
    expect(calibrated.sleepDurationMin.median).toBe(470);
    expect(calibrated.sleepOnsetMin.median).toBe(-40);
    expect(calibrated.steps.median).toBe(7000);
    expect(calibrated.restingHr.median).toBe(58);
  });

  it('excludes low-completeness days and null/undefined channels without treating them as 0', () => {
    const series = [
      ...buildBaselineSeries(NOV_1, 10),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 11),
        completeness: 0.59,
        sleep: { onsetMin: 300, wakeMin: 400, durationMin: 100 },
        activity: { steps: 0 },
        cardio: { sleepMeanHr: 120 },
      }),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 12),
        completeness: 0.9,
        sleep: null,
        activity: undefined,
        cardio: null,
      }),
    ];

    const baseline = calibrateBaseline(series);
    expect(baseline.calibrated).toBe(true);
    expect(baseline.validDays).toBe(11);
    expect(baseline.sleepDurationMin.validDays).toBe(10);
    expect(baseline.sleepDurationMin.median).toBe(470);
    expect(baseline.steps.validDays).toBe(10);
    expect(baseline.steps.median).toBe(7000);
    expect(baseline.restingHr.validDays).toBe(10);
    expect(baseline.restingHr.median).toBe(58);
  });

  it('treats explicit activity.steps === 0 on valid days as 0 while excluding missing activity', () => {
    const series = buildBaselineSeries(NOV_1, 10, (i) =>
      i < 5 ? { activity: { steps: 0 } } : { activity: { steps: 1000 } },
    );
    const baseline = calibrateBaseline(series);
    expect(baseline.steps.validDays).toBe(10);
    expect(baseline.steps.median).toBe(500);

    const allZeroSteps = buildBaselineSeries(NOV_1, 10, () => ({
      activity: { steps: 0 },
    }));
    const zeroBaseline = calibrateBaseline(allZeroSteps);
    expect(zeroBaseline.steps.median).toBe(0);
  });

  it('respects 14-28 day calibration windows and excludeRecentDays', () => {
    const thirtyDays = buildBaselineSeries(OCT_1, 30, (i) =>
      i >= 26
        ? { sleep: { onsetMin: 150, wakeMin: 360, durationMin: 210 } }
        : { sleep: { onsetMin: -40, wakeMin: 430, durationMin: 470 } },
    );
    const excluded = calibrateBaseline(thirtyDays, {
      asOfMs: dayStart(2026, 10, 30) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
      excludeRecentDays: 4,
      config: { calibrationWindowDays: 14 },
    });
    expect(excluded.validDays).toBe(14);
    expect(excluded.windowStartMs).toBe(dayStart(2026, 10, 13));
    expect(excluded.windowEndMs).toBe(dayStart(2026, 10, 26));
    expect(excluded.sleepDurationMin.median).toBe(470);
    expect(excluded.sleepOnsetMin.median).toBe(-40);
  });

  it('uses sleepMeanHr ?? restingHr and handles timezone offset variations deterministically', () => {
    const offsets = [180, 0, -300, 540, 60];
    const series = buildBaselineSeries(NOV_1, 10, (i) => ({
      tzOffsetMin: offsets[i % offsets.length] ?? 180,
      sleep: { onsetMin: -40, wakeMin: 430, durationMin: 470 },
      cardio: i % 2 === 0 ? { sleepMeanHr: 56, restingHr: 64 } : { restingHr: 60 },
    }));

    const baseline = calibrateBaseline(series);
    expect(baseline.calibrated).toBe(true);
    expect(baseline.sleepOnsetMin.median).toBe(-40);
    expect(baseline.restingHr.median).toBe(58);
  });
});

describe('analyzePassiveTelemetry sustained-shift detection', () => {
  it('suppresses 1-3 day blips across all physiological channels (anti-alert-fatigue)', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 14);
    const threeDayBlip = buildBaselineSeries(dayStart(2026, 11, 15), 3, () => ({
      sleep: { onsetMin: 150, wakeMin: 360, durationMin: 210 },
      activity: { steps: 1000 },
      cardio: { sleepMeanHr: 75 },
    }));

    const result = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...threeDayBlip],
      asOfMs: dayStart(2026, 11, 17) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    expect(result.baseline.calibrated).toBe(true);
    expect(result.flags).toEqual([]);
  });

  it('does not trigger when a 3-day blip is broken by a normal day', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10);
    const broken = [
      ...buildBaselineSeries(dayStart(2026, 11, 11), 3, () => ({
        sleep: { onsetMin: -40, wakeMin: 260, durationMin: 300 },
      })),
      makeSummary({ dayStartMs: dayStart(2026, 11, 14) }),
      ...buildBaselineSeries(dayStart(2026, 11, 15), 3, () => ({
        sleep: { onsetMin: -40, wakeMin: 260, durationMin: 300 },
      })),
    ];

    const result = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...broken],
      asOfMs: dayStart(2026, 11, 17) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    expect(result.flags).toEqual([]);
  });

  it('triggers sleep_shortening after >= 4 consecutive short nights with neutral Russian copy', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10);
    const shortNights = buildBaselineSeries(dayStart(2026, 11, 11), 4, () => ({
      sleep: { onsetMin: -40, wakeMin: 320, durationMin: 360 },
    }));

    const result = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...shortNights],
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    const flag = result.flags.find((item) => item.kind === 'sleep_shortening');
    expect(flag).toBeDefined();
    expect(flag?.days).toBe(4);
    expect(flag?.label).toBe('Сон короче обычного 4 ночи подряд');
    expect(flag?.label).not.toMatch(/диагноз|риск|рецидив|мани|депресс/iu);
    expect(flag?.description).not.toMatch(/диагноз|риск|рецидив|мани|депресс/iu);
  });

  it('triggers sleep_phase_shift across midnight (23:20 -> 02:30) after >= 4 consecutive nights', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10, () => ({
      sleep: { onsetMin: -40, wakeMin: 430, durationMin: 470 },
    }));
    const shiftedNights = buildBaselineSeries(dayStart(2026, 11, 11), 4, () => ({
      sleep: { onsetMin: 150, wakeMin: 610, durationMin: 460 },
    }));

    const result = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...shiftedNights],
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    expect(result.flags.map((item) => item.kind)).toEqual(['sleep_phase_shift']);
    const flag = result.flags[0];
    expect(flag?.label).toBe('Сдвиг времени засыпания 4 ночи подряд');
    expect(flag?.baselineValue).toBe(-40);
    expect(flag?.recentMedian).toBe(150);
  });

  it('triggers activity_drop only when baseline median > 0 and steps < 50% for >= 4 days', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10, () => ({
      activity: { steps: 8000 },
    }));
    const lowSteps = buildBaselineSeries(dayStart(2026, 11, 11), 4, () => ({
      activity: { steps: 3200 },
    }));

    const dropped = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...lowSteps],
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    const dropFlag = dropped.flags.find((item) => item.kind === 'activity_drop');
    expect(dropFlag?.label).toBe('Снижение числа шагов 4 дня подряд');

    const exactHalf = buildBaselineSeries(dayStart(2026, 11, 11), 4, () => ({
      activity: { steps: 4000 },
    }));
    const notDropped = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...exactHalf],
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(notDropped.flags.some((item) => item.kind === 'activity_drop')).toBe(false);

    const zeroBaseline = buildBaselineSeries(NOV_1, 14, () => ({
      activity: { steps: 0 },
    }));
    const zeroResult = analyzePassiveTelemetry({
      summaries: zeroBaseline,
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(zeroResult.flags.some((item) => item.kind === 'activity_drop')).toBe(false);
  });

  it('triggers resting_hr_rise (>= median + 8 bpm) using sleepMeanHr ?? restingHr', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10, () => ({
      cardio: { sleepMeanHr: 58, restingHr: 62 },
    }));
    const highHr = buildBaselineSeries(dayStart(2026, 11, 11), 4, (i) => ({
      cardio: i % 2 === 0 ? { sleepMeanHr: 66 } : { restingHr: 68 },
    }));

    const result = analyzePassiveTelemetry({
      summaries: [...baselineDays, ...highHr],
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    const flag = result.flags.find((item) => item.kind === 'resting_hr_rise');
    expect(flag).toBeDefined();
    expect(flag?.label).toBe('Повышение ночного пульса покоя 4 ночи подряд');
    expect(flag?.baselineValue).toBe(58);
    expect(flag?.recentMedian).toBe(67);
  });

  it('handles engagement_gap >= 5 silent days and resets on diary entry or valid passive summary', () => {
    const baselineDays = buildBaselineSeries(NOV_1, 10);

    const fourSilent = analyzePassiveTelemetry({
      summaries: baselineDays,
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(fourSilent.flags.some((item) => item.kind === 'engagement_gap')).toBe(false);

    const fiveSilent = analyzePassiveTelemetry({
      summaries: baselineDays,
      asOfMs: dayStart(2026, 11, 15) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    const gapFlag = fiveSilent.flags.find((item) => item.kind === 'engagement_gap');
    expect(gapFlag).toBeDefined();
    expect(gapFlag?.days).toBe(5);
    expect(gapFlag?.label).toBe('Нет записей дневника и данных датчика 5 дней подряд');

    const lowCompOnly = analyzePassiveTelemetry({
      summaries: [
        ...baselineDays,
        makeSummary({ dayStartMs: dayStart(2026, 11, 13), completeness: 0.3 }),
      ],
      asOfMs: dayStart(2026, 11, 15) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(lowCompOnly.flags.some((item) => item.kind === 'engagement_gap')).toBe(true);

    const resetByDiary = analyzePassiveTelemetry({
      summaries: baselineDays,
      diaryEntryTimesMs: [dayStart(2026, 11, 12) + 10 * 3_600_000],
      asOfMs: dayStart(2026, 11, 15) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(resetByDiary.flags.some((item) => item.kind === 'engagement_gap')).toBe(false);

    const resetByPassive = analyzePassiveTelemetry({
      summaries: [
        ...baselineDays,
        makeSummary({ dayStartMs: dayStart(2026, 11, 12), completeness: 0.65 }),
      ],
      asOfMs: dayStart(2026, 11, 15) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(resetByPassive.flags.some((item) => item.kind === 'engagement_gap')).toBe(false);

    const empty = analyzePassiveTelemetry({
      summaries: [],
      diaryEntryTimesMs: [],
      asOfMs: dayStart(2026, 11, 15) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(empty.baseline.calibrated).toBe(false);
    expect(empty.flags).toEqual([]);
  });

  it('reports recentCoverage7d with wearable vs phone-only breakdown', () => {
    const series = [
      ...buildBaselineSeries(NOV_1, 10),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 11),
        wearableConnected: true,
        completeness: 0.9,
      }),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 12),
        source: 'phone_steps',
        wearableConnected: false,
        completeness: 0.75,
        sleep: null,
        cardio: null,
      }),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 13),
        wearableConnected: true,
        completeness: 0.4,
      }),
      makeSummary({
        dayStartMs: dayStart(2026, 11, 14),
        wearableConnected: true,
        completeness: 0.85,
      }),
    ];

    const result = analyzePassiveTelemetry({
      summaries: series,
      asOfMs: dayStart(2026, 11, 14) + 12 * 3_600_000,
      tzOffsetMin: DEFAULT_TZ,
    });

    expect(result.recentCoverage7d).toEqual({
      validDays: 6,
      totalDays: 7,
      wearableDays: 5,
      phoneOnlyDays: 1,
    });
  });

  it('stays idempotent across parsePassiveDailySummary and mergePassiveDailySummaries upserts', () => {
    const rawItems = buildBaselineSeries(NOV_1, 14).map((item) => parsePassiveDailySummary(item));
    const mergedOnce = mergePassiveDailySummaries([], rawItems);
    const duplicated = [
      ...rawItems,
      parsePassiveDailySummary(
        makeSummary({
          dayStartMs: dayStart(2026, 11, 14),
          sleep: { onsetMin: 200, wakeMin: 300, durationMin: 100 },
          capturedAtMs: dayStart(2026, 11, 14) + 6 * 3_600_000,
        }),
      ),
    ];
    const mergedTwice = mergePassiveDailySummaries(mergedOnce, duplicated);

    expect(mergedTwice).toEqual(mergedOnce);

    const asOfMs = dayStart(2026, 11, 14) + 12 * 3_600_000;
    const firstAnalysis = analyzePassiveTelemetry({
      summaries: mergedOnce,
      asOfMs,
      tzOffsetMin: DEFAULT_TZ,
    });
    const secondAnalysis = analyzePassiveTelemetry({
      summaries: mergedTwice,
      asOfMs,
      tzOffsetMin: DEFAULT_TZ,
    });
    expect(secondAnalysis).toEqual(firstAnalysis);
  });
});
